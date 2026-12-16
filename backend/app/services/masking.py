import asyncio
import time
from datetime import datetime, timezone

import httpx
from fastapi import HTTPException

from app.core.config import settings
from app.core.crypto import decrypt
from app.routers.settings import saved_setting, write_setting


def laptop_connection(db):
    config = saved_setting(db, "integrations")
    enabled = config.get("local_fallback_enabled") or settings.masking_provider == "local"
    url = config.get("local_masker_url") or settings.local_masker_url
    encrypted = config.get("encrypted_local_token")
    token = decrypt(encrypted) if encrypted else settings.local_masker_token
    return url, token, bool(enabled and url and token)


def compute_details(data):
    """Return only bounded display metadata, never bridge URLs or credentials."""
    compute = data.get("compute")
    if compute == "gpu" and data.get("gpu_verified") is True:
        name = data.get("gpu_name")
        if isinstance(name, str) and name.strip() and len(name) <= 100:
            label = name.strip().replace("NVIDIA ", "").replace("GeForce ", "").replace(" Laptop GPU", "")
            return {"compute": "gpu", "label": "Local · " + label}
    if compute == "cpu":
        return {"compute": "cpu", "label": "Local CPU"}
    return {"compute": "unverified", "label": "Local · GPU use unverified"}


async def laptop_status(db):
    url, token, enabled = laptop_connection(db)
    if not enabled:
        return {"available": False, "state": "not_configured", "label": "Local"}
    try:
        async with httpx.AsyncClient(timeout=8, follow_redirects=False) as client:
            response = await client.get(
                url.rstrip("/") + "/health",
                headers={"Authorization": f"Bearer {token}", "ngrok-skip-browser-warning": "true"},
            )
        response.raise_for_status()
        data = response.json()
        if data.get("device") != "local-masker" or not data.get("weights_available"):
            raise ValueError("Not ready")
        return {
            "available": True,
            "state": "reachable",
            **compute_details(data),
            "last_compute_at": data.get("last_compute_at"),
            "busy": bool(data.get("busy")),
        }
    except (httpx.HTTPError, ValueError, TypeError, AttributeError):
        return {"available": False, "state": "offline", "label": "Local"}


async def mask_text(
    db, text, force_local=False, *, source="auto", before_cloud=None,
    before_local=None, runtime_info=None,
):
    if not text.strip() or len(text) > 1800:
        raise HTTPException(
            400, "Model preview accepts up to 1,800 characters per passage"
        )
    local_only = force_local or source == "laptop" or (
        source == "auto" and settings.masking_provider == "local"
    )
    began = time.monotonic()
    failures = []
    if not local_only and before_cloud:
        before_cloud()
    if (
        not local_only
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
    elif not local_only:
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
    url, token, enabled = laptop_connection(db)
    if source != "modal" and enabled:
        if before_local:
            before_local()
        try:
            async with httpx.AsyncClient(timeout=150, follow_redirects=False) as client:
                response = await client.post(
                    url.rstrip("/") + "/mask",
                    json={"text": text},
                    headers={"Authorization": f"Bearer {token}", "ngrok-skip-browser-warning": "true"},
                )
            response.raise_for_status()
            data = response.json()
            output = data["masked_text"]
            if not isinstance(output, str) or not output.strip():
                raise ValueError("Empty output")
            details = compute_details(data)
            if runtime_info is not None:
                runtime_info.update(details)
            write_setting(
                db,
                "masker_status",
                {
                    "state": "ready",
                    "provider": "laptop",
                    **details,
                    "checked_at": datetime.now(timezone.utc).isoformat(),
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
        + ". Start start-masker.bat (model only) or start-personalpilot.bat (complete localhost), then select Local and retry once it registers. No original text was forwarded to a reasoning LLM.",
    )
