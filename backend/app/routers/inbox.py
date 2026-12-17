import hashlib
import json
import re
from datetime import datetime, timezone, timedelta
from typing import Literal
from email.utils import parsedate_to_datetime

import httpx
from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from app.core.crypto import encrypt, decrypt
from app.core.features import require_gmail_inbox_sync
from app.db import get_db
from app.deps import get_current_claims
from app.models import (
    Application,
    ApplicationEvent,
    GoogleCredential,
    ResumeVersion,
    Notification,
)
from app.workspace_models import InboxCandidate
from app.services.google import credential, access_token, google_config
from app.routers.drive import begin_connect
from app.core.origins import trusted_frontend

router = APIRouter(tags=["inbox"])
Status = Literal[
    "applied", "assessment", "next_round", "rejected", "interview_invite", "offer", "recruiter_outreach"
]


@router.get("/auth/google/status")
def status(claims=Depends(get_current_claims), db: Session = Depends(get_db)):
    config, row = google_config(db), credential(db, claims["sub"], "gmail")
    return {
        "configured": bool(config["client_id"] and config["client_secret"]),
        "connected": bool(row),
        "google_email": row.google_email if row else None,
        "last_synced_at": row.last_synced_at.isoformat()
        if row and row.last_synced_at
        else None,
        "message": "Manage Gmail sending and Contacts in Integrations.",
    }


@router.get("/auth/google/connect")
def connect(request: Request, claims=Depends(get_current_claims), db: Session = Depends(get_db)):
    require_gmail_inbox_sync()
    return begin_connect(db, claims["sub"], "gmail", trusted_frontend(request))


@router.delete("/auth/google/disconnect")
def disconnect(claims=Depends(get_current_claims), db: Session = Depends(get_db)):
    row = credential(db, claims["sub"], "gmail")
    if row:
        db.delete(row)
        db.commit()
    return {"disconnected": True}


def propose(subject, snippet):
    value = (subject + " " + snippet).lower()
    rules = [
        (
            "rejected",
            ["not moving forward", "will not be proceeding", "other candidates", "not selected", "position has been filled", "regret to inform"],
        ),
        ("offer", ["offer of employment", "offer letter", "pleased to offer"]),
        ("assessment", ["online assessment", "coding assessment", "complete the assessment", "assessment invitation", "take-home", "take home assignment", "coding test", "hackerrank", "codility"]),
        ("next_round", ["next round", "next stage", "second round", "final round", "round 2", "round two", "further round"]),
        (
            "interview_invite",
            [
                "schedule an interview",
                "interview invitation",
                "invite you to interview",
                "interview availability",
                "schedule your interview",
                "schedule interview",
                "technical interview invitation",
            ],
        ),
        (
            "applied",
            [
                "application received",
                "thank you for applying",
                "thanks for applying",
                "received your application",
            ],
        ),
        ("recruiter_outreach", ["recruiter", "opportunity", "reaching out"]),
    ]
    def matches(text):
        return [name for name, phrases in rules if any(p in text for p in phrases)]
    # The subject describes the newest message; old snippets may quote earlier stages.
    found = matches(subject.lower()) or matches(value)
    if "rejected" in found and "offer" in found:
        return None
    # A specific outcome takes priority over generic acknowledgements/outreach.
    return found[0] if found else None


async def fetch_messages(token):
    headers = {"Authorization": "Bearer " + token}
    base = "https://gmail.googleapis.com/gmail/v1/users/me/messages"
    async with httpx.AsyncClient(timeout=30) as client:
        listing = await client.get(
            base,
            headers=headers,
            params={
                "maxResults": 50,
                "q": 'newer_than:30d {"application received" "thank you for applying" interview recruiter "offer letter" "not moving forward" assessment "coding test" "next round" "next stage" "take-home" hackerrank codility}',
            },
        )
        if listing.status_code != 200:
            raise HTTPException(
                502, "Gmail sync failed. Reconnect if Google access has expired."
            )
        result = []
        for item in listing.json().get("messages", [])[:50]:
            response = await client.get(
                base + "/" + item["id"],
                headers=headers,
                params=[
                    ("format", "metadata"),
                    ("metadataHeaders", "Subject"),
                    ("metadataHeaders", "From"),
                    ("metadataHeaders", "Date"),
                ],
            )
            if response.status_code != 200:
                raise HTTPException(
                    502, "Gmail did not return all messages. Retry the sync."
                )
            body = response.json()
            values = {
                h["name"].lower(): h["value"]
                for h in body.get("payload", {}).get("headers", [])
            }
            result.append(
                {
                    "message_id": item["id"],
                    "subject": values.get("subject", "(No subject)")[:500],
                    "sender": values.get("from", "")[:500],
                    "date": values.get("date", "")[:150],
                    "snippet": body.get("snippet", "")[:1500],
                }
            )
        return result


@router.post("/applications/sync-inbox", include_in_schema=False)
async def sync_inbox(claims=Depends(get_current_claims), db: Session = Depends(get_db)):
    require_gmail_inbox_sync()
    row = credential(db, claims["sub"], "gmail")
    if not row:
        raise HTTPException(409, "Connect Gmail first")
    last = row.last_synced_at
    if (
        last
        and (
            datetime.now(timezone.utc) - last.replace(tzinfo=timezone.utc)
        ).total_seconds()
        < 60
    ):
        raise HTTPException(429, "Wait one minute before syncing again")
    messages = await fetch_messages(await access_token(db, claims["sub"], "gmail"))
    count = 0
    for item in messages:
        key = hashlib.sha256(
            (claims["sub"] + ":" + item["message_id"]).encode()
        ).hexdigest()
        if (
            not db.query(InboxCandidate)
            .filter(InboxCandidate.message_key == key)
            .first()
        ):
            db.add(
                InboxCandidate(
                    user_id=claims["sub"],
                    message_key=key,
                    encrypted_metadata=encrypt(json.dumps(item)),
                    proposed_status=propose(item["subject"], item["snippet"]),
                )
            )
            db.flush()
            count += 1
    row.last_synced_at = datetime.now(timezone.utc)
    if count:
        db.add(
            Notification(
                user_id=claims["sub"],
                kind="inbox_review",
                title=f"{count} inbox suggestions ready",
                body="Review job-related messages before updating your tracker.",
                link="/applications",
            )
        )
    db.commit()
    return {
        "status": "completed",
        "new_candidates": count,
        "scanned": len(messages),
        "message": f"{count} new messages ready for review",
    }


@router.get("/applications/sync-status", include_in_schema=False)
def sync_status(_=Depends(get_current_claims)):
    require_gmail_inbox_sync()
    return {"status": "idle", "message": "Sync runs only when you click Sync inbox"}


@router.get("/applications/inbox-candidates", include_in_schema=False)
def candidates(claims=Depends(get_current_claims), db: Session = Depends(get_db)):
    require_gmail_inbox_sync()
    rows = (
        db.query(InboxCandidate)
        .filter(
            InboxCandidate.user_id == claims["sub"], InboxCandidate.reviewed.is_(False)
        )
        .order_by(InboxCandidate.created_at.desc())
        .limit(100)
        .all()
    )
    applications = db.query(Application).filter(Application.user_id == claims["sub"]).all()
    results = []
    for r in rows:
        metadata = json.loads(decrypt(r.encrypted_metadata))
        text = (metadata["subject"] + " " + metadata["sender"]).casefold()
        matches = [a for a in applications if len(a.company.strip()) >= 3 and a.company.strip().casefold() in text]
        results.append({
            "id": r.id,
            "proposed_status": r.proposed_status,
            "suggested_application_id": matches[0].id if len(matches) == 1 else None,
            **metadata,
        })
    return results


class Review(BaseModel):
    action: Literal["approve", "skip"]
    application_id: str | None = None
    company: str = Field(default="", max_length=200)
    role: str = Field(default="", max_length=200)
    status: Status = "applied"


@router.post("/applications/inbox-candidates/{candidate_id}/review", include_in_schema=False)
def review(
    candidate_id: str,
    payload: Review,
    claims=Depends(get_current_claims),
    db: Session = Depends(get_db),
):
    require_gmail_inbox_sync()
    row = (
        db.query(InboxCandidate)
        .filter(
            InboxCandidate.id == candidate_id, InboxCandidate.user_id == claims["sub"]
        )
        .with_for_update()
        .first()
    )
    if not row:
        raise HTTPException(404, "Message not found")
    if row.reviewed:
        return {"reviewed": True, "already_reviewed": True}
    if payload.action == "approve":
        metadata = json.loads(decrypt(row.encrypted_metadata))
        received_at = datetime.now(timezone.utc)
        try:
            parsed = parsedate_to_datetime(metadata.get("date", ""))
            parsed = parsed.replace(tzinfo=timezone.utc) if parsed.tzinfo is None else parsed.astimezone(timezone.utc)
            if datetime(2000, 1, 1, tzinfo=timezone.utc) <= parsed <= received_at + timedelta(days=1):
                received_at = parsed
        except (ValueError, TypeError, OverflowError):
            pass
        application = (
            db.query(Application)
            .filter(
                Application.id == payload.application_id,
                Application.user_id == claims["sub"],
            )
            .first()
            if payload.application_id
            else None
        )
        if payload.application_id and not application:
            raise HTTPException(404, "Application not found")
        if not application:
            if not payload.company.strip():
                raise HTTPException(
                    422, "Enter the company or select an existing application"
                )
            application = Application(
                user_id=claims["sub"],
                company=payload.company.strip(),
                role=payload.role,
                source="email",
                status=payload.status,
                applied_at=received_at,
            )
            db.add(application)
            db.flush()
        application.status = payload.status
        db.add(
            ApplicationEvent(
                application_id=application.id,
                status=payload.status,
                detail="User approved Gmail suggestion",
                gmail_message_id=row.message_key,
                occurred_at=received_at,
            )
        )
    row.reviewed = True
    db.commit()
    return {"reviewed": True}
