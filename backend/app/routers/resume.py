"""PDF viewing and Word resume editing, with owned version history."""

from fastapi import APIRouter, Depends, File, HTTPException, Query, UploadFile, status
from fastapi.responses import Response
from pydantic import BaseModel, Field, ConfigDict
from sqlalchemy.orm import Session
from app.core.resume_parser import ResumeParseError, extract_from_pdf
from app.db import get_db
from app.deps import get_current_claims
from app.models import ResumeVersion, User, UserProfile
from app.services.resume_editor import ensure_capacity, create_word_version
from app.services.resume_word import word_text, version_text, build_word
from app.core.features import require_resume_workspace
from app.core.config import settings

router = APIRouter(prefix="/resume", tags=["resume"])
MAX_UPLOAD_BYTES = 3 * 1024 * 1024


def own_version(db, user_id, version_id=None):
    query = db.query(ResumeVersion).filter_by(user_id=user_id)
    row = (
        query.filter_by(id=version_id).first()
        if version_id
        else query.filter_by(is_active=True).first()
    )
    if not row and version_id:
        raise HTTPException(404, "Resume version not found")
    return row


def version_out(row):
    return {
        "exists": True,
        "id": row.id,
        "label": row.label,
        "content_text": version_text(row),
        "source_format": row.source_format,
        "is_active": row.is_active,
        "editable": settings.resume_workspace_enabled and row.source_format != "pdf",
        "has_original_pdf": row.source_format == "pdf" and bool(row.original_file),
    }


class VersionOut(BaseModel):
    id: str
    label: str
    source_format: str
    origin: str
    is_active: bool
    editable: bool
    tailored_for_posting_id: str | None
    change_summary: str | None
    created_at: str
    preview: str
    has_original: bool
    original_filename: str | None = None


def _to_out(version):
    return VersionOut(
        id=version.id,
        label=version.label,
        source_format=version.source_format,
        origin=version.origin,
        is_active=version.is_active,
        editable=settings.resume_workspace_enabled and version.source_format != "pdf",
        tailored_for_posting_id=version.tailored_for_posting_id,
        change_summary=version.change_summary,
        created_at=version.created_at.isoformat(),
        preview=version_text(version)[:200],
        has_original=bool(version.original_file),
        original_filename=version.original_filename,
    )


@router.get("/download")
def download_resume(
    fmt: str = Query("pdf", pattern="^(pdf|docx)$"),
    version_id: str | None = None,
    claims=Depends(get_current_claims),
    db: Session = Depends(get_db),
):
    row = own_version(db, claims["sub"], version_id)
    if not row:
        raise HTTPException(404, "Resume version not found")
    if fmt == "pdf":
        if row.source_format != "pdf" or not row.original_file:
            raise HTTPException(
                409,
                "Download this resume as Word (.docx). PDF uploads keep their original PDF download.",
            )
        return Response(
            row.original_file,
            media_type="application/pdf",
            headers={"Content-Disposition": 'inline; filename="resume.pdf"'},
        )
    if row.source_format == "pdf":
        raise HTTPException(
            409, "PDF resumes are view-only. Upload a Word (.docx) resume for editing."
        )
    data = (
        row.original_file
        if row.source_format == "docx" and row.original_file
        else build_word(version_text(row))
    )
    return Response(
        data,
        media_type="application/vnd.openxmlformats-officedocument.wordprocessingml.document",
        headers={"Content-Disposition": 'attachment; filename="resume.docx"'},
    )


@router.get("/versions", response_model=list[VersionOut])
def list_versions(claims=Depends(get_current_claims), db: Session = Depends(get_db)):
    return [
        _to_out(row)
        for row in db.query(ResumeVersion)
        .filter_by(user_id=claims["sub"])
        .order_by(ResumeVersion.created_at.desc())
        .all()
    ]


@router.get("/active")
def get_active(claims=Depends(get_current_claims), db: Session = Depends(get_db)):
    row = own_version(db, claims["sub"])
    return (
        version_out(row)
        if row
        else {
            "exists": False,
            "content_text": "",
            "source_format": None,
            "editable": False,
        }
    )


@router.post("/upload", response_model=VersionOut, status_code=201)
async def upload_resume(
    file: UploadFile = File(...),
    label: str | None = None,
    claims=Depends(get_current_claims),
    db: Session = Depends(get_db),
):
    data = await file.read(MAX_UPLOAD_BYTES + 1)
    if not data:
        raise HTTPException(400, "Empty file")
    if len(data) > MAX_UPLOAD_BYTES:
        raise HTTPException(413, "File larger than 3 MB")
    name = (file.filename or "").lower()
    if not name.endswith((".pdf", ".docx")):
        raise HTTPException(400, "Upload a PDF or Word (.docx) resume")
    ensure_capacity(db, claims["sub"])
    kind = "pdf" if name.endswith(".pdf") else "docx"
    try:
        text = extract_from_pdf(data) if kind == "pdf" else word_text(data)
    except ResumeParseError as error:
        raise HTTPException(400, str(error)) from None
    if not text.strip():
        raise HTTPException(400, "No readable resume text found")
    if len(text) > 50_000:
        raise HTTPException(413, "Resume exceeds 50,000 text characters")
    row = ResumeVersion(
        user_id=claims["sub"],
        label=label or ("PDF resume" if kind == "pdf" else "Word resume"),
        content_text=text,
        source_format=kind,
        origin="upload",
        original_file=data,
        original_filename=file.filename,
    )
    db.add(row)
    db.flush()
    _activate(db, claims["sub"], row)
    db.commit()
    db.refresh(row)
    return _to_out(row)


@router.get("/versions/{version_id}")
def get_version(
    version_id: str, claims=Depends(get_current_claims), db: Session = Depends(get_db)
):
    return version_out(own_version(db, claims["sub"], version_id))


class SaveRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")
    content_text: str = Field(max_length=50000)
    base_version_id: str | None = None
    label: str | None = Field(default=None, max_length=120)


@router.post("/save", response_model=VersionOut, status_code=201, include_in_schema=settings.resume_workspace_enabled)
def save_edit(
    payload: SaveRequest,
    claims=Depends(get_current_claims),
    db: Session = Depends(get_db),
):
    require_resume_workspace()
    base = own_version(db, claims["sub"], payload.base_version_id)
    row = create_word_version(
        db, claims["sub"], payload.content_text, base, payload.label or "Word edit"
    )
    _activate(db, claims["sub"], row)
    db.commit()
    db.refresh(row)
    return _to_out(row)


class AgentSaveRequest(SaveRequest):
    change_summary: str | None = Field(default=None, max_length=4000)
    tailored_for_posting_id: str | None = None


@router.post("/agent-save", response_model=VersionOut, status_code=201, include_in_schema=settings.resume_workspace_enabled)
def agent_save(
    payload: AgentSaveRequest,
    claims=Depends(get_current_claims),
    db: Session = Depends(get_db),
):
    require_resume_workspace()
    base = own_version(db, claims["sub"], payload.base_version_id)
    row = create_word_version(
        db,
        claims["sub"],
        payload.content_text,
        base,
        payload.label or "AI Word draft",
        "ai_tailored",
        payload.change_summary,
    )
    row.tailored_for_posting_id = payload.tailored_for_posting_id
    db.commit()
    db.refresh(row)
    return _to_out(row)


def _activate(db: Session, user_id: str, version: ResumeVersion) -> None:
    """Exactly one active version per user, and the profile mirrors it.

    Profile-based features use the same resume content as the active-version tool.
    """
    db.query(User).filter(User.id == user_id).with_for_update().first()
    db.query(ResumeVersion).filter(
        ResumeVersion.user_id == user_id, ResumeVersion.id != version.id
    ).update({"is_active": False})
    version.is_active = True

    profile = db.query(UserProfile).filter(UserProfile.user_id == user_id).first()
    if profile is None:
        profile = UserProfile(user_id=user_id)
        db.add(profile)
    profile.resume_text = version_text(version)
    profile.resume_latex = version.content_latex


@router.post("/versions/{version_id}/activate", response_model=VersionOut)
def activate_version(
    version_id: str,
    claims: dict = Depends(get_current_claims),
    db: Session = Depends(get_db),
):
    """Roll back to any previous version — the payoff of never overwriting."""
    db.query(User).filter(User.id == claims["sub"]).with_for_update().first()
    version = (
        db.query(ResumeVersion)
        .filter(ResumeVersion.id == version_id, ResumeVersion.user_id == claims["sub"])
        .first()
    )
    if not version:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Version not found")

    _activate(db, claims["sub"], version)
    db.commit()
    db.refresh(version)
    return _to_out(version)


@router.delete("/versions/{version_id}")
def delete_version(
    version_id: str,
    claims: dict = Depends(get_current_claims),
    db: Session = Depends(get_db),
):
    """Delete a resume version.

    Two guards, both about not leaving the account in a broken state:

    1. The ACTIVE version can't be deleted directly. Deleting it would leave the agents'
       get_resume tool pointing at nothing. Activate a different version first — that's an
       explicit choice about what your resume now is, rather than a silent side effect.

    2. The LAST remaining version can't be deleted either, since the profile mirror would
       be left dangling. Upload a replacement first.
    """
    db.query(User).filter(User.id == claims["sub"]).with_for_update().first()
    version = (
        db.query(ResumeVersion)
        .filter(ResumeVersion.id == version_id, ResumeVersion.user_id == claims["sub"])
        .first()
    )
    if not version:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Version not found")

    total = (
        db.query(ResumeVersion).filter(ResumeVersion.user_id == claims["sub"]).count()
    )
    if total <= 1:
        raise HTTPException(
            status.HTTP_409_CONFLICT,
            "This is your only resume. Upload a replacement before deleting it.",
        )

    if version.is_active:
        raise HTTPException(
            status.HTTP_409_CONFLICT,
            "This version is active. Select a different version first, then delete this one.",
        )

    db.delete(version)
    db.commit()
    return {"deleted": True, "label": version.label}
