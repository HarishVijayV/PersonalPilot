from datetime import datetime, timedelta, timezone

import httpx
from fastapi import HTTPException

from app.core.config import settings
from app.core.crypto import decrypt, encrypt
from app.models import GoogleCredential
from app.workspace_models import DriveCredential, ServiceCredential
from app.routers.settings import saved_setting


def google_config(db):
    data = saved_setting(db, "integrations")
    return {
        "client_id": data.get("google_client_id") or settings.google_client_id,
        "client_secret": decrypt(data["encrypted_google_secret"])
        if data.get("encrypted_google_secret")
        else settings.google_client_secret,
        "picker_key": data.get("google_picker_api_key")
        or settings.google_picker_api_key,
        "project_number": data.get("google_project_number")
        or settings.google_project_number,
        "redirect_uri": settings.frontend_url.rstrip("/") + "/api/drive/callback",
    }


def credential(db, user_id, purpose):
    if purpose not in {"drive", "gmail"}:
        return db.query(ServiceCredential).filter_by(user_id=user_id, service=purpose).first()
    model = DriveCredential if purpose == "drive" else GoogleCredential
    return db.query(model).filter(model.user_id == user_id).first()


async def access_token(db, user_id, purpose="drive"):
    row = credential(db, user_id, purpose)
    if not row:
        raise HTTPException(409, f"Connect Google {purpose.title()} first")
    expires = row.access_token_expires_at
    if expires and expires.tzinfo is None:
        expires = expires.replace(tzinfo=timezone.utc)
    if (
        expires
        and expires > datetime.now(timezone.utc) + timedelta(minutes=2)
        and row.encrypted_access_token
    ):
        return decrypt(row.encrypted_access_token)
    config = google_config(db)
    async with httpx.AsyncClient(timeout=25) as client:
        response = await client.post(
            "https://oauth2.googleapis.com/token",
            data={
                "client_id": config["client_id"],
                "client_secret": config["client_secret"],
                "refresh_token": decrypt(row.encrypted_refresh_token),
                "grant_type": "refresh_token",
            },
        )
    if response.status_code != 200:
        raise HTTPException(
            409, "Google access expired or was revoked. Reconnect your account."
        )
    body = response.json()
    row.encrypted_access_token = encrypt(body["access_token"])
    row.access_token_expires_at = datetime.now(timezone.utc) + timedelta(
        seconds=body.get("expires_in", 3600)
    )
    db.commit()
    return body["access_token"]
