import hashlib
import json
from datetime import datetime, timezone

import httpx
from fastapi import HTTPException
from sqlalchemy.orm import Session

from app.core.config import settings
from app.core.crypto import decrypt
from app.workspace_models import AppSetting, LLMConfiguration


def selected_config_id(db, user_id, requested=None):
    preference = db.get(AppSetting, f"llm:user:{user_id}")
    choice = requested or (preference.payload.get("config_id") if preference else None)
    if choice:
        row = db.get(LLMConfiguration, choice)
        if row and row.tested_at and row.tool_test_passed:
            return row.id
        if requested:
            raise HTTPException(409, "Choose and test a model in Integrations first")
    return None


PROVIDERS = {
    "fireworks": {
        "chat": "https://api.fireworks.ai/inference/v1/chat/completions",
        "models": "https://api.fireworks.ai/v1/accounts/fireworks/models",
    },
    "openai": {
        "chat": "https://api.openai.com/v1/chat/completions",
        "models": "https://api.openai.com/v1/models",
    },
}


def key_fingerprint(key):
    return hashlib.sha256(key.encode()).hexdigest()[:16]


def configured_key(provider):
    return (
        settings.fireworks_api_key
        if provider == "fireworks"
        else settings.openai_api_key
    )


def public_config(row):
    return {
        "id": row.id,
        "name": row.name,
        "provider": row.provider,
        "model": row.model,
        "tested_at": row.tested_at.isoformat() if row.tested_at else None,
        "tool_test_passed": row.tool_test_passed,
        "is_primary": row.is_primary,
        "backup_priority": row.backup_priority,
        "last_error": row.last_error,
        "key_configured": bool(row.encrypted_key),
    }


def provider_error(status):
    messages = {
        401: "Provider rejected the API key",
        403: "Provider access denied",
        402: "Provider credit or billing is unavailable",
        404: "Selected model is unavailable; refresh the catalogue and test another model",
        429: "Provider quota or rate limit reached",
    }
    return messages.get(status, f"Provider request failed (HTTP {status})")


async def catalogue(provider, key):
    if provider not in PROVIDERS or not key:
        raise HTTPException(400, "Choose Fireworks/OpenAI and provide its API key")
    results = []
    params = (
        {"filter": "supports_serverless=true", "pageSize": 100}
        if provider == "fireworks"
        else {}
    )
    try:
        async with httpx.AsyncClient(timeout=30) as client:
            for _ in range(15):
                response = await client.get(
                    PROVIDERS[provider]["models"],
                    headers={"Authorization": f"Bearer {key}"},
                    params=params,
                )
                if response.status_code != 200:
                    raise HTTPException(502, provider_error(response.status_code))
                body = response.json()
                for model in body.get("models", body.get("data", [])):
                    if (
                        provider == "fireworks"
                        and model.get("supportsTools", model.get("supports_tools"))
                        is False
                    ):
                        continue
                    name = model.get("name", model.get("id", ""))
                    if name:
                        results.append(
                            {
                                "id": name,
                                "label": model.get(
                                    "displayName", model.get("display_name", name)
                                ),
                                "tool_support": model.get(
                                    "supportsTools", model.get("supports_tools")
                                ),
                            }
                        )
                token = body.get("nextPageToken", body.get("next_page_token"))
                if not token:
                    break
                params["pageToken"] = token
    except httpx.HTTPError:
        raise HTTPException(502, "Provider catalogue could not be reached") from None
    return sorted({m["id"]: m for m in results}.values(), key=lambda item: item["id"])


async def send(
    provider, key, model, messages, tools=None, tool_choice=None, max_tokens=1800
):
    payload = {"model": model, "messages": messages}
    payload["max_completion_tokens" if provider == "openai" else "max_tokens"] = (
        max_tokens
    )
    if tools:
        payload["tools"] = tools
        payload["tool_choice"] = tool_choice or "auto"
    try:
        async with httpx.AsyncClient(timeout=100) as client:
            response = await client.post(
                PROVIDERS[provider]["chat"],
                headers={"Authorization": f"Bearer {key}"},
                json=payload,
            )
        if response.status_code != 200:
            raise HTTPException(502, provider_error(response.status_code))
        body = response.json()
        choice = body.get("choices", [{}])[0]
        if choice.get("finish_reason") == "length":
            raise HTTPException(
                502,
                "Model response was truncated; use a shorter request or another tested model",
            )
        message = choice.get("message", {})
        if not message.get("content") and not message.get("tool_calls"):
            raise HTTPException(502, "Model returned no usable answer")
        return {
            k: v for k, v in message.items() if k in {"role", "content", "tool_calls"}
        }
    except httpx.HTTPError:
        raise HTTPException(
            502, "Provider request timed out or could not connect"
        ) from None


async def test_configuration(row):
    key = decrypt(row.encrypted_key)
    await send(
        row.provider,
        key,
        row.model,
        [{"role": "user", "content": "Reply with OK."}],
        max_tokens=256,
    )
    tool = {
        "type": "function",
        "function": {
            "name": "connection_probe",
            "description": "Confirm a tool connection",
            "parameters": {
                "type": "object",
                "properties": {"ok": {"type": "boolean"}},
                "required": ["ok"],
                "additionalProperties": False,
            },
        },
    }
    result = await send(
        row.provider,
        key,
        row.model,
        [{"role": "user", "content": "Call connection_probe with ok=true."}],
        [tool],
        {"type": "function", "function": {"name": "connection_probe"}},
        max_tokens=512,
    )
    calls = result.get("tool_calls", [])
    try:
        valid = (
            len(calls) == 1
            and calls[0]["function"]["name"] == "connection_probe"
            and json.loads(calls[0]["function"]["arguments"]) == {"ok": True}
        )
    except (KeyError, ValueError, TypeError):
        valid = False
    if not valid:
        raise HTTPException(422, "The model did not pass the function-calling test")
    row.tested_at = datetime.now(timezone.utc)
    row.tool_test_passed = True
    row.last_error = None


async def chat(
    db: Session, messages, tools=None, config_id=None, role="user", max_tokens=1800
):
    primary = (
        db.query(LLMConfiguration).filter(LLMConfiguration.is_primary.is_(True)).first()
    )
    chosen = db.get(LLMConfiguration, config_id) if config_id else primary
    if not chosen or not chosen.tested_at or not chosen.tool_test_passed:
        raise HTTPException(
            503, "The workspace owner must select and test an LLM in Settings"
        )
    tested = (
        db.query(LLMConfiguration)
        .filter(
            LLMConfiguration.id != chosen.id,
            LLMConfiguration.provider == chosen.provider,
            LLMConfiguration.key_fingerprint == chosen.key_fingerprint,
            LLMConfiguration.tool_test_passed.is_(True),
            LLMConfiguration.tested_at.is_not(None),
        )
        .order_by(LLMConfiguration.tested_at.desc(), LLMConfiguration.id)
        .all()
    )
    backups = (
        db.query(LLMConfiguration)
        .filter(
            LLMConfiguration.id != chosen.id,
            LLMConfiguration.backup_priority > 0,
            LLMConfiguration.tool_test_passed.is_(True),
            LLMConfiguration.tested_at.is_not(None),
        )
        .order_by(LLMConfiguration.backup_priority)
        .all()
    )
    # Only previously tested configurations can receive user context. Never
    # silently choose an untested catalogue entry or a new provider key.
    candidates, seen = [chosen], {chosen.id}
    for row in tested + backups:
        if row.id not in seen:
            candidates.append(row)
            seen.add(row.id)
    candidates = candidates[:3]
    last_error = None
    for row in candidates:
        try:
            result = await send(
                row.provider,
                decrypt(row.encrypted_key),
                row.model,
                messages,
                tools,
                max_tokens=max_tokens,
            )
            if row.last_error:
                row.last_error = None
                db.commit()
            return result, row
        except HTTPException as error:
            row.last_error = str(error.detail)
            db.commit()
            last_error = error
    raise last_error


def remember_used_config(db, user_id, requested_id, selected):
    selected_id = getattr(selected, "id", None)
    if not selected_id or not db.get(LLMConfiguration, selected_id):
        return False
    original = (
        db.get(LLMConfiguration, requested_id)
        if requested_id
        else (db.query(LLMConfiguration).filter_by(is_primary=True).first())
    )
    if not original or original.id == selected_id:
        return False
    key = f"llm:user:{user_id}"
    preference = db.get(AppSetting, key)
    if preference:
        preference.payload = {"config_id": selected_id}
    else:
        db.add(AppSetting(key=key, payload={"config_id": selected_id}))
    return True
