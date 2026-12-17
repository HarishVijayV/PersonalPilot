from fastapi import HTTPException
from app.core.config import settings


def require_resume_workspace():
    if not settings.resume_workspace_enabled:
        raise HTTPException(
            409, "Resume editing is paused. Manage your resumes in Profile."
        )
