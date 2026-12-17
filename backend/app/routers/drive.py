import base64
import hashlib
import json
import re
import secrets
from datetime import datetime, timedelta, timezone
from urllib.parse import urlencode

import httpx
from fastapi import APIRouter, Depends, File, HTTPException, UploadFile, Request
from fastapi.responses import RedirectResponse
from pydantic import BaseModel
from sqlalchemy.orm import Session

from app.core.config import settings
from app.core.features import require_gmail_inbox_sync
from app.core.origins import trusted_frontend
from app.core.crypto import encrypt, decrypt
from app.core.resume_parser import parse_upload, ResumeParseError
from app.db import get_db
from app.deps import get_current_claims
from app.models import GoogleCredential
from app.workspace_models import (
    DriveCredential,
    OAuthState,
    GoogleLoginState,
    ServiceCredential,
)
from app.services.google import google_config, credential, access_token
from app.routers.documents import add_document, document_out

router = APIRouter(tags=["google-drive"])
SCOPES = {
    "drive": "https://www.googleapis.com/auth/drive.file",
    "gmail": "https://www.googleapis.com/auth/gmail.readonly",
    "gmail_send": "https://www.googleapis.com/auth/gmail.send",
    "contacts": "https://www.googleapis.com/auth/contacts.readonly",
    "calendar": "https://www.googleapis.com/auth/calendar.app.created",
}
GMAIL_SERVICES = ("gmail_send", "contacts")
SCOPES["gmail_bundle"] = " ".join(SCOPES[name] for name in GMAIL_SERVICES)


@router.get("/drive/status")
def status(claims=Depends(get_current_claims), db: Session = Depends(get_db)):
    config = google_config(db)
    row = credential(db, claims["sub"], "drive")
    return {
        "configured": bool(config["client_id"] and config["client_secret"]),
        "connected": bool(row),
        "google_email": row.google_email if row else None,
        "picker_available": bool(config["picker_key"] and config["project_number"]),
        "permission": "Only files created or explicitly selected for this app (drive.file)",
    }


def begin_connect(db, user_id, purpose, frontend=None):
    if purpose == "gmail":
        require_gmail_inbox_sync()
    config = dict(google_config(db))
    frontend = trusted_frontend(saved=frontend)
    config["redirect_uri"] = frontend + "/api/drive/callback"
    if not config["client_id"] or not config["client_secret"]:
        raise HTTPException(
            503, "The owner must configure Google OAuth in Settings first"
        )
    state = secrets.token_urlsafe(32)
    verifier = secrets.token_urlsafe(48)
    challenge = (
        base64.urlsafe_b64encode(hashlib.sha256(verifier.encode()).digest())
        .decode()
        .rstrip("=")
    )
    db.add(
        OAuthState(
            state_hash=hashlib.sha256(state.encode()).hexdigest(),
            user_id=user_id,
            purpose=purpose,
            encrypted_verifier=encrypt(
                json.dumps({"verifier": verifier, "frontend_url": frontend})
            ),
            expires_at=datetime.now(timezone.utc) + timedelta(minutes=10),
        )
    )
    db.commit()
    params = {
        "client_id": config["client_id"],
        "redirect_uri": config["redirect_uri"],
        "response_type": "code",
        "scope": "openid email " + SCOPES[purpose],
        "state": state,
        "access_type": "offline",
        "prompt": "consent",
        "include_granted_scopes": "false",
        "code_challenge": challenge,
        "code_challenge_method": "S256",
    }
    other = (credential(db, user_id, "gmail_send") or credential(db, user_id, "gmail")) if purpose == "drive" else credential(db, user_id, "drive")
    if other and other.google_email:
        params["login_hint"] = other.google_email
    return {
        "authorization_url": "https://accounts.google.com/o/oauth2/v2/auth?"
        + urlencode(params)
    }


@router.get("/drive/connect")
def connect(
    request: Request, claims=Depends(get_current_claims), db: Session = Depends(get_db)
):
    return begin_connect(db, claims["sub"], "drive", trusted_frontend(request))


@router.get("/drive/callback")
async def callback(
    request: Request,
    code: str = "",
    state: str = "",
    error: str = "",
    db: Session = Depends(get_db),
):
    login_row = db.get(GoogleLoginState, hashlib.sha256(state.encode()).hexdigest())
    if login_row:
        from app.routers.google_login import finish_login

        return await finish_login(db, login_row, request, code, error)
    row = db.get(OAuthState, hashlib.sha256(state.encode()).hexdigest())
    if not row:
        raise HTTPException(400, "Invalid or already-used Google connection state")
    expires = (
        row.expires_at.replace(tzinfo=timezone.utc)
        if row.expires_at.tzinfo is None
        else row.expires_at
    )
    if expires < datetime.now(timezone.utc):
        db.delete(row)
        db.commit()
        raise HTTPException(400, "Google connection state expired; connect again")
    user_id, purpose, verifier = (
        row.user_id,
        row.purpose,
        decrypt(row.encrypted_verifier),
    )
    frontend = trusted_frontend(request)
    try:
        stored = json.loads(verifier)
        if isinstance(stored, dict):
            verifier = stored["verifier"]
            frontend = trusted_frontend(request, stored.get("frontend_url"))
    except (ValueError, TypeError):
        pass
    db.delete(row)
    db.commit()
    if purpose not in SCOPES:
        raise HTTPException(400, "Unknown Google service")
    destination = "/settings"
    if error or not code:
        return RedirectResponse(frontend + destination + "?google=cancelled")
    config = dict(google_config(db))
    config["redirect_uri"] = frontend + "/api/drive/callback"
    async with httpx.AsyncClient(timeout=25) as client:
        response = await client.post(
            "https://oauth2.googleapis.com/token",
            data={
                "client_id": config["client_id"],
                "client_secret": config["client_secret"],
                "redirect_uri": config["redirect_uri"],
                "code": code,
                "code_verifier": verifier,
                "grant_type": "authorization_code",
            },
        )
        if response.status_code != 200:
            raise HTTPException(
                502,
                "Google token exchange failed; verify the redirect URI in Google Cloud",
            )
        tokens = response.json()
        granted = tokens.get("scope", "")
        if not set(SCOPES[purpose].split()).issubset(granted.split()):
            raise HTTPException(
                403, "The required Google permissions were not all granted; connect again and review the requested access"
            )
        if purpose == "drive" and "gmail." in granted:
            raise HTTPException(
                403,
                "Drive Picker requires a separate Drive-only grant; reconnect with only Drive permissions",
            )
        purposes = GMAIL_SERVICES if purpose == "gmail_bundle" else (purpose,)
        existing_rows = {name: credential(db, user_id, name) for name in purposes}
        refresh = tokens.get("refresh_token")
        if not tokens.get("access_token"):
            raise HTTPException(
                502, "Google returned no access token; connect again"
            )
        info = await client.get(
            "https://www.googleapis.com/oauth2/v3/userinfo",
            headers={"Authorization": "Bearer " + tokens["access_token"]},
        )
        if info.status_code != 200 or not info.json().get("email"):
            raise HTTPException(
                502, "Google account identity could not be verified. Connect again"
            )
    email = info.json()["email"]
    if not refresh:
        # A refresh token from a different account or a narrower grant must not
        # silently back a newly connected feature. Validate the entire bundle
        # before modifying any credential.
        for name, existing in existing_rows.items():
            if (
                existing is None
                or not existing.encrypted_refresh_token
                or (existing.google_email or "").casefold() != email.casefold()
                or not set(SCOPES[name].split()).issubset(existing.scopes.split())
            ):
                raise HTTPException(
                    409, "Google returned no reusable refresh token; reconnect and approve offline access for this account"
                )
    expires_at = datetime.now(timezone.utc) + timedelta(
        seconds=tokens.get("expires_in", 3600)
    )
    for name, existing in existing_rows.items():
        if existing is None:
            model = DriveCredential if name == "drive" else GoogleCredential if name == "gmail" else ServiceCredential
            existing = model(user_id=user_id)
            if name not in {"drive", "gmail"}:
                existing.service = name
            db.add(existing)
        if refresh:
            existing.encrypted_refresh_token = encrypt(refresh)
        existing.encrypted_access_token = encrypt(tokens["access_token"])
        existing.access_token_expires_at = expires_at
        existing.scopes = granted
        if name == "gmail" and existing.google_email != email:
            existing.last_synced_at = None
        existing.google_email = email
    db.commit()
    suffix = "#google-gmail" if purpose == "gmail_bundle" else ""
    return RedirectResponse(frontend + destination + "?google=connected" + suffix)


@router.delete("/drive/disconnect")
def disconnect(claims=Depends(get_current_claims), db: Session = Depends(get_db)):
    row = credential(db, claims["sub"], "drive")
    if row:
        db.delete(row)
        db.commit()
    return {
        "disconnected": True,
        "note": "Stored Drive tokens removed; you can also revoke the app in your Google account",
    }


@router.get("/drive/files")
async def files(claims=Depends(get_current_claims), db: Session = Depends(get_db)):
    token = await access_token(db, claims["sub"])
    async with httpx.AsyncClient(timeout=25) as client:
        response = await client.get(
            "https://www.googleapis.com/drive/v3/files",
            params={
                "pageSize": 100,
                "q": "trashed = false",
                "fields": "files(id,name,mimeType,size),nextPageToken",
            },
            headers={"Authorization": f"Bearer {token}"},
        )
    if response.status_code != 200:
        raise HTTPException(502, "Could not list permitted Drive files")
    return response.json()


@router.get("/drive/picker-token")
async def picker_token(
    claims=Depends(get_current_claims), db: Session = Depends(get_db)
):
    config = google_config(db)
    row = credential(db, claims["sub"], "drive")
    if not row or "gmail." in row.scopes:
        raise HTTPException(409, "Reconnect the separate Drive-only account grant")
    if not config["picker_key"] or not config["project_number"]:
        raise HTTPException(
            409, "Owner must configure the Google Picker key and project number"
        )
    return {
        "access_token": await access_token(db, claims["sub"]),
        "developer_key": config["picker_key"],
        "app_id": config["project_number"],
    }


class FileSelection(BaseModel):
    file_id: str
    collection_id: str | None = None


@router.post("/drive/import")
async def import_file(
    payload: FileSelection,
    claims=Depends(get_current_claims),
    db: Session = Depends(get_db),
):
    from app.services.collections import own_collection, attach_document

    if payload.collection_id:
        own_collection(db, claims["sub"], payload.collection_id)
    if not re.fullmatch(r"[A-Za-z0-9_-]{8,200}", payload.file_id):
        raise HTTPException(400, "Invalid Drive file identifier")
    token = await access_token(db, claims["sub"])
    headers = {"Authorization": f"Bearer {token}"}
    url = "https://www.googleapis.com/drive/v3/files/" + payload.file_id
    async with httpx.AsyncClient(timeout=35) as client:
        meta = await client.get(
            url, params={"fields": "id,name,mimeType,size"}, headers=headers
        )
        if meta.status_code != 200:
            raise HTTPException(
                403,
                "The app cannot access this file; select it using Google Picker first",
            )
        item = meta.json()
        if int(item.get("size", 0)) > settings.max_upload_bytes:
            raise HTTPException(413, "Drive import limit is 3 MB")
        is_google_doc = item["mimeType"] == "application/vnd.google-apps.document"
        endpoint = url + "/export" if is_google_doc else url
        params = {"mimeType": "text/plain"} if is_google_doc else {"alt": "media"}
        async with client.stream(
            "GET", endpoint, params=params, headers=headers
        ) as response:
            if response.status_code != 200:
                raise HTTPException(502, "Could not download the selected Drive file")
            data = bytearray()
            async for chunk in response.aiter_bytes():
                data.extend(chunk)
                if len(data) > settings.max_upload_bytes:
                    raise HTTPException(413, "Drive import limit is 3 MB")
    try:
        text = (
            bytes(data).decode("utf-8")
            if is_google_doc
            else parse_upload(item["name"], bytes(data))[0]
        )
    except (ResumeParseError, UnicodeError) as error:
        raise HTTPException(
            422,
            "Unsupported or unreadable Drive document; use Google Docs, PDF, DOCX, TXT or Markdown",
        ) from error
    row = add_document(
        db, claims["sub"], item["name"], text, "google_drive", payload.file_id
    )
    if payload.collection_id:
        attach_document(db, claims["sub"], payload.collection_id, row.id)
    return document_out(row)


@router.post("/drive/upload")
async def upload(
    file: UploadFile = File(...),
    claims=Depends(get_current_claims),
    db: Session = Depends(get_db),
):
    token = await access_token(db, claims["sub"])
    data = await file.read(settings.max_upload_bytes + 1)
    if not data or len(data) > settings.max_upload_bytes:
        raise HTTPException(413, "Choose a file between 1 byte and 3 MB")
    filename = (file.filename or "document").replace("\\", "/").rsplit("/", 1)[-1][:180]
    async with httpx.AsyncClient(timeout=45) as client:
        response = await client.post(
            "https://www.googleapis.com/upload/drive/v3/files",
            params={"uploadType": "multipart", "fields": "id,name,webViewLink"},
            headers={"Authorization": f"Bearer {token}"},
            files={
                "metadata": (None, json.dumps({"name": filename}), "application/json"),
                "file": (
                    filename,
                    data,
                    file.content_type or "application/octet-stream",
                ),
            },
        )
    if response.status_code not in {200, 201}:
        raise HTTPException(
            502, "Drive upload failed; verify storage quota and file permission"
        )
    return response.json()
