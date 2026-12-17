"""Create reviewed Word drafts; uploaded PDFs remain read-only."""

import re

from fastapi import HTTPException
from app.models import ResumeVersion, User
from app.services.resume_word import build_word, word_text, version_text
from app.core.config import settings
from app.core.features import require_resume_workspace

MAX_VERSIONS = 30


def ensure_capacity(db, user_id):
    # Serialize saves for an account on PostgreSQL; SQLite local mode is single-writer.
    db.query(User).filter(User.id == user_id).with_for_update().first()
    limit = MAX_VERSIONS if settings.resume_workspace_enabled else 3
    if db.query(ResumeVersion).filter_by(user_id=user_id).count() >= limit:
        raise HTTPException(
            409,
            "You have 30 resume versions. Delete an inactive version before saving another."
            if settings.resume_workspace_enabled
            else "You have 3 resumes. Remove a non-current resume in Profile before uploading another.",
        )


def extract_draft(answer):
    for match in re.finditer(
        r"```(resume|text|plaintext)\s*\n(.*?)```", answer, re.S | re.I
    ):
        kind, source = match.group(1).lower(), match.group(2).strip()
        if not source:
            continue
        if len(source) <= 50_000:
            return {"content_text": source}
    return None


def create_word_version(
    db,
    user_id,
    text,
    base=None,
    label="Word resume",
    origin="manual_edit",
    change_summary=None,
):
    require_resume_workspace()
    ensure_capacity(db, user_id)
    if base is not None and base.source_format == "pdf":
        raise HTTPException(
            409, "PDF resumes are view-only. Upload a Word (.docx) resume to edit it."
        )
    original = (
        base.original_file
        if base is not None and base.source_format == "docx"
        else None
    )
    data = build_word(text, original)
    row = ResumeVersion(
        user_id=user_id,
        label=label,
        content_text=word_text(data),
        source_format="docx",
        original_file=data,
        original_filename="resume.docx",
        origin=origin,
        is_active=False,
        change_summary=change_summary,
    )
    db.add(row)
    db.flush()
    return row


def exact_edit(db, user_id, row, arguments):
    if row.source_format == "pdf":
        raise HTTPException(
            409, "PDF resumes are view-only. Upload a Word (.docx) resume to edit it."
        )
    source = version_text(row)
    updated = source
    for replacement in arguments["replacements"]:
        old, new = replacement["old"], replacement["new"]
        count = updated.count(old)
        if count != 1 or old == new:
            raise HTTPException(
                409,
                "The old wording is missing, repeated or unchanged. Ask for the exact sentence to edit; no draft was saved.",
            )
        updated = updated.replace(old, new, 1)
    if len(updated) > 50_000:
        raise HTTPException(413, "The edited resume exceeds the source limit")
    draft = create_word_version(
        db,
        user_id,
        updated,
        row,
        "AI Word edit — review before activation",
        "ai_tailored",
        arguments.get("summary", "Exact text edit; original version preserved"),
    )
    return {
        "resume_draft_id": draft.id,
        "status": "draft_ready",
        "source_format": draft.source_format,
        "changes": len(arguments["replacements"]),
        "notice": "Inactive Word draft saved. Review or download it; activation is your choice. Existing versions are preserved.",
    }
