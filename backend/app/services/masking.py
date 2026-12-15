import asyncio
import time

import httpx
from fastapi import HTTPException

from app.core.config import settings
from app.core.crypto import decrypt
from app.routers.settings import saved_setting, write_setting


async def mask_text(db, text, force_local=False):
    if not text.strip() or len(text) > 1800:
        raise HTTPException(
            400, "Model preview accepts up to 1,800 characters per passage"
        )
    config = saved_setting(db, "integrations")
    began = time.monotonic()
    failures = []
    if (
        not force_local
        and settings.masking_provider == "http"
        and settings.masking_api_url
        and settings.masking_api_token
    ):
        try:
            async with httpx.AsyncClient(timeout=100, follow_redirects=False) as client:
                response = await client.post(
                    settings.masking_api_url,
                    json={"text": text, "max_tokens": 1024},
                    headers={"Authorization": "Bearer " + settings.masking_api_token},
                )
            response.raise_for_status()
            output = response.json()["masked_text"]
            if not isinstance(output, str) or not output.strip():
                raise ValueError("Empty output")
            write_setting(
                db,
                "masker_status",
                {
                    "state": "ready",
                    "provider": "modal",
                    "elapsed_seconds": round(time.monotonic() - began, 2),
                },
            )
            return output, "modal"
        except Exception:
            failures.append(
                "The deployed masker HTTP connection is unavailable or timed out"
            )
    elif not force_local and settings.masking_provider != "local":
        try:
            import modal

            fn = modal.Function.from_name(
                settings.modal_masker_app, settings.modal_masker_function
            )
            output = await asyncio.wait_for(
                fn.remote.aio(text, max_tokens=1024), timeout=100
            )
            if not isinstance(output, str) or not output.strip():
                raise RuntimeError("Empty output")
            write_setting(
                db,
                "masker_status",
                {
                    "state": "ready",
                    "provider": "modal",
                    "elapsed_seconds": round(time.monotonic() - began, 2),
                },
            )
            return output, "modal"
        except Exception:
            failures.append(
                "The deployed masker is unavailable or exceeded its time limit"
            )
    enabled = (
        config.get("local_fallback_enabled")
        or settings.masking_provider == "local"
        or force_local
    )
    url = config.get("local_masker_url") or settings.local_masker_url
    encrypted = config.get("encrypted_local_token")
    token = decrypt(encrypted) if encrypted else settings.local_masker_token
    if enabled and url and token:
        try:
            async with httpx.AsyncClient(timeout=150, follow_redirects=False) as client:
                response = await client.post(
                    url.rstrip("/") + "/mask",
                    json={"text": text},
                    headers={"Authorization": f"Bearer {token}"},
                )
            response.raise_for_status()
            output = response.json()["masked_text"]
            if not isinstance(output, str) or not output.strip():
                raise ValueError("Empty output")
            write_setting(
                db,
                "masker_status",
                {
                    "state": "ready",
                    "provider": "laptop",
                    "elapsed_seconds": round(time.monotonic() - began, 2),
                },
            )
            return output, "laptop"
        except Exception:
            failures.append(
                "Laptop masker is offline, unreachable, or rejected authentication"
            )
    message = (
        "; ".join(failures)
        or "Configure the model connection or authenticated laptop fallback"
    )
    write_setting(db, "masker_status", {"state": "unavailable", "message": message})
    raise HTTPException(
        503,
        message
        + ". Start start-personalpilot.bat on your laptop and retry once it registers. No original text was forwarded to an external LLM.",
    )
