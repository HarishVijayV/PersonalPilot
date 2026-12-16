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
