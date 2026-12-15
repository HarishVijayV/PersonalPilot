from datetime import datetime, timezone

from fastapi import HTTPException

from app.core.crypto import encrypt
from app.db import SessionLocal
from app.services import llm
from app.workspace_models import LLMConfiguration


def normal_user(client):
    result = client.post(
        "/api/auth/signup",
        json={"email": "model-user@example.com", "password": "testing-password"},
    )
    assert result.status_code == 201, result.text
    return result.json()


def primary_model():
    with SessionLocal() as db:
        row = LLMConfiguration(
            name="Workspace primary",
            provider="fireworks",
            model="available",
            encrypted_key=encrypt("shared-test-key"),
            key_fingerprint=llm.key_fingerprint("shared-test-key"),
            tested_at=datetime.now(timezone.utc),
            tool_test_passed=True,
            is_primary=True,
            backup_priority=0,
        )
        db.add(row)
        db.commit()
        return row.id


def test_catalogue_requires_login_and_configured_provider(client):
    assert client.get("/api/settings/llm/catalogue").status_code == 401
    normal_user(client)
    assert client.get("/api/settings/llm/catalogue").status_code == 409
    assert client.get("/api/settings/llm/catalogue?provider=unknown").status_code == 400


def test_normal_user_browses_tests_and_chooses_without_key_or_default_access(
    client, owner, monkeypatch
):
    primary_id = primary_model()
    normal_user(client)
    sent = []

    async def catalogue(provider, key):
        assert provider == "fireworks" and key == "shared-test-key"
        return [
            {"id": "available", "label": "Available model"},
            {"id": "new-model", "label": "New model"},
        ]

    async def send(provider, key, model, messages, tools=None, *args, **kwargs):
        sent.append((provider, key, model, messages))
        if tools:
            return {
                "tool_calls": [
                    {
                        "function": {
                            "name": "connection_probe",
                            "arguments": '{"ok":true}',
                        }
                    }
                ]
            }
        return {"content": "OK"}

    monkeypatch.setattr(llm, "catalogue", catalogue)
    monkeypatch.setattr(llm, "send", send)
    listing = client.get("/api/settings/llm/catalogue")
    assert listing.status_code == 200, listing.text
    assert len(listing.json()["models"]) == 2
    payload = {"provider": "fireworks", "model": "new-model"}
    result = client.post("/api/settings/llm/test-selection", json=payload)
    assert result.status_code == 200, result.text
    selected = result.json()
    assert selected["tool_test_passed"] and selected["tested_at"]
    assert not selected["is_primary"] and selected["backup_priority"] == 0
    assert len(sent) == 2
    assert "shared-test-key" not in listing.text + result.text
    assert "encrypted_key" not in result.text and "key_fingerprint" not in result.text
    repeat = client.post("/api/settings/llm/test-selection", json=payload)
    assert repeat.json()["id"] == selected["id"]
    models = client.get("/api/settings/llm").json()["configurations"]
    assert {row["model"] for row in models} == {"available", "new-model"}
    with SessionLocal() as db:
        assert db.query(LLMConfiguration).count() == 2
        assert db.get(LLMConfiguration, primary_id).is_primary
    assert (
        client.post(
            "/api/settings/llm",
            json={
                "name": "Override",
                "provider": "fireworks",
                "model": "new-model",
                "api_key": "user-supplied-key",
            },
        ).status_code
        == 403
    )
    assert (
        client.post(
            f"/api/settings/llm/{selected['id']}/activate", json={"mode": "primary"}
        ).status_code
        == 403
    )
    assert (
        client.post(
            "/api/settings/llm/test-selection",
            json={
                **payload,
                "api_key": "user-supplied-key",
            },
        ).status_code
        == 422
    )


def test_stale_or_failing_user_test_does_not_poison_shared_primary(
    client, owner, monkeypatch
):
    primary_id = primary_model()
    normal_user(client)

    async def catalogue(*args):
        return [{"id": "available", "label": "Available model"}]

    async def failed_test(row):
        row.tested_at = None
        row.tool_test_passed = False
        raise HTTPException(502, "Provider access denied")

    monkeypatch.setattr(llm, "catalogue", catalogue)
    monkeypatch.setattr(llm, "test_configuration", failed_test)
    assert (
        client.post(
            "/api/settings/llm/test-selection",
            json={
                "provider": "fireworks",
                "model": "removed-model",
            },
        ).status_code
        == 409
    )
    assert (
        client.post(
            "/api/settings/llm/test-selection",
            json={
                "provider": "fireworks",
                "model": "available",
            },
        ).status_code
        == 502
    )
    with SessionLocal() as db:
        primary = db.get(LLMConfiguration, primary_id)
        assert primary.is_primary and primary.tested_at and primary.tool_test_passed
        assert db.query(LLMConfiguration).count() == 1


def test_user_model_tests_obey_persistent_daily_budget(client, owner, monkeypatch):
    primary_model()
    user = normal_user(client)
    from app.core.usage import reserve

    for _ in range(10):
        reserve(user["id"], "model tests", 10)

    async def forbidden_network(*args):
        raise AssertionError(
            "Provider should not be called after the budget is exhausted"
        )

    monkeypatch.setattr(llm, "catalogue", forbidden_network)
    result = client.post(
        "/api/settings/llm/test-selection",
        json={
            "provider": "fireworks",
            "model": "available",
        },
    )
    assert result.status_code == 429
