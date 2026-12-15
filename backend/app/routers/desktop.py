"""System-browser approval with a one-use, proof-bound desktop session exchange."""

import base64
import hashlib
import secrets
from datetime import datetime, timedelta, timezone

from fastapi import APIRouter, Depends, HTTPException, Request, Response
from pydantic import BaseModel, Field
from sqlalchemy import delete, update
from sqlalchemy.orm import Session

from app.core.origins import trusted_frontend
from app.db import get_db
from app.deps import get_current_claims
from app.models import User
from app.routers.auth import _issue_tokens
from app.workspace_models import DesktopLogin

router = APIRouter(prefix="/auth/desktop", tags=["desktop-login"])


def pending_request(db, ticket):
    row = db.get(DesktopLogin, ticket)
    if not row:
        raise HTTPException(
            404, "Desktop request not found. Start sign-in in the app again"
        )
    expires = (
        row.expires_at.replace(tzinfo=timezone.utc)
        if row.expires_at.tzinfo is None
        else row.expires_at
    )
    if expires <= datetime.now(timezone.utc):
        raise HTTPException(
            410, "Desktop request expired. Start sign-in in the app again"
        )
    return row


class Start(BaseModel):
    code_challenge: str = Field(pattern=r"^[A-Za-z0-9_-]{43}$")


@router.post("/start")
def start(payload: Start, request: Request, db: Session = Depends(get_db)):
    now = datetime.now(timezone.utc)
    db.query(DesktopLogin).filter(DesktopLogin.expires_at < now).delete()
    if db.query(DesktopLogin).count() >= 100:
        raise HTTPException(429, "Too many pending desktop requests. Try again shortly")
    row = DesktopLogin(
        id=secrets.token_urlsafe(32),
        code_challenge=payload.code_challenge,
        expires_at=now + timedelta(minutes=5),
    )
    db.add(row)
    db.commit()
    return {
        "ticket": row.id,
        "approval_url": trusted_frontend(request) + "/desktop/connect?ticket=" + row.id,
        "expires_at": row.expires_at.isoformat(),
    }


@router.get("/request/{ticket}")
def status(ticket: str, db: Session = Depends(get_db)):
    row = pending_request(db, ticket)
    return {
        "status": "approved" if row.user_id else "pending",
        "expires_at": row.expires_at.isoformat(),
    }


class Ticket(BaseModel):
    ticket: str = Field(pattern=r"^[A-Za-z0-9_-]{43}$")


@router.post("/authorize")
def authorize(
    payload: Ticket, claims=Depends(get_current_claims), db: Session = Depends(get_db)
):
    row = pending_request(db, payload.ticket)
    changed = db.execute(
        update(DesktopLogin)
        .where(
            DesktopLogin.id == row.id,
            DesktopLogin.user_id.is_(None),
            DesktopLogin.expires_at > datetime.now(timezone.utc),
        )
        .values(user_id=claims["sub"]),
        execution_options={"synchronize_session": False},
    )
    db.commit()
    if changed.rowcount != 1:
        raise HTTPException(
            409, "This desktop request was already approved. Return to the app"
        )
    return {"approved": True}


class Exchange(Ticket):
    verifier: str = Field(pattern=r"^[A-Za-z0-9_-]{43,128}$")


@router.post("/exchange")
def exchange(payload: Exchange, response: Response, db: Session = Depends(get_db)):
    row = pending_request(db, payload.ticket)
    challenge = (
        base64.urlsafe_b64encode(hashlib.sha256(payload.verifier.encode()).digest())
        .decode()
        .rstrip("=")
    )
    if not secrets.compare_digest(challenge, row.code_challenge):
        raise HTTPException(403, "Desktop sign-in proof did not match")
    if not row.user_id:
        response.status_code = 202
        return {"status": "pending"}
    user = db.get(User, row.user_id)
    if not user or not user.is_active:
        raise HTTPException(401, "Account unavailable")
    changed = db.execute(
        delete(DesktopLogin).where(
            DesktopLogin.id == row.id,
            DesktopLogin.user_id == user.id,
            DesktopLogin.expires_at > datetime.now(timezone.utc),
        ),
        execution_options={"synchronize_session": False},
    )
    if changed.rowcount != 1:
        db.rollback()
        raise HTTPException(409, "Desktop request was already exchanged")
    # _issue_tokens commits the consumed request and new refresh token together.
    _issue_tokens(db, user, response)
    return {"status": "ready"}
