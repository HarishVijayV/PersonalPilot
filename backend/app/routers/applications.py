"""
Application tracking + the funnel analytics that make it worth tracking.

The interesting endpoint here is /applications/funnel — it answers "what actually happens
to my applications", and /applications/resume-performance answers "which resume version
gets more replies". Those two questions are the reason this feature exists; a list of
applications by itself is just a spreadsheet.
"""

from datetime import datetime, timezone

from fastapi import APIRouter, Depends, HTTPException, Query, Response, status
from pydantic import BaseModel
from sqlalchemy import func
from sqlalchemy.orm import Session

from app.db import get_db
from app.deps import get_current_claims
from app.models import Application, ApplicationEvent, User
from app.workspace_models import FollowupProposal, JobPosting

router = APIRouter(prefix="/applications", tags=["applications"])


# Ordered pipeline stages. Order matters for the funnel: each stage counts applications
# that reached AT LEAST that far.
FUNNEL_STAGES = ["applied", "assessment", "interview_invite", "next_round", "offer"]


class ApplicationCreate(BaseModel):
    company: str
    role: str | None = None
    posting_id: str | None = None
    status: str = "applied"
    resume_version: str | None = None


class ApplicationUpdate(BaseModel):
    status: str | None = None
    role: str | None = None
    resume_version: str | None = None


class ApplicationOut(BaseModel):
    id: str
    company: str
    role: str | None
    posting_id: str | None
    job_url: str | None = None
    status: str
    resume_version: str | None
    source: str
    applied_at: datetime
    updated_at: datetime

    class Config:
        from_attributes = True


@router.get("", response_model=list[ApplicationOut])
def list_applications(
    status_filter: str | None = None,
    claims: dict = Depends(get_current_claims),
    db: Session = Depends(get_db),
):
    query = db.query(Application, JobPosting.url).outerjoin(
        JobPosting, JobPosting.posting_id == Application.posting_id,
    ).filter(Application.user_id == claims["sub"])
    if status_filter:
        query = query.filter(Application.status == status_filter)
    return [
        {**ApplicationOut.model_validate(application).model_dump(),
         "job_url": url if url and url.startswith("https://") else None}
        for application, url in query.order_by(Application.updated_at.desc()).all()
    ]


@router.post("", response_model=ApplicationOut, status_code=status.HTTP_201_CREATED)
def create_application(
    payload: ApplicationCreate,
    response: Response,
    claims: dict = Depends(get_current_claims),
    db: Session = Depends(get_db),
):
    """Track a posting once per account; manual entries without a posting stay separate."""
    posting_id = (payload.posting_id or "").strip() or None
    if posting_id:
        # Serialize check + insert across tabs/workers without changing old records.
        db.query(User.id).filter(User.id == claims["sub"]).with_for_update().one()
        existing = db.query(Application).filter_by(
            user_id=claims["sub"], posting_id=posting_id,
        ).order_by(Application.applied_at.asc(), Application.id).first()
        if existing:
            response.status_code = status.HTTP_200_OK
            return existing
    application = Application(
        user_id=claims["sub"],
        company=payload.company,
        role=payload.role,
        posting_id=posting_id,
        status=payload.status,
        resume_version=payload.resume_version,
        source="manual",
    )
    db.add(application)
    db.flush()

    db.add(
        ApplicationEvent(
            application_id=application.id,
            status=payload.status,
            detail="created manually",
        )
    )
    db.commit()
    db.refresh(application)
    return application


@router.patch("/{application_id}", response_model=ApplicationOut)
def update_application(
    application_id: str,
    payload: ApplicationUpdate,
    claims: dict = Depends(get_current_claims),
    db: Session = Depends(get_db),
):
    application = (
        db.query(Application)
        .filter(Application.id == application_id, Application.user_id == claims["sub"])
        .first()
    )
    if not application:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Application not found")

    updates = payload.model_dump(exclude_unset=True)

    # A status change is history, not just a new value — record an event alongside it.
    if "status" in updates and updates["status"] != application.status:
        db.add(
            ApplicationEvent(
                application_id=application.id,
                status=updates["status"],
                detail=f"changed from {application.status}",
            )
        )

    for field, value in updates.items():
        setattr(application, field, value)

    db.add(application)
    db.commit()
    db.refresh(application)
    return application


@router.delete("/{application_id}")
def delete_application(
    application_id: str,
    claims: dict = Depends(get_current_claims),
    db: Session = Depends(get_db),
):
    db.query(User.id).filter(User.id == claims["sub"]).with_for_update().one()
    application = db.query(Application).filter_by(
        id=application_id, user_id=claims["sub"],
    ).with_for_update().first()
    if not application:
        raise HTTPException(404, "Application not found")
    db.query(FollowupProposal).filter_by(
        application_id=application.id, user_id=claims["sub"],
    ).delete(synchronize_session=False)
    # The owned application's status events are removed by its ORM cascade.
    db.delete(application)
    db.commit()
    return {"deleted": True}


@router.get("/funnel")
def funnel(claims: dict = Depends(get_current_claims), db: Session = Depends(get_db)):
    """applied → interview → offer, with conversion rates.

    Counts are computed from EVENTS, not from the current status: an application that is
    now 'rejected' still passed through 'applied', and may well have reached
    'interview_invite' first. Counting only current status would make the funnel collapse
    as outcomes arrive, which is exactly backwards.
    """
    user_id = claims["sub"]

    reached = dict(
        db.query(
            ApplicationEvent.status,
            func.count(func.distinct(ApplicationEvent.application_id)),
        )
        .join(Application, Application.id == ApplicationEvent.application_id)
        .filter(Application.user_id == user_id)
        .group_by(ApplicationEvent.status)
        .all()
    )

    total = (
        db.query(func.count(Application.id))
        .filter(Application.user_id == user_id)
        .scalar()
        or 0
    )
    rejected = reached.get("rejected", 0)

    stages = []
    baseline = max(reached.get("applied", 0), total)
    for stage in FUNNEL_STAGES:
        count = reached.get(stage, 0) if stage != "applied" else baseline
        stages.append(
            {
                "stage": stage,
                "count": count,
                "percent_of_applied": round(count / baseline * 100, 1)
                if baseline
                else 0.0,
            }
        )

    return {
        "total_applications": total,
        "rejected": rejected,
        "awaiting_response": max(total - rejected - reached.get("offer", 0), 0),
        "stages": stages,
    }


@router.get("/resume-performance")
def resume_performance(
    claims: dict = Depends(get_current_claims), db: Session = Depends(get_db)
):
    """Response rate per resume version — the A/B test that makes tailoring measurable
    instead of a vibe.

    Deliberately reports the sample size next to every rate: 1 interview from 2
    applications is a 50% response rate and means nothing. Showing the rate without the
    denominator is how people fool themselves with small samples.
    """
    totals = (
        db.query(Application.resume_version, func.count(Application.id))
        .filter(Application.user_id == claims["sub"])
        .group_by(Application.resume_version)
        .all()
    )

    # Positive outcomes come from EVENTS, so an application that reached an interview and
    # was later rejected still counts as a positive response — which is what "did this
    # resume get replies?" actually means.
    positives = dict(
        db.query(
            Application.resume_version,
            func.count(func.distinct(ApplicationEvent.application_id)),
        )
        .join(ApplicationEvent, ApplicationEvent.application_id == Application.id)
        .filter(
            Application.user_id == claims["sub"],
            ApplicationEvent.status.in_(["assessment", "interview_invite", "next_round", "offer"]),
        )
        .group_by(Application.resume_version)
        .all()
    )

    results = []
    for version, applications in totals:
        positive = positives.get(version, 0)
        results.append(
            {
                "resume_version": version or "(unversioned)",
                "applications": applications,
                "positive_responses": positive,
                "response_rate_percent": round(positive / applications * 100, 1)
                if applications
                else 0.0,
                "sample_warning": "too few applications to be meaningful"
                if applications < 10
                else None,
            }
        )

    return sorted(results, key=lambda r: r["applications"], reverse=True)
