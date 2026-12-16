"""A scoped laptop credential can register only its authenticated model tunnel."""

import hashlib
import hmac
import re
import socket
import time

import httpx
from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field

from app.core.config import settings
from app.core.crypto import encrypt
from app.core.usage import feature_limit, reserve
from app.db import get_db
from app.deps import get_current_claims
from app.routers.settings import saved_setting, write_setting

router = APIRouter(prefix="/model-bridge", tags=["local-fallback"])


class Registration(BaseModel):
    url: str = Field(max_length=300)
    timestamp: int
    signature: str = Field(max_length=100)


class ManualConnection(BaseModel):
    url: str = Field(min_length=1, max_length=300)


def tunnel_origin(value):
    match = re.fullmatch(r"https://([a-z0-9-]+\.(?:trycloudflare\.com|ngrok-free\.app|ngrok-free\.dev))(?::443)?/?", value.strip(), re.I)
    if not match:
        raise HTTPException(400, "Paste a supported HTTPS ngrok or Cloudflare tunnel address only, without a path or query.")
    return "https://" + match.group(1).lower()


def can_manage(claims, db):
    operator = saved_setting(db, "local-masker-operator")
    return claims["role"] == "superadmin" or operator.get("user_id") == claims["sub"]


async def verify_bridge(url, token):
    try:
        async with httpx.AsyncClient(timeout=10, follow_redirects=False) as client:
            response = await client.get(url + "/health", headers={"Authorization": "Bearer " + token, "ngrok-skip-browser-warning": "true"})
    except httpx.TimeoutException:
        raise HTTPException(502, "The tunnel timed out. Keep the BAT running and check the latest tunnel address. Nothing was saved.") from None
    except httpx.ConnectError as error:
        cause = error
        for _ in range(8):
            if isinstance(cause, socket.gaierror):
                raise HTTPException(502, "This tunnel address is not resolving in public DNS. Pasting it cannot repair provider DNS; use a reachable address. Nothing was saved.") from None
            cause = cause.__cause__
            if cause is None:
                break
        raise HTTPException(502, "The public tunnel cannot be reached. Keep the BAT running and check the latest address. Nothing was saved.") from None
    except httpx.HTTPError:
        raise HTTPException(502, "The tunnel connection failed. Nothing was saved.") from None
    if response.status_code in {401, 403}:
        raise HTTPException(502, "The local bridge rejected its saved authentication token. Check the paired model configuration. Nothing was saved.")
    if response.status_code != 200:
        raise HTTPException(502, f"The tunnel returned HTTP {response.status_code}; the local bridge is not ready. Nothing was saved.")
    try:
        data = response.json()
        ready = data.get("device") == "local-masker" and data.get("weights_available") is True
    except (ValueError, AttributeError):
        ready = False
    if not ready:
        raise HTTPException(502, "The address did not return a ready PersonalPilot model bridge. Nothing was saved.")


def save_connection(db, url, timestamp):
    data = saved_setting(db, "integrations")
    write_setting(db, "integrations", {
        **data, "local_masker_url": url,
        "encrypted_local_token": encrypt(settings.local_masker_token),
        "local_fallback_enabled": True, "laptop_registered_at": timestamp,
    })


@router.get("/manual")
def manual_status(claims=Depends(get_current_claims), db=Depends(get_db)):
    if not can_manage(claims, db):
        return {"can_manage": False}
    data = saved_setting(db, "integrations")
    return {"can_manage": True, "url": data.get("local_masker_url", ""),
            "token_configured": bool(settings.local_masker_token)}


@router.put("/manual")
async def manual_connect(payload: ManualConnection, claims=Depends(get_current_claims), db=Depends(get_db)):
    if not can_manage(claims, db):
        raise HTTPException(403, "Only the owner or designated local-model operator can change this shared connection")
    if not settings.local_masker_token:
        raise HTTPException(503, "The local bridge authentication token is not configured")
    url = tunnel_origin(payload.url)
    reserve(claims["sub"], "model tunnel pairing", feature_limit(claims["role"]))
    await verify_bridge(url, settings.local_masker_token)
    save_connection(db, url, int(time.time()))
    return {"connected": True, "url": url,
            "message": "Local model connected. Open Privacy Lab, check the connection and select Local."}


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
    url = tunnel_origin(payload.url)
    await verify_bridge(url, settings.local_masker_token)
    save_connection(db, url, payload.timestamp)
    return {
        "registered": True,
        "mode": "fallback_only",
        "message": "Auto tries Modal first. Select Local in Privacy Lab to use this registered model directly.",
    }
