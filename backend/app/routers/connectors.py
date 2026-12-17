import hashlib
import json
import logging
import secrets
from datetime import datetime, timedelta, timezone
from urllib.parse import urlencode

import httpx
from fastapi import APIRouter, Depends, HTTPException, Request
from fastapi.responses import RedirectResponse
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session
from sqlalchemy.exc import IntegrityError

from app.core.config import settings
from app.core.origins import trusted_frontend
from app.core.crypto import encrypt, decrypt
from app.core.usage import feature_limit, reserve
from app.db import get_db
from app.deps import get_current_claims
from app.models import Notification
from app.routers.drive import begin_connect, SCOPES, GMAIL_SERVICES
from app.routers.settings import saved_setting
from app.services.google import credential, google_config
from app.services import connectors as service
from app.workspace_models import OAuthState, ServiceCredential, ActionProposal, AppSetting

router = APIRouter(tags=["integrations"])


def github_config(db):
    values = saved_setting(db, "integrations")
    return {
        "client_id": values.get("github_client_id") or settings.github_client_id,
        "client_secret": decrypt(values["encrypted_github_secret"])
        if values.get("encrypted_github_secret")
        else settings.github_client_secret,
        "redirect_uri": settings.frontend_url.rstrip("/") + "/api/github/callback",
    }


@router.get("/connectors/status")
def status(claims=Depends(get_current_claims), db: Session = Depends(get_db)):
    google = google_config(db)
    available = bool(google["client_id"] and google["client_secret"])
    result = {}
    for name in ["drive", "gmail", "gmail_send", "contacts", "calendar", "github"]:
        row = credential(db, claims["sub"], name)
        ready = (
            bool(github_config(db)["client_id"] and github_config(db)["client_secret"])
            if name == "github"
            else available
        )
        result[name] = {
            "configured": ready,
            "connected": bool(row),
            "account": row.google_email if row else None,
            "repositories": service.service_settings(row).get("repositories", [])
            if name == "github"
            else [],
        }
    return result


@router.get("/connectors/google/{purpose}/connect")
def google_connect(
    purpose: str,
    request: Request,
    claims=Depends(get_current_claims),
    db: Session = Depends(get_db),
):
    if purpose not in SCOPES:
        raise HTTPException(404, "Service not supported")
    return begin_connect(db, claims["sub"], purpose, trusted_frontend(request))


@router.delete("/connectors/{name}")
def disconnect(
    name: str, claims=Depends(get_current_claims), db: Session = Depends(get_db)
):
    if name not in {*SCOPES, "github"}:
        raise HTTPException(404, "Service not supported")
    names = ("gmail", *GMAIL_SERVICES) if name == "gmail_bundle" else (name,)
    for service_name in names:
        row = credential(db, claims["sub"], service_name)
        if row:
            db.delete(row)
    if "contacts" in names:
        db.query(AppSetting).filter_by(key="contacts-cache:user:" + claims["sub"]).delete()
    db.commit()
    return {"disconnected": True}


@router.get("/github/connect")
def github_connect(claims=Depends(get_current_claims), db: Session = Depends(get_db)):
    config = github_config(db)
    if not config["client_id"] or not config["client_secret"]:
        raise HTTPException(
            409, "The owner must configure the GitHub OAuth app in Advanced settings"
        )
    state = secrets.token_urlsafe(32)
    db.add(
        OAuthState(
            state_hash=hashlib.sha256(state.encode()).hexdigest(),
            user_id=claims["sub"],
            purpose="github",
            encrypted_verifier=encrypt(""),
            expires_at=datetime.now(timezone.utc) + timedelta(minutes=10),
        )
    )
    db.commit()
    return {
        "authorization_url": "https://github.com/login/oauth/authorize?"
        + urlencode(
            {
                "client_id": config["client_id"],
                "redirect_uri": config["redirect_uri"],
                "scope": "repo read:user",
                "state": state,
            }
        )
    }


@router.get("/github/callback")
async def github_callback(
    code: str = "", state: str = "", error: str = "", db: Session = Depends(get_db)
):
    row = db.get(OAuthState, hashlib.sha256(state.encode()).hexdigest())
    if (
        not row
        or row.purpose != "github"
        or service.utc(row.expires_at) <= datetime.now(timezone.utc)
    ):
        raise HTTPException(400, "GitHub connection state expired or was already used")
    user_id = row.user_id
    db.delete(row)
    db.commit()
    if error or not code:
        return RedirectResponse(settings.frontend_url + "/settings?github=cancelled")
    config = github_config(db)
    async with httpx.AsyncClient(timeout=25) as client:
        response = await client.post(
            "https://github.com/login/oauth/access_token",
            headers={"Accept": "application/json"},
            data={
                "client_id": config["client_id"],
                "client_secret": config["client_secret"],
                "code": code,
                "redirect_uri": config["redirect_uri"],
            },
        )
        data = response.json()
        if not response.is_success or not data.get("access_token"):
            raise HTTPException(
                502, "GitHub token exchange failed; check OAuth application settings"
            )
        identity = await client.get(
            "https://api.github.com/user",
            headers={
                "Authorization": "Bearer " + data["access_token"],
                "Accept": "application/vnd.github+json",
            },
        )
        if not identity.is_success:
            raise HTTPException(502, "Could not verify the GitHub account")
    token_values = service.github_token_values(data)
    account = credential(db, user_id, "github")
    if account is None:
        account = ServiceCredential(user_id=user_id, service="github")
        db.add(account)
    elif account.google_email != identity.json()["login"]:
        account.encrypted_settings = encrypt(json.dumps({"repositories": []}))
    account.google_email = identity.json()["login"]
    for field, value in token_values.items():
        setattr(account, field, value)
    account.scopes = data.get("scope", "")
    db.commit()
    return RedirectResponse(settings.frontend_url + "/settings?github=connected")


@router.get("/github/repositories")
async def repositories(
    page: int = 1, claims=Depends(get_current_claims), db: Session = Depends(get_db)
):
    if not 1 <= page <= 20:
        raise HTTPException(422, "Page must be between 1 and 20")
    rows = await service.github_request(
        db,
        claims["sub"],
        "GET",
        "user/repos",
        params={"per_page": 50, "page": page, "sort": "updated"},
    )
    return {
        "repositories": [
            {
                "name": item["full_name"],
                "private": item["private"],
                "url": item["html_url"],
            }
            for item in rows
        ],
        "has_more": len(rows) == 50,
    }


class Repositories(BaseModel):
    repositories: list[str] = Field(max_length=20)


@router.put("/github/repositories")
async def save_repositories(
    payload: Repositories,
    claims=Depends(get_current_claims),
    db: Session = Depends(get_db),
):
    import re

    names = list(dict.fromkeys(payload.repositories))
    for repository in names:
        if not re.fullmatch(r"[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+", repository):
            raise HTTPException(422, "Invalid repository name")
        await service.github_request(db, claims["sub"], "GET", "repos/" + repository)
    row = service.github_credential(db, claims["sub"])
    service.save_service_settings(db, row, {"repositories": names})
    return {"saved": True}


@router.get("/contacts/search")
async def contacts(
    q: str = "", claims=Depends(get_current_claims), db: Session = Depends(get_db)
):
    if not 1 <= len(q.strip()) <= 100:
        return {"contacts": []}
    reserve(claims["sub"], "contact lookups", 100)
    from app.services.contact_search import search_contacts

    return await search_contacts(db, claims["sub"], q.strip())


@router.get("/calendar/events")
async def events(claims=Depends(get_current_claims), db: Session = Depends(get_db)):
    account = credential(db, claims["sub"], "calendar")
    calendar_id = service.service_settings(account).get("calendar_id")
    if not account or not calendar_id:
        return {"events": [], "scope": "PersonalPilot calendar"}
    from urllib.parse import quote

    now = datetime.now(timezone.utc)
    result = await service.google_request(
        db,
        claims["sub"],
        "calendar",
        "GET",
        f"calendar/v3/calendars/{quote(calendar_id, safe='')}/events",
        params={
            "singleEvents": "true",
            "orderBy": "startTime",
            "timeMin": now.isoformat(),
            "timeMax": (now + timedelta(days=14)).isoformat(),
            "maxResults": 50,
        },
    )
    items = [
        {
            "id": item["id"],
            "title": item.get("summary", "Event"),
            "start": item.get("start", {}).get("dateTime"),
            "url": item.get("htmlLink"),
            "reminders": item.get("reminders", {}),
        }
        for item in result.get("items", [])
    ]
    for event in items:
        if not event["start"]:
            continue
        beginning = datetime.fromisoformat(event["start"].replace("Z", "+00:00"))
        minutes = max(
            (
                reminder.get("minutes", 0)
                for reminder in event["reminders"].get("overrides", [])
            ),
            default=30,
        )
        if now <= beginning <= now + timedelta(minutes=minutes):
            key = "calendar:" + event["id"]
            if (
                not db.query(Notification)
                .filter_by(user_id=claims["sub"], posting_id=key)
                .first()
            ):
                db.add(
                    Notification(
                        user_id=claims["sub"],
                        kind="calendar_reminder",
                        title=event["title"],
                        body="Upcoming in your PersonalPilot calendar",
                        link=event["url"],
                        posting_id=key,
                    )
                )
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
    return {"events": items, "scope": "PersonalPilot calendar"}


@router.get("/actions")
def actions(claims=Depends(get_current_claims), db: Session = Depends(get_db)):
    rows = (
        db.query(ActionProposal)
        .filter_by(user_id=claims["sub"])
        .order_by(ActionProposal.created_at.desc())
        .limit(30)
        .all()
    )
    return [service.proposal_out(row) for row in rows]


@router.get("/actions/{proposal_id}")
def action(
    proposal_id: str, claims=Depends(get_current_claims), db: Session = Depends(get_db)
):
    row = (
        db.query(ActionProposal)
        .filter_by(id=proposal_id, user_id=claims["sub"])
        .first()
    )
    if not row:
        raise HTTPException(404, "Action not found")
    return service.proposal_out(row)


def refresh_saved_receipt(db, user_id, proposal_id):
    from app.services.demo_library import sync_action
    try:
        sync_action(db, user_id, proposal_id)
    except Exception:
        # The provider action has already committed. Never turn a receipt-copy
        # problem into a failed send response that encourages duplicate writes.
        db.rollback()
        logging.getLogger(__name__).warning("Saved chat receipt could not be refreshed")


@router.post("/actions/{proposal_id}/approve")
async def approve(
    proposal_id: str, claims=Depends(get_current_claims), db: Session = Depends(get_db)
):
    reserve(claims["sub"], "approved actions", feature_limit(claims["role"]))
    result = await service.execute_proposal(db, claims["sub"], proposal_id)
    refresh_saved_receipt(db, claims["sub"], proposal_id)
    return result


@router.delete("/actions/{proposal_id}")
def dismiss(
    proposal_id: str, claims=Depends(get_current_claims), db: Session = Depends(get_db)
):
    row = (
        db.query(ActionProposal)
        .filter_by(id=proposal_id, user_id=claims["sub"], status="pending")
        .first()
    )
    if not row:
        raise HTTPException(404, "Pending action not found")
    row.status = "dismissed"
    db.commit()
    refresh_saved_receipt(db, claims["sub"], proposal_id)
    return {"dismissed": True}
