"""A scoped laptop credential can register only its authenticated model tunnel."""

import hashlib
import hmac
import time
from urllib.parse import urlsplit

import httpx
from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field

from app.core.config import settings
from app.core.crypto import encrypt
from app.db import get_db
from app.routers.settings import saved_setting, write_setting

router = APIRouter(prefix="/model-bridge", tags=["local-fallback"])


class Registration(BaseModel):
    url: str = Field(max_length=300)
    timestamp: int
    signature: str = Field(max_length=100)


@router.post("/register")
async def register(payload: Registration, db=Depends(get_db)):
    if not settings.local_pairing_key or not settings.local_masker_token:
        raise HTTPException(503, "Automatic laptop pairing is not configured")
    message = f"{payload.timestamp}\n{payload.url}".encode()
    expected = hmac.new(
        settings.local_pairing_key.encode(), message, hashlib.sha256
    ).hexdigest()
    if abs(time.time() - payload.timestamp) > 120 or not hmac.compare_digest(
        payload.signature, expected
    ):
        raise HTTPException(401, "Laptop registration signature is invalid or expired")
    parsed = urlsplit(payload.url)
    if (
        parsed.scheme != "https"
        or not parsed.hostname
        or not parsed.hostname.endswith(".trycloudflare.com")
        or parsed.username
        or parsed.password
        or parsed.port not in {None, 443}
        or parsed.query
        or parsed.fragment
        or parsed.path not in {"", "/"}
    ):
        raise HTTPException(
            400, "Only an HTTPS Cloudflare quick-tunnel origin can be registered"
        )
    url = payload.url.rstrip("/")
    try:
        async with httpx.AsyncClient(timeout=15, follow_redirects=False) as client:
            response = await client.get(
                url + "/health",
                headers={"Authorization": "Bearer " + settings.local_masker_token},
            )
        if (
            response.status_code != 200
            or response.json().get("device") != "local-masker"
            or not response.json().get("weights_available")
        ):
            raise ValueError()
    except (httpx.HTTPError, ValueError):
        raise HTTPException(
            502, "Laptop model bridge is not ready; no endpoint was changed"
        ) from None
    data = saved_setting(db, "integrations")
    write_setting(
        db,
        "integrations",
        {
            **data,
            "local_masker_url": url,
            "encrypted_local_token": encrypt(settings.local_masker_token),
            "local_fallback_enabled": True,
            "laptop_registered_at": payload.timestamp,
        },
    )
    return {
        "registered": True,
        "mode": "fallback_only",
        "message": "Auto tries Modal first. Select Laptop in Privacy Lab to use this registered model directly.",
    }
