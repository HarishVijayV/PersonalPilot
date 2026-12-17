import json
from datetime import datetime, timedelta, timezone
from types import SimpleNamespace

from fastapi import HTTPException

from app.core.crypto import encrypt
from app.db import SessionLocal
from app.services import llm
from app.workspace_models import AppSetting, AssistantConversation, LLMConfiguration


def saved_chat(db, user_id, *, protected=False, agent="assistant", legacy=False):
    data = {
        "values": {},
        "exchanges": [{"question": "hello", "answer": "hello"}],
        "scope": None,
    }
    if not legacy:
        data.update(mask_pii=protected, agent=agent)
    row = AssistantConversation(
        user_id=user_id,
        encrypted_payload=encrypt(json.dumps(data)),
        expires_at=datetime.now(timezone.utc) + timedelta(minutes=20),
    )
    db.add(row)
    db.flush()
    return row.id


def test_history_separates_privacy_resume_and_legacy_records(client, owner):
    with SessionLocal() as db:
        standard = saved_chat(db, owner["id"])
        protected = saved_chat(db, owner["id"], protected=True)
        resume = saved_chat(db, owner["id"], agent="resume_tailor")
        legacy = saved_chat(db, owner["id"], legacy=True)
        db.commit()
    assert {r["id"] for r in client.get("/api/conversations").json()} == {standard}
    assert {r["id"] for r in client.get("/api/conversations?mask_pii=true").json()} == {
        protected,
        legacy,
    }
    assert {
        r["id"] for r in client.get("/api/conversations?agent=resume_tailor").json()
    } == {resume}


def test_delete_chat_is_account_scoped_and_accepts_expired_records(client, owner):
    with SessionLocal() as db:
        own_id = saved_chat(db, owner["id"])
        expired = saved_chat(db, owner["id"])
        db.get(AssistantConversation, expired).expires_at = datetime.now(
            timezone.utc
        ) - timedelta(minutes=1)
        db.commit()
    assert client.delete(f"/api/conversations/{expired}").status_code == 200
    assert client.get(f"/api/conversations/{own_id}").status_code == 200
    client.post(
        "/api/auth/signup",
        json={"email": "chat-other@example.com", "password": "testing-password"},
    )
    assert client.delete(f"/api/conversations/{own_id}").status_code == 404
    with SessionLocal() as db:
        assert db.get(AssistantConversation, own_id) is not None
        assert db.get(AssistantConversation, expired) is None


def test_resume_instructions_and_history_do_not_cross_workspaces(
    client, owner, monkeypatch
):
    captured = []

    async def chat(db, messages, schemas, *args):
        captured.append(
            (messages[0]["content"], [item["function"]["name"] for item in schemas])
        )
        return {
            "role": "assistant",
            "content": "Which resume change would you like?",
        }, SimpleNamespace(model="test")

    monkeypatch.setattr(llm, "chat", chat)
    response = client.post(
        "/api/agents/ask",
        json={"message": "Hi", "agent": "resume_tailor", "mask_pii": False},
    )
    assert response.status_code == 200, response.text
    assert "only on the user's resume" in captured[0][0]
    assert set(captured[0][1]) == {
        "get_resume",
        "edit_resume",
        "get_job",
        "search_jobs",
        "search_documents",
    }
    chat_id = response.json()["conversation_id"]
    assert client.get("/api/conversations").json() == []
    assert (
        client.post(
            "/api/agents/ask",
            json={"message": "Continue", "mask_pii": False, "conversation_id": chat_id},
        ).status_code
        == 409
    )
    with SessionLocal() as db:
        expires = db.get(AssistantConversation, chat_id).expires_at.replace(
            tzinfo=timezone.utc
        )
        assert expires > datetime.now(timezone.utc) + timedelta(days=29)


def test_protected_prompt_preserves_aliases_and_hides_unreviewed_tools(
    client, owner, monkeypatch
):
    async def chat(db, messages, schemas, *args):
        instructions = messages[0]["content"]
        assert "Preserve every alias exactly" in instructions
        names = {item["function"]["name"] for item in schemas}
        assert "validate_contact" in names
        assert (
            not {
                "get_resume",
        "edit_resume",
                "read_memory",
                "github_read_file",
                "google_read_document",
            }
            & names
        )
        return {"role": "assistant", "content": "Use [EMAIL_1]."}, SimpleNamespace(
            model="test"
        )

    monkeypatch.setattr(llm, "chat", chat)
    result = client.post(
        "/api/agents/ask", json={"message": "Use maya@example.com", "mask_pii": True}
    )
    assert (
        result.status_code == 200 and result.json()["answer"] == "Use maya@example.com."
    )


def test_unavailable_model_uses_tested_candidate_and_remembers_choice(
    client, owner, monkeypatch
):
    with SessionLocal() as db:
        rows = []
        for model, tested, fingerprint in [
            ("removed", True, "shared"),
            ("working", True, "shared"),
            ("untested", False, "shared"),
            ("other-key", True, "different"),
        ]:
            row = LLMConfiguration(
                name=model,
                provider="fireworks",
                model=model,
                encrypted_key=encrypt("test-key"),
                key_fingerprint=fingerprint,
                is_primary=model == "removed",
                tested_at=datetime.now(timezone.utc) if tested else None,
                tool_test_passed=tested,
            )
            db.add(row)
            rows.append(row)
        db.commit()
        original_id, working_id = rows[0].id, rows[1].id
    calls = []

    async def send(provider, key, model, *args, **kwargs):
        calls.append(model)
        if model == "removed":
            raise HTTPException(502, "Selected model is unavailable")
        assert model == "working"
        return {"role": "assistant", "content": "Ready"}

    monkeypatch.setattr(llm, "send", send)
    result = client.post("/api/agents/ask", json={"message": "Hi", "mask_pii": False})
    assert result.status_code == 200, result.text
    assert result.json()["model"] == "working" and result.json()["model_fallback"]
    assert calls == ["removed", "working"]
    with SessionLocal() as db:
        assert (
            db.get(AppSetting, f"llm:user:{owner['id']}").payload["config_id"]
            == working_id
        )
        assert db.get(LLMConfiguration, original_id).is_primary
    calls.clear()
    result = client.post(
        "/api/agents/ask", json={"message": "Hi again", "mask_pii": False}
    )
    assert result.status_code == 200 and calls == ["working"]
