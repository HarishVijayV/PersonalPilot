"""Own-user notification reads. Inbox review and approved drafts create alerts in-process."""

from datetime import datetime, timezone

from fastapi import APIRouter, Depends, HTTPException, Query, status
from pydantic import BaseModel
from sqlalchemy.orm import Session

from app.db import get_db
from app.deps import get_current_claims
from app.models import Notification

router = APIRouter(prefix="/notifications", tags=["notifications"])


class NotificationOut(BaseModel):
    id: str
    kind: str
    title: str
    body: str | None
    link: str | None
    posting_id: str | None
    read: bool
    created_at: datetime

    class Config:
        from_attributes = True


@router.get("", response_model=list[NotificationOut])
def list_notifications(
    unread_only: bool = Query(False),
    limit: int = Query(30, le=100),
    claims: dict = Depends(get_current_claims),
    db: Session = Depends(get_db),
):
    query = db.query(Notification).filter(Notification.user_id == claims["sub"])
    if unread_only:
        query = query.filter(Notification.read.is_(False))
    return query.order_by(Notification.created_at.desc()).limit(limit).all()


@router.get("/unread-count")
def unread_count(
    claims: dict = Depends(get_current_claims), db: Session = Depends(get_db)
):
    """Just the number, for the badge.

    Its own endpoint because the bell polls this every 60 seconds and only needs an
    integer — fetching 30 full rows to count them would move real payload on a timer for
    no reason.
    """
    count = (
        db.query(Notification)
        .filter(Notification.user_id == claims["sub"], Notification.read.is_(False))
        .count()
    )
    return {"unread": count}


@router.post("/read-all")
def mark_all_read(
    claims: dict = Depends(get_current_claims), db: Session = Depends(get_db)
):
    updated = (
        db.query(Notification)
        .filter(Notification.user_id == claims["sub"], Notification.read.is_(False))
        .update({"read": True}, synchronize_session=False)
    )
    db.commit()
    return {"marked_read": updated}


@router.post("/{notification_id}/read", response_model=NotificationOut)
def mark_read(
    notification_id: str,
    claims: dict = Depends(get_current_claims),
    db: Session = Depends(get_db),
):
    notification = (
        db.query(Notification)
        .filter(
            Notification.id == notification_id, Notification.user_id == claims["sub"]
        )
        .first()
    )
    if not notification:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Not found")
    notification.read = True
    db.commit()
    db.refresh(notification)
    return notification
