import hashlib
import json

from fastapi import APIRouter, Depends, File, Form, HTTPException, UploadFile
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session
from starlette.concurrency import run_in_threadpool

from app.core.config import settings
from app.core.crypto import encrypt
from app.core.resume_parser import parse_upload, ResumeParseError
from app.db import get_db
from app.deps import get_current_claims
from app.models import UserProfile
from app.services import rag
from app.services.privacy import contact_preview, validate_masked_source
from app.workspace_models import (
    Collection,
    CollectionDocument,
    Document,
    DocumentChunk,
    MemoryNote,
)
from app.services.collections import own_collection, attach_document, document_scope

router = APIRouter(tags=["documents"])


def own_document(db, user_id, document_id):
    document = (
        db.query(Document)
        .filter(Document.id == document_id, Document.user_id == user_id)
        .first()
    )
    if not document:
        raise HTTPException(404, "Document not found")
    return document


def names_for(db, user_id):
    profile = db.query(UserProfile).filter(UserProfile.user_id == user_id).first()
    return [profile.full_name] if profile and profile.full_name else []


def add_document(db, user_id, title, text, source="upload", source_id=None):
    if not text.strip() or len(text) > 200000:
        raise HTTPException(413, "Use a document containing 1–200,000 text characters")
    if (
        db.query(Document).filter(Document.user_id == user_id).count()
        >= settings.max_documents_per_user
    ):
        raise HTTPException(
            413, "Document limit reached; remove an older document first"
        )
    digest = hashlib.sha256(text.encode()).hexdigest()
    existing = (
        db.query(Document)
        .filter(Document.user_id == user_id, Document.content_hash == digest)
        .first()
    )
    if existing:
        return existing
    masked, mapping = contact_preview(text, names_for(db, user_id))
    row = Document(
        user_id=user_id,
        title=title[:180],
        content_text=text,
        content_hash=digest,
        source=source,
        source_id=source_id,
        masked_text=masked,
        encrypted_mapping=encrypt(json.dumps(mapping)),
    )
    db.add(row)
    db.commit()
    return row


def document_out(row):
    return {
        "id": row.id,
        "title": row.title,
        "source": row.source,
        "status": row.status,
        "approved": row.approved,
        "characters": len(row.content_text),
        "error": row.error,
        "embedding_model": row.embedding_model,
        "created_at": row.created_at.isoformat(),
    }


@router.get("/documents")
def list_documents(claims=Depends(get_current_claims), db: Session = Depends(get_db)):
    return [
        document_out(row)
        for row in db.query(Document)
        .filter(Document.user_id == claims["sub"])
        .order_by(Document.created_at.desc())
        .all()
    ]


class TextDocument(BaseModel):
    title: str = Field(min_length=1, max_length=180)
    text: str = Field(min_length=1, max_length=200000)
    collection_id: str | None = None


@router.post("/documents/text")
def create_text(
    payload: TextDocument,
    claims=Depends(get_current_claims),
    db: Session = Depends(get_db),
):
    if payload.collection_id:
        own_collection(db, claims["sub"], payload.collection_id)
    row = add_document(db, claims["sub"], payload.title, payload.text, "text")
    if payload.collection_id:
        attach_document(db, claims["sub"], payload.collection_id, row.id)
    return document_out(row)


@router.post("/documents/upload")
async def upload(
    file: UploadFile = File(...),
    collection_id: str | None = Form(None),
    claims=Depends(get_current_claims),
    db: Session = Depends(get_db),
):
    if collection_id:
        own_collection(db, claims["sub"], collection_id)
    data = await file.read(settings.max_upload_bytes + 1)
    if len(data) > settings.max_upload_bytes:
        raise HTTPException(413, "Upload limit is 3 MB")
    from app.services.ocr import IMAGE_SUFFIXES, extract_image_text

    if (file.filename or "").lower().endswith(IMAGE_SUFFIXES):
        from app.core.usage import feature_limit, reserve

        reserve(
            claims["sub"],
            "image text extraction",
            feature_limit(claims["role"]),
        )
        text = await run_in_threadpool(extract_image_text, data)
        row = add_document(
            db, claims["sub"], file.filename or "Image text", text, "image_ocr"
        )
        if collection_id:
            attach_document(db, claims["sub"], collection_id, row.id)
        return document_out(row)
    try:
        result = parse_upload(file.filename or "document.txt", data)
    except ResumeParseError as error:
        raise HTTPException(422, str(error)) from None
    row = add_document(db, claims["sub"], file.filename or "Document", result[0])
    if collection_id:
        attach_document(db, claims["sub"], collection_id, row.id)
    return document_out(row)


class CollectionName(BaseModel):
    name: str = Field(min_length=1, max_length=80)


def collection_out(db, row):
    ids = [
        item[0]
        for item in db.query(CollectionDocument.document_id)
        .join(Document, Document.id == CollectionDocument.document_id)
        .filter(
            CollectionDocument.collection_id == row.id, Document.user_id == row.user_id
        )
        .all()
    ]
    return {"id": row.id, "name": row.name, "document_ids": ids, "count": len(ids)}


@router.get("/collections")
def collections(claims=Depends(get_current_claims), db: Session = Depends(get_db)):
    return [
        collection_out(db, row)
        for row in db.query(Collection)
        .filter_by(user_id=claims["sub"])
        .order_by(Collection.created_at)
        .all()
    ]


@router.post("/collections", status_code=201)
def create_collection(
    payload: CollectionName,
    claims=Depends(get_current_claims),
    db: Session = Depends(get_db),
):
    from sqlalchemy.exc import IntegrityError

    name = " ".join(payload.name.split())
    if not name:
        raise HTTPException(422, "Enter a collection name")
    if db.query(Collection).filter_by(user_id=claims["sub"]).count() >= 30:
        raise HTTPException(413, "Keep up to 30 collections")
    row = Collection(user_id=claims["sub"], name=name, name_key=name.casefold())
    db.add(row)
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        raise HTTPException(409, "A collection with this name already exists") from None
    return collection_out(db, row)


@router.patch("/collections/{collection_id}")
def rename_collection(
    collection_id: str,
    payload: CollectionName,
    claims=Depends(get_current_claims),
    db: Session = Depends(get_db),
):
    from sqlalchemy.exc import IntegrityError

    row = own_collection(db, claims["sub"], collection_id)
    name = " ".join(payload.name.split())
    if not name:
        raise HTTPException(422, "Enter a collection name")
    row.name, row.name_key = name, name.casefold()
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        raise HTTPException(409, "A collection with this name already exists") from None
    return collection_out(db, row)


@router.delete("/collections/{collection_id}")
def remove_collection(
    collection_id: str,
    claims=Depends(get_current_claims),
    db: Session = Depends(get_db),
):
    row = own_collection(db, claims["sub"], collection_id)
    db.query(CollectionDocument).filter_by(collection_id=row.id).delete()
    db.delete(row)
    db.commit()
    return {"deleted": True, "documents_preserved": True}


@router.put("/collections/{collection_id}/documents/{document_id}")
def add_to_collection(
    collection_id: str,
    document_id: str,
    claims=Depends(get_current_claims),
    db: Session = Depends(get_db),
):
    attach_document(db, claims["sub"], collection_id, document_id)
    return {"saved": True}


@router.delete("/collections/{collection_id}/documents/{document_id}")
def remove_from_collection(
    collection_id: str,
    document_id: str,
    claims=Depends(get_current_claims),
    db: Session = Depends(get_db),
):
    own_collection(db, claims["sub"], collection_id)
    db.query(CollectionDocument).filter_by(
        collection_id=collection_id, document_id=document_id
    ).delete()
    db.commit()
    return {"removed": True}


@router.get("/documents/{document_id}")
def get_document(
    document_id: str, claims=Depends(get_current_claims), db: Session = Depends(get_db)
):
    row = own_document(db, claims["sub"], document_id)
    return {
        **document_out(row),
        "text": row.content_text,
        "masked_text": row.masked_text,
        "privacy_scope": "Known profile name, emails and phones; review all other confidential content before approval",
    }


class Approval(BaseModel):
    masked_text: str = Field(max_length=220000)
    known_names: list[str] = Field(default_factory=list, max_length=20)


class CorrectedImageText(BaseModel):
    text: str = Field(min_length=1, max_length=200000)


@router.patch("/documents/{document_id}/image-text")
def correct_image_text(
    document_id: str,
    payload: CorrectedImageText,
    claims=Depends(get_current_claims),
    db: Session = Depends(get_db),
):
    from sqlalchemy.exc import IntegrityError

    row = own_document(db, claims["sub"], document_id)
    if row.source != "image_ocr":
        raise HTTPException(400, "Text correction is available for image uploads")
    masked, mapping = contact_preview(payload.text, names_for(db, claims["sub"]))
    row.content_text = payload.text
    row.content_hash = hashlib.sha256(payload.text.encode()).hexdigest()
    row.masked_text, row.encrypted_mapping = masked, encrypt(json.dumps(mapping))
    row.approved, row.status, row.embedding_model, row.error = (
        False,
        "uploaded",
        None,
        None,
    )
    db.query(DocumentChunk).filter(DocumentChunk.document_id == row.id).delete()
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        raise HTTPException(
            409, "A document with this corrected text already exists"
        ) from None
    return document_out(row)


@router.post("/documents/{document_id}/approve")
def approve(
    document_id: str,
    payload: Approval,
    claims=Depends(get_current_claims),
    db: Session = Depends(get_db),
):
    row = own_document(db, claims["sub"], document_id)
    try:
        masked, mapping = validate_masked_source(
            row.content_text,
            payload.masked_text,
            names_for(db, claims["sub"]) + payload.known_names,
        )
    except ValueError as error:
        raise HTTPException(422, str(error)) from None
    row.masked_text, row.encrypted_mapping, row.approved = (
        masked,
        encrypt(json.dumps(mapping)),
        True,
    )
    db.commit()
    return document_out(row)


@router.post("/documents/{document_id}/index")
async def index(
    document_id: str, claims=Depends(get_current_claims), db: Session = Depends(get_db)
):
    row = own_document(db, claims["sub"], document_id)
    try:
        await run_in_threadpool(rag.index_document, db, row)
    except HTTPException as error:
        row.error = str(error.detail)
        db.commit()
        raise
    return document_out(row)


@router.delete("/documents/{document_id}")
def delete(
    document_id: str, claims=Depends(get_current_claims), db: Session = Depends(get_db)
):
    row = own_document(db, claims["sub"], document_id)
    db.query(CollectionDocument).filter(
        CollectionDocument.document_id == row.id
    ).delete()
    db.query(DocumentChunk).filter(DocumentChunk.document_id == row.id).delete()
    db.delete(row)
    db.commit()
    return {"deleted": True}


class RetrievalQuery(BaseModel):
    query: str = Field(min_length=1, max_length=1000)
    document_ids: list[str] = Field(default_factory=list, max_length=30)
    collection_ids: list[str] = Field(default_factory=list, max_length=30)
    mode: str = "vector"


@router.post("/documents/search")
async def search(
    payload: RetrievalQuery,
    claims=Depends(get_current_claims),
    db: Session = Depends(get_db),
):
    if payload.mode not in {"vector", "keyword"}:
        raise HTTPException(400, "Choose vector or keyword retrieval")
    values = await run_in_threadpool(
        rag.retrieve,
        db,
        claims["sub"],
        payload.query,
        document_scope(db, claims["sub"], payload.document_ids, payload.collection_ids)
        if payload.collection_ids
        else (payload.document_ids or None),
        5,
        payload.mode,
    )
    return {
        "mode": payload.mode,
        "results": [
            {
                "document_id": v["document"].id,
                "title": v["document"].title,
                "chunk_id": v["chunk"].id,
                "ordinal": v["chunk"].ordinal,
                "score": v["score"],
                "text": v["chunk"].text,
                "approved": v["document"].approved,
            }
            for v in values
        ],
    }


class Note(BaseModel):
    content: str = Field(min_length=1, max_length=1000)


@router.get("/memory")
def memories(claims=Depends(get_current_claims), db: Session = Depends(get_db)):
    return [
        {"id": r.id, "content": r.content, "created_at": r.created_at.isoformat()}
        for r in db.query(MemoryNote)
        .filter(MemoryNote.user_id == claims["sub"])
        .order_by(MemoryNote.created_at.desc())
        .all()
    ]


@router.post("/memory")
def remember(
    payload: Note, claims=Depends(get_current_claims), db: Session = Depends(get_db)
):
    if db.query(MemoryNote).filter(MemoryNote.user_id == claims["sub"]).count() >= 30:
        raise HTTPException(413, "Keep at most 30 saved notes")
    row = MemoryNote(user_id=claims["sub"], content=payload.content)
    db.add(row)
    db.commit()
    return {"id": row.id, "content": row.content}


@router.delete("/memory/{note_id}")
def forget(
    note_id: str, claims=Depends(get_current_claims), db: Session = Depends(get_db)
):
    row = (
        db.query(MemoryNote)
        .filter(MemoryNote.id == note_id, MemoryNote.user_id == claims["sub"])
        .first()
    )
    if not row:
        raise HTTPException(404, "Note not found")
    db.delete(row)
    db.commit()
    return {"deleted": True}
