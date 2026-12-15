from fastapi import HTTPException
from sqlalchemy.exc import IntegrityError

from app.workspace_models import Collection, CollectionDocument, Document


def own_collection(db, user_id, collection_id):
    row = db.query(Collection).filter_by(id=collection_id, user_id=user_id).first()
    if not row:
        raise HTTPException(404, "Collection not found")
    return row


def attach_document(db, user_id, collection_id, document_id):
    own_collection(db, user_id, collection_id)
    document = db.query(Document).filter_by(id=document_id, user_id=user_id).first()
    if not document:
        raise HTTPException(404, "Document not found")
    key = (collection_id, document_id)
    if not db.get(CollectionDocument, key):
        db.add(CollectionDocument(collection_id=collection_id, document_id=document_id))
        try:
            db.commit()
        except IntegrityError:
            db.rollback()
            if not db.get(CollectionDocument, key):
                raise


def document_scope(db, user_id, document_ids=None, collection_ids=None):
    """None means all owned documents; [] is an explicitly empty selection."""
    selected = set(document_ids or [])
    if selected:
        count = (
            db.query(Document)
            .filter(Document.user_id == user_id, Document.id.in_(selected))
            .count()
        )
        if count != len(selected):
            raise HTTPException(404, "Selected document not found")
    for collection_id in set(collection_ids or []):
        own_collection(db, user_id, collection_id)
        selected.update(
            row[0]
            for row in db.query(CollectionDocument.document_id)
            .join(Document, Document.id == CollectionDocument.document_id)
            .filter(
                CollectionDocument.collection_id == collection_id,
                Document.user_id == user_id,
            )
            .all()
        )
    return sorted(selected) if document_ids or collection_ids else None
