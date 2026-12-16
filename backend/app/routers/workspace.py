"""Small dashboard snapshot: one authenticated request, one database session."""

from collections import Counter
from datetime import datetime, timedelta, timezone

from fastapi import APIRouter, Depends
from sqlalchemy import func
from sqlalchemy.exc import OperationalError
from sqlalchemy.orm import Session

from app.db import get_db
from app.deps import get_current_claims
from app.models import Application, ApplicationEvent, ResumeVersion, UserProfile
from app.workspace_models import AgentTrace, Document, JobPosting

router = APIRouter(prefix="/workspace", tags=["workspace"])


@router.get("/summary")
def summary(claims=Depends(get_current_claims), db: Session = Depends(get_db)):
    # A frozen serverless instance may lose its pooled connection mid-read.
    # Discard it and retry this read-only snapshot once, without replaying writes.
    for attempt in range(2):
        try:
            return _summary_data(claims["sub"], db)
        except OperationalError:
            db.invalidate()
            if attempt:
                raise


def _summary_data(user_id, db):
    profile = db.query(UserProfile).filter(UserProfile.user_id == user_id).first()
    docs = db.query(Document).filter(Document.user_id == user_id)
    today = datetime.now(timezone.utc).date()
    start = today - timedelta(days=181)
    activity = Counter()
    for model, time_column, query in (
        (AgentTrace, AgentTrace.created_at, db.query(AgentTrace)),
        (Document, Document.created_at, db.query(Document)),
        (
            ApplicationEvent,
            ApplicationEvent.occurred_at,
            db.query(ApplicationEvent).join(
                Application, Application.id == ApplicationEvent.application_id
            ),
        ),
    ):
        owner_column = (
            Application.user_id if model is ApplicationEvent else model.user_id
        )
        rows = (
            query.filter(owner_column == user_id, time_column >= start)
            .with_entities(func.date(time_column), func.count())
            .group_by(func.date(time_column))
            .all()
        )
        for day, count in rows:
            activity[str(day)] += count
    return {
        "name": profile.full_name if profile else None,
        "applications": db.query(Application)
        .filter(Application.user_id == user_id)
        .count(),
        "documents": docs.filter(Document.status == "indexed").count(),
        "awaiting_review": docs.filter(Document.approved.is_(False)).count(),
        "jobs": db.query(JobPosting).filter(JobPosting.is_real.is_(True)).count(),
        "has_resume": db.query(ResumeVersion)
        .filter(ResumeVersion.user_id == user_id, ResumeVersion.is_active.is_(True))
        .first()
        is not None,
        "activity": [
            {
                "date": str(start + timedelta(days=i)),
                "count": activity[str(start + timedelta(days=i))],
            }
            for i in range(182)
        ],
    }
