import asyncio
import json
from datetime import datetime, timedelta, timezone
from types import SimpleNamespace

from app.core.crypto import decrypt, encrypt
from app.db import SessionLocal
from app.services import llm, masking
from app.workspace_models import AgentTrace, MaskingPreview, LLMConfiguration


def preview(client, monkeypatch):
    async def mask(*args, **kwargs):
        return "Contact [PERSON_NAME_1] at [EMAIL_1].", "modal"

    monkeypatch.setattr(masking, "mask_text", mask)
    result = client.post(
        "/api/privacy/preview", json={"text": "Contact Maya Patel at maya@example.com."}
    )
    assert result.status_code == 200 and result.json()["valid"]
    return result.json()


def test_model_preview_map_is_private_and_tool_values_never_reach_llm(
    client, owner, monkeypatch
):
    result = preview(client, monkeypatch)
    with SessionLocal() as db:
        row = db.get(MaskingPreview, result["preview_id"])
        assert "maya@example.com" not in row.encrypted_payload
        assert (
            json.loads(decrypt(row.encrypted_payload))["mapping"]["[EMAIL_1]"]
            == "maya@example.com"
        )
    captured = []

    async def chat(db, messages, tools=None, config_id=None, role="user"):
        captured.append(json.dumps(messages))
        selected = SimpleNamespace(id="tested", model="test-model")
        if tools:
            return {
                "role": "assistant",
                "tool_calls": [
                    {
                        "id": "call-1",
                        "type": "function",
                        "function": {
                            "name": "validate_contact",
                            "arguments": json.dumps(
                                {
                                    "email_alias": "[EMAIL_1]",
                                    "name_alias": "[PERSON_NAME_1]",
                                }
                            ),
                        },
                    }
                ],
            }, selected
        return {
            "content": "[PERSON_NAME_1] can use [EMAIL_1]; its email format is valid."
        }, selected

    monkeypatch.setattr(llm, "chat", chat)
    body = {"preview_id": result["preview_id"], "reviewed": True}
    assert (
        client.post(
            "/api/privacy/workflow", json={**body, "reviewed": False}
        ).status_code
        == 400
    )
    response = client.post("/api/privacy/workflow", json=body)
    assert response.status_code == 200, response.text
    assert "Maya Patel" in response.json()["answer"]
    assert (
        response.json()["tool_calls"][0]["resolved_arguments"]["email"]
        == "maya@example.com"
    )
    assert all(
        "Maya Patel" not in text and "maya@example.com" not in text for text in captured
    )
    with SessionLocal() as db:
        trace = db.query(AgentTrace).one()
        assert "maya@example.com" not in json.dumps(
            [trace.question, trace.answer, trace.tools]
        )


def test_preview_expiration_and_other_user_access(client, owner, monkeypatch):
    result = preview(client, monkeypatch)
    with SessionLocal() as db:
        row = db.get(MaskingPreview, result["preview_id"])
        row.expires_at = datetime.now(timezone.utc) - timedelta(seconds=1)
        db.commit()
    body = {"preview_id": result["preview_id"], "reviewed": True}
    assert client.post("/api/privacy/workflow", json=body).status_code == 410
    client.post(
        "/api/auth/signup",
        json={"email": "other@example.com", "password": "testing-password"},
    )
    assert client.post("/api/privacy/workflow", json=body).status_code == 404


def test_rewritten_masking_proposal_stays_blocked_until_review(
    client, owner, monkeypatch
):
    async def rewritten(*args, **kwargs):
        return "Changed ordinary text [EMAIL_1].", "modal"

    monkeypatch.setattr(masking, "mask_text", rewritten)
    result = client.post(
        "/api/privacy/preview", json={"text": "Contact maya@example.com."}
    )
    assert result.status_code == 200 and not result.json()["valid"]
    with SessionLocal() as db:
        row = db.query(MaskingPreview).one()
        data = json.loads(decrypt(row.encrypted_payload))
        assert data["valid"] is False and data["mapping"] == {}
    assert (
        client.post(
            "/api/privacy/workflow",
            json={"preview_id": result.json()["preview_id"], "reviewed": True},
        ).status_code
        == 409
    )
    corrected = client.post(
        "/api/privacy/review",
        json={
            "preview_id": result.json()["preview_id"],
            "masked_text": "Contact [EMAIL_1].",
        },
    )
    assert (
        corrected.status_code == 200
        and corrected.json()["valid"]
        and corrected.json()["user_corrected"]
    )


def test_normal_user_selects_tested_model_without_provider_admin_access(
    client, owner, monkeypatch
):
    with SessionLocal() as db:
        first = LLMConfiguration(
            name="Primary",
            provider="fireworks",
            model="primary",
            encrypted_key=encrypt("fake"),
            key_fingerprint="x",
            tested_at=datetime.now(timezone.utc),
            tool_test_passed=True,
            is_primary=True,
        )
        second = LLMConfiguration(
            name="Choice",
            provider="fireworks",
            model="choice",
            encrypted_key=encrypt("fake"),
            key_fingerprint="x",
            tested_at=datetime.now(timezone.utc),
            tool_test_passed=True,
        )
        untested = LLMConfiguration(
            name="Untested",
            provider="fireworks",
            model="untested",
            encrypted_key=encrypt("fake"),
            key_fingerprint="x",
        )
        db.add_all([first, second, untested])
        db.commit()
        choice_id = second.id
    user = client.post(
        "/api/auth/signup",
        json={"email": "normal@example.com", "password": "testing-password"},
    ).json()
    listed = client.get("/api/settings/llm").json()
    assert listed["user_id"] == user["id"] and not listed["can_manage"]
    assert {r["model"] for r in listed["configurations"]} == {"primary", "choice"}

    async def send(provider, key, model, *args, **kwargs):
        return {"content": model}

    monkeypatch.setattr(llm, "send", send)
    with SessionLocal() as db:
        answer, selected = asyncio.run(
            llm.chat(
                db,
                [{"role": "user", "content": "hello"}],
                config_id=choice_id,
                role="user",
            )
        )
        assert answer["content"] == "choice" and not selected.is_primary
    assert (
        client.post(
            "/api/settings/llm/catalogue", json={"provider": "fireworks"}
        ).status_code
        == 403
    )
