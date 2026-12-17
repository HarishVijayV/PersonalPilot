"""Read complete AI resume drafts as data, without executing LaTeX."""

import re

from fastapi import HTTPException
from app.models import ResumeVersion, User
from app.core.resume_parser import latex_to_text

MAX_VERSIONS = 30


def ensure_capacity(db, user_id):
    # Serialize saves for an account on PostgreSQL; SQLite local mode is single-writer.
    db.query(User).filter(User.id == user_id).with_for_update().first()
    if db.query(ResumeVersion).filter_by(user_id=user_id).count() >= MAX_VERSIONS:
        raise HTTPException(409, "You have 30 resume versions. Delete an inactive version before saving another.")


def extract_draft(answer):
    for match in re.finditer(r"```(resume|latex|tex)\s*\n(.*?)```", answer, re.S | re.I):
        kind, source = match.group(1).lower(), match.group(2).strip()
        if not source:
            continue
        if kind == "resume" and len(source) <= 50_000:
            return {"content_text": source, "content_latex": None, "source_format": "txt"}
        if kind in {"latex", "tex"} and len(source) <= 100_000:
            if all(marker in source for marker in (r"\documentclass", r"\begin{document}", r"\end{document}")):
                text = latex_to_text(source)
                if text.strip() and len(text) <= 50_000:
                    return {"content_text": text, "content_latex": source, "source_format": "tex"}
    return None


def exact_edit(db, user_id, row, arguments):
    ensure_capacity(db, user_id)
    source = row.content_latex or row.content_text
    updated = source
    for replacement in arguments["replacements"]:
        old, new = replacement["old"], replacement["new"]
        count = updated.count(old)
        if count != 1 or old == new:
            raise HTTPException(409, "The old wording is missing, repeated or unchanged. Ask for the exact sentence to edit; no draft was saved.")
        updated = updated.replace(old, new, 1)
    if len(updated) > (100_000 if row.content_latex else 50_000):
        raise HTTPException(413, "The edited resume exceeds the source limit")
    text = latex_to_text(updated) if row.content_latex else updated
    draft = ResumeVersion(user_id=user_id, label="AI edit — review before activation", content_text=text,
        content_latex=updated if row.content_latex else None, source_format="tex" if row.content_latex else "txt",
        origin="ai_tailored", is_active=False, change_summary=arguments.get("summary", "Exact text edit; original version preserved"))
    db.add(draft)
    db.flush()
    return {"resume_draft_id": draft.id, "status": "draft_ready", "source_format": draft.source_format,
        "changes": len(arguments["replacements"]), "notice": "Inactive draft saved. The original layout/source and active version are preserved. The user can review and activate it."}
