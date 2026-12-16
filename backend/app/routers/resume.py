"""Resume upload, version history, explicit activation and safe PDF export.

Original PDFs retain their bytes. Edited text uses a ReportLab template;
LaTeX is imported/exported as source and is not compiled on the server.
"""

import io

from fastapi import APIRouter, Depends, File, HTTPException, Query, UploadFile, status
from fastapi.responses import Response
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from app.core.resume_parser import ResumeParseError, latex_to_text, parse_upload
from app.db import get_db
from app.deps import get_current_claims
from app.models import ResumeVersion, User, UserProfile
from app.services.resume_editor import ensure_capacity

router = APIRouter(prefix="/resume", tags=["resume"])

MAX_UPLOAD_BYTES = 3 * 1024 * 1024


@router.get("/download")
def download_resume(
    fmt: str = Query("pdf", pattern="^(tex|txt|pdf)$"),
    version_id: str | None = None,
    claims: dict = Depends(get_current_claims),
    db: Session = Depends(get_db),
):
    from html import escape
    from reportlab.lib.styles import getSampleStyleSheet
    from reportlab.platypus import SimpleDocTemplate, Paragraph, Spacer

    query = db.query(ResumeVersion).filter(ResumeVersion.user_id == claims["sub"])
    query = query.filter(ResumeVersion.id == version_id) if version_id else query.filter(ResumeVersion.is_active.is_(True))
    version = query.first()
    if not version:
        raise HTTPException(404, "Resume version not found")
    if fmt in {"txt", "tex"}:
        content = version.content_latex if fmt == "tex" else version.content_text
        if not content:
            raise HTTPException(
                409,
                "This resume has no LaTeX source; text and PDF exports are available",
            )
        return Response(
            content=content,
            media_type="text/plain",
            headers={"Content-Disposition": f'attachment; filename="resume.{fmt}"'},
        )
    if version.source_format == "pdf" and version.original_file:
        data = version.original_file
    else:
        buffer = io.BytesIO()
        styles = getSampleStyleSheet()
        flow = []
        for line in version.content_text.splitlines():
            flow.append(Paragraph(escape(line) or "&nbsp;", styles["BodyText"]))
            flow.append(Spacer(1, 3))
        SimpleDocTemplate(
            buffer, rightMargin=42, leftMargin=42, topMargin=40, bottomMargin=40
        ).build(flow)
        data = buffer.getvalue()
    return Response(
        content=data,
        media_type="application/pdf",
        headers={"Content-Disposition": 'inline; filename="resume.pdf"'},
    )


class VersionOut(BaseModel):
    id: str
    label: str
    source_format: str
    origin: str
    is_active: bool
    has_latex: bool
    tailored_for_posting_id: str | None
    change_summary: str | None
    created_at: str
    preview: str
    has_original: bool

    class Config:
        from_attributes = True


def _to_out(version: ResumeVersion) -> VersionOut:
    return VersionOut(
        id=version.id,
        label=version.label,
        source_format=version.source_format,
        origin=version.origin,
        is_active=version.is_active,
        has_latex=bool(version.content_latex),
        tailored_for_posting_id=version.tailored_for_posting_id,
        change_summary=version.change_summary,
        created_at=version.created_at.isoformat(),
        preview=(version.content_text or "")[:200],
        has_original=bool(version.original_file),
    )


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
    profile.resume_text = version.content_text
    profile.resume_latex = version.content_latex


@router.get("/versions", response_model=list[VersionOut])
def list_versions(
    claims: dict = Depends(get_current_claims), db: Session = Depends(get_db)
):
    versions = (
        db.query(ResumeVersion)
        .filter(ResumeVersion.user_id == claims["sub"])
        .order_by(ResumeVersion.created_at.desc())
        .all()
    )
    return [_to_out(v) for v in versions]


@router.get("/active")
def get_active(
    claims: dict = Depends(get_current_claims), db: Session = Depends(get_db)
):
    version = (
        db.query(ResumeVersion)
        .filter(
            ResumeVersion.user_id == claims["sub"], ResumeVersion.is_active.is_(True)
        )
        .first()
    )
    if not version:
        return {"exists": False, "content_text": "", "content_latex": None}

    return {
        "exists": True,
        "id": version.id,
        "label": version.label,
        "content_text": version.content_text,
        "content_latex": version.content_latex,
        "source_format": version.source_format,
        "has_original_pdf": version.source_format == "pdf"
        and bool(version.original_file),
    }


@router.post("/upload", response_model=VersionOut, status_code=status.HTTP_201_CREATED)
async def upload_resume(
    file: UploadFile = File(...),
    label: str | None = None,
    claims: dict = Depends(get_current_claims),
    db: Session = Depends(get_db),
):
    data = await file.read(MAX_UPLOAD_BYTES + 1)

    if len(data) > MAX_UPLOAD_BYTES:
        raise HTTPException(
            status.HTTP_413_REQUEST_ENTITY_TOO_LARGE, "File larger than 3 MB"
        )
    if not data:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "Empty file")

    try:
        text, latex, detected = parse_upload(file.filename or "", data)
    except ResumeParseError as exc:
        # 400 with the parser's own message: these errors are actionable by the user
        # ("it's a scanned PDF", "save as .docx"), so surfacing them verbatim is right.
        raise HTTPException(status.HTTP_400_BAD_REQUEST, str(exc))

    if not text.strip():
        raise HTTPException(
            status.HTTP_400_BAD_REQUEST, "No readable text found in that file"
        )
    if len(text) > 50_000 or (latex and len(latex) > 100_000):
        raise HTTPException(413, "Resume exceeds 50,000 text or 100,000 LaTeX characters")

    ensure_capacity(db, claims["sub"])
    version = ResumeVersion(
        user_id=claims["sub"],
        label=label or f"{detected}-upload-{file.filename}"[:80],
        content_text=text,
        content_latex=latex,
        source_format=detected,
        origin="upload",
        # Keep the original bytes: PDF extraction is lossy, so this is the only faithful
        # copy of what the user actually uploaded, and it's what /preview serves back.
        original_file=data,
        original_filename=file.filename,
    )
    db.add(version)
    db.flush()
    _activate(db, claims["sub"], version)
    db.commit()
    db.refresh(version)

    return _to_out(version)


@router.get("/versions/{version_id}")
def get_version(version_id: str, claims=Depends(get_current_claims), db: Session = Depends(get_db)):
    version = db.query(ResumeVersion).filter_by(id=version_id, user_id=claims["sub"]).first()
    if version is None:
        raise HTTPException(404, "Resume version not found")
    return {
        "exists": True, "id": version.id, "label": version.label,
        "content_text": version.content_text, "content_latex": version.content_latex,
        "source_format": version.source_format, "is_active": version.is_active,
        "has_original_pdf": version.source_format == "pdf" and bool(version.original_file),
    }


class SaveRequest(BaseModel):
    content_text: str = Field(max_length=50000)
    content_latex: str | None = Field(default=None, max_length=100000)
    label: str | None = Field(default=None, max_length=120)


@router.post("/save", response_model=VersionOut, status_code=status.HTTP_201_CREATED)
def save_edit(
    payload: SaveRequest,
    claims: dict = Depends(get_current_claims),
    db: Session = Depends(get_db),
):
    """Manual edit from the editor — saved as a NEW version, never in place."""
    ensure_capacity(db, claims["sub"])
    count = (
        db.query(ResumeVersion).filter(ResumeVersion.user_id == claims["sub"]).count()
    )

    text = payload.content_text
    if payload.content_latex:
        text = latex_to_text(payload.content_latex)
    if not text.strip():
        raise HTTPException(422, "Add readable resume content before saving")
    if len(text) > 50_000:
        raise HTTPException(413, "Resume exceeds 50,000 text characters")

    version = ResumeVersion(
        user_id=claims["sub"],
        label=payload.label or f"edit-{count + 1}",
        content_text=text,
        content_latex=payload.content_latex,
        source_format="tex" if payload.content_latex else "txt",
        origin="manual_edit",
    )
    db.add(version)
    db.flush()
    _activate(db, claims["sub"], version)
    db.commit()
    db.refresh(version)

    return _to_out(version)


class AgentSaveRequest(BaseModel):
    content_text: str = Field(max_length=50000)
    content_latex: str | None = Field(default=None, max_length=100000)
    label: str | None = Field(default=None, max_length=120)
    change_summary: str | None = Field(default=None, max_length=4000)
    tailored_for_posting_id: str | None = None


@router.post(
    "/agent-save", response_model=VersionOut, status_code=status.HTTP_201_CREATED
)
def agent_save(
    payload: AgentSaveRequest,
    claims: dict = Depends(get_current_claims),
    db: Session = Depends(get_db),
):
    """Where the resume_tailor agent writes its output.

    Separate from /save so the origin is recorded honestly as `ai_tailored` — you can
    always tell which versions a model wrote and which you wrote. The proposal remains
    inactive until the user explicitly activates it.
    """
    ensure_capacity(db, claims["sub"])
    text = latex_to_text(payload.content_latex) if payload.content_latex else payload.content_text
    if not text.strip():
        raise HTTPException(422, "Add readable resume content before saving")
    if len(text) > 50_000:
        raise HTTPException(413, "Resume exceeds 50,000 text characters")
    version = ResumeVersion(
        user_id=claims["sub"],
        label=payload.label or "ai-tailored",
        content_text=text,
        content_latex=payload.content_latex,
        source_format="tex" if payload.content_latex else "txt",
        origin="ai_tailored",
        change_summary=payload.change_summary,
        tailored_for_posting_id=payload.tailored_for_posting_id,
    )
    db.add(version)
    db.flush()
    # Agent proposals require explicit activation from the version list.
    db.commit()
    db.refresh(version)
    return _to_out(version)


@router.post("/versions/{version_id}/activate", response_model=VersionOut)
def activate_version(
    version_id: str,
    claims: dict = Depends(get_current_claims),
    db: Session = Depends(get_db),
):
    """Roll back to any previous version — the payoff of never overwriting."""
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
