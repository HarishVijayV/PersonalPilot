import json
from datetime import datetime, timezone

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field, SecretStr
from sqlalchemy.orm import Session

from app.core.config import settings
from app.core.crypto import encrypt, decrypt
from app.core.usage import feature_limit, reserve
from app.db import get_db
from app.deps import get_current_claims, require_owner
from app.services import llm
from app.workspace_models import AppSetting, LLMConfiguration
from app.models import User

router = APIRouter(prefix="/settings", tags=["settings"])


class WorkspaceAccess(BaseModel):
    registration_open: bool


@router.get("/access")
def access(_=Depends(require_owner), db: Session = Depends(get_db)):
    from app.routers.auth import registration_enabled

    return {
        "registration_open": registration_enabled(db),
        "users": db.query(User).count(),
        "max_users": settings.max_users,
    }


@router.put("/access")
def update_access(
    payload: WorkspaceAccess, _=Depends(require_owner), db: Session = Depends(get_db)
):
    write_setting(db, "registration", {"open": payload.registration_open})
    return {"saved": True}


@router.post("/embeddings/test")
async def test_embeddings(_=Depends(require_owner)):
    from starlette.concurrency import run_in_threadpool
    from app.services import rag

    try:
        model = await run_in_threadpool(rag.embedding_model)
        vector = await run_in_threadpool(
            lambda: list(model.query_embed(["Synthetic connection test"]))[0]
        )
        return {
            "ready": True,
            "dimensions": len(vector),
            "model": settings.embedding_model,
        }
    except Exception as error:
        # Only fixed synthetic input was used. This diagnostic is owner-only.
        return {
            "ready": False,
            "error_type": type(error).__name__,
            "reason": str(error)[:600],
        }


class CatalogueRequest(BaseModel):
    provider: str = "fireworks"
    api_key: SecretStr | None = None
    config_id: str | None = None


class ConfigurationRequest(CatalogueRequest):
    name: str = Field(min_length=1, max_length=80)
    model: str = Field(min_length=1, max_length=200)


@router.get("/llm")
def configurations(claims=Depends(get_current_claims), db: Session = Depends(get_db)):
    rows = db.query(LLMConfiguration).order_by(LLMConfiguration.created_at).all()
    if claims["role"] != "superadmin":
        rows = [r for r in rows if r.tested_at and r.tool_test_passed]
    return {
        "user_id": claims["sub"],
        "selected_config_id": llm.selected_config_id(db, claims["sub"]),
        "can_manage": claims["role"] == "superadmin",
        "configurations": [llm.public_config(r) for r in rows],
        "env_key_available": bool(settings.fireworks_api_key)
        if claims["role"] == "superadmin"
        else False,
    }


def resolve_key(payload, db):
    if payload.provider not in llm.PROVIDERS:
        raise HTTPException(400, "Unsupported provider")
    if payload.api_key and payload.api_key.get_secret_value():
        return payload.api_key.get_secret_value()
    row = db.get(LLMConfiguration, payload.config_id) if payload.config_id else None
    if row and row.provider == payload.provider:
        return decrypt(row.encrypted_key)
    return llm.configured_key(payload.provider)


def shared_provider_key(db, provider):
    if provider not in llm.PROVIDERS:
        raise HTTPException(400, "Unsupported provider")
    row = (
        db.query(LLMConfiguration)
        .filter(
            LLMConfiguration.provider == provider,
            LLMConfiguration.tool_test_passed.is_(True),
            LLMConfiguration.tested_at.is_not(None),
        )
        .order_by(
            LLMConfiguration.is_primary.desc(), LLMConfiguration.created_at.desc()
        )
        .first()
    )
    key = decrypt(row.encrypted_key) if row else llm.configured_key(provider)
    if not key:
        raise HTTPException(
            409, "The workspace owner needs to configure this provider key first"
        )
    return key


@router.get("/llm/catalogue")
async def shared_models(
    provider: str = "fireworks",
    claims=Depends(get_current_claims),
    db: Session = Depends(get_db),
):
    key = shared_provider_key(db, provider)
    reserve(claims["sub"], "model catalogue refreshes", 50)
    return {
        "models": await llm.catalogue(provider, key),
        "note": "Listed models still need a connection test. Provider credits and quotas apply.",
    }


class ModelSelectionRequest(BaseModel):
    model_config = {"extra": "forbid"}
    provider: str = "fireworks"
    model: str = Field(min_length=1, max_length=200)


@router.post("/llm/test-selection")
async def test_selection(
    payload: ModelSelectionRequest,
    claims=Depends(get_current_claims),
    db: Session = Depends(get_db),
):
    key = shared_provider_key(db, payload.provider)
    reserve(claims["sub"], "model tests", feature_limit(claims["role"]))
    available = await llm.catalogue(payload.provider, key)
    selected = next(
        (model for model in available if model["id"] == payload.model), None
    )
    if not selected:
        raise HTTPException(
            409,
            "This model is no longer listed. Refresh available models and choose another.",
        )
    candidate = LLMConfiguration(
        name=(selected.get("label") or payload.model.split("/")[-1])[:80],
        provider=payload.provider,
        model=payload.model,
        encrypted_key=encrypt(key),
        key_fingerprint=llm.key_fingerprint(key),
    )
    # Validate a temporary candidate. A failed user test must not invalidate an
    # existing shared model or change the owner's primary/backup configuration.
    await llm.test_configuration(candidate)
    row = (
        db.query(LLMConfiguration)
        .filter(
            LLMConfiguration.provider == payload.provider,
            LLMConfiguration.model == payload.model,
            LLMConfiguration.key_fingerprint == candidate.key_fingerprint,
        )
        .order_by(LLMConfiguration.is_primary.desc(), LLMConfiguration.created_at)
        .first()
    )
    if row:
        row.tested_at = candidate.tested_at
        row.tool_test_passed = candidate.tool_test_passed
        row.last_error = None
    else:
        row = candidate
        db.add(row)
    db.commit()
    write_setting(db, f"llm:user:{claims['sub']}", {"config_id": row.id})
    return llm.public_config(row)


class PreferredModel(BaseModel):
    config_id: str | None = None


@router.put("/llm/preference")
def preference(
    payload: PreferredModel,
    claims=Depends(get_current_claims),
    db: Session = Depends(get_db),
):
    choice = (
        llm.selected_config_id(db, claims["sub"], payload.config_id)
        if payload.config_id
        else None
    )
    write_setting(db, f"llm:user:{claims['sub']}", {"config_id": choice})
    return {"selected_config_id": choice}


@router.post("/llm/catalogue")
async def models(
    payload: CatalogueRequest, _=Depends(require_owner), db: Session = Depends(get_db)
):
    return {
        "models": await llm.catalogue(payload.provider, resolve_key(payload, db)),
        "note": "Availability is not a free-credit guarantee. Test before activation.",
    }


@router.post("/llm")
def save_configuration(
    payload: ConfigurationRequest,
    _=Depends(require_owner),
    db: Session = Depends(get_db),
):
    key = resolve_key(payload, db)
    if not key:
        raise HTTPException(400, "Enter the provider API key")
    row = LLMConfiguration(
        name=payload.name,
        provider=payload.provider,
        model=payload.model,
        encrypted_key=encrypt(key),
        key_fingerprint=llm.key_fingerprint(key),
    )
    db.add(row)
    db.commit()
    return llm.public_config(row)


@router.post("/llm/{config_id}/test")
async def test_model(
    config_id: str, _=Depends(require_owner), db: Session = Depends(get_db)
):
    row = db.get(LLMConfiguration, config_id)
    if not row:
        raise HTTPException(404, "Model configuration not found")
    row.tested_at = None
    row.tool_test_passed = False
    try:
        await llm.test_configuration(row)
    except HTTPException as error:
        row.last_error = str(error.detail)
        db.commit()
        raise
    db.commit()
    return llm.public_config(row)


class ActivateRequest(BaseModel):
    mode: str = "primary"


@router.post("/llm/{config_id}/activate")
def activate(
    config_id: str,
    payload: ActivateRequest,
    _=Depends(require_owner),
    db: Session = Depends(get_db),
):
    row = db.get(LLMConfiguration, config_id)
    if not row or not row.tested_at or not row.tool_test_passed:
        raise HTTPException(409, "Run and pass both model tests first")
    if payload.mode == "primary":
        db.query(LLMConfiguration).update({"is_primary": False})
        row.is_primary = True
        row.backup_priority = 0
    elif payload.mode == "backup":
        db.query(LLMConfiguration).filter(LLMConfiguration.id != row.id).update(
            {"backup_priority": 0}
        )
        row.backup_priority = 1
        row.is_primary = False
    else:
        raise HTTPException(400, "Choose primary or backup")
    db.commit()
    return llm.public_config(row)


def saved_setting(db, key):
    row = db.get(AppSetting, key)
    return row.payload if row else {}


def write_setting(db, key, payload):
    row = db.get(AppSetting, key)
    if row is None:
        row = AppSetting(key=key)
        db.add(row)
    row.payload = payload
    db.commit()


class IntegrationSettings(BaseModel):
    github_client_id: str = ""
    github_client_secret: SecretStr | None = None
    google_client_id: str = ""
    google_client_secret: SecretStr | None = None
    google_picker_api_key: str = ""
    google_project_number: str = ""
    local_masker_url: str = ""
    local_masker_token: SecretStr | None = None
    local_fallback_enabled: bool = False


@router.get("/integrations")
def integrations(_=Depends(require_owner), db: Session = Depends(get_db)):
    data = saved_setting(db, "integrations")
    return {
        "github_client_id": data.get("github_client_id") or settings.github_client_id,
        "github_secret_configured": bool(
            data.get("encrypted_github_secret") or settings.github_client_secret
        ),
        "github_redirect_uri": settings.frontend_url.rstrip("/")
        + "/api/github/callback",
        "google_client_id": data.get("google_client_id", settings.google_client_id),
        "google_picker_api_key": data.get(
            "google_picker_api_key", settings.google_picker_api_key
        ),
        "google_project_number": data.get(
            "google_project_number", settings.google_project_number
        ),
        "google_secret_configured": bool(
            data.get("encrypted_google_secret") or settings.google_client_secret
        ),
        "google_redirect_uri": settings.frontend_url.rstrip("/")
        + "/api/drive/callback",
        "local_masker_url": data.get("local_masker_url", ""),
        "local_fallback_enabled": data.get("local_fallback_enabled", False),
        "local_secret_configured": bool(data.get("encrypted_local_token")),
    }


@router.put("/integrations")
def update_integrations(
    payload: IntegrationSettings,
    _=Depends(require_owner),
    db: Session = Depends(get_db),
):
    from urllib.parse import urlparse

    data = saved_setting(db, "integrations")
    if payload.local_masker_url:
        parsed = urlparse(payload.local_masker_url)
        local = parsed.hostname in {
            "localhost",
            "127.0.0.1",
            "host.docker.internal",
            "mask-bridge",
        }
        if (
            not parsed.hostname
            or parsed.username
            or parsed.password
            or (
                parsed.scheme != "https"
                and not (settings.app_env != "production" and local)
            )
        ):
            raise HTTPException(
                400,
                "The laptop endpoint needs HTTPS and a separate authentication token",
            )
        import re
        if settings.app_env == "production" and (
            not re.fullmatch(r"[a-z0-9-]+\.(?:trycloudflare\.com|ngrok-free\.app|ngrok-free\.dev)", parsed.hostname)
            or parsed.port not in {None, 443} or parsed.query or parsed.fragment or parsed.path not in {"", "/"}
        ):
            raise HTTPException(
                400, "Use an authenticated HTTPS ngrok-free.app, ngrok-free.dev or trycloudflare.com model tunnel"
            )
    updated = {
        **data,
        **payload.model_dump(
            exclude={
                "google_client_secret",
                "local_masker_token",
                "github_client_secret",
            }
        ),
    }
    if payload.google_client_secret and payload.google_client_secret.get_secret_value():
        updated["encrypted_google_secret"] = encrypt(
            payload.google_client_secret.get_secret_value()
        )
    if payload.github_client_secret and payload.github_client_secret.get_secret_value():
        updated["encrypted_github_secret"] = encrypt(
            payload.github_client_secret.get_secret_value()
        )
    if payload.local_masker_token and payload.local_masker_token.get_secret_value():
        updated["encrypted_local_token"] = encrypt(
            payload.local_masker_token.get_secret_value()
        )
    write_setting(db, "integrations", updated)
    return {"saved": True}
