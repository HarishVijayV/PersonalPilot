import json
from datetime import datetime, timedelta, timezone
from types import SimpleNamespace

from app.core.crypto import encrypt
from app.db import SessionLocal
from app.services import llm
from app.services.privacy_replays import MAX_REPLAY_BYTES, save_replay
from app.workspace_models import AssistantConversation, MaskingPreview, PrivacyReplay

INPUT = "Check Maya Patel at maya@example.com."
MASKED = "Check [PERSON_NAME_1] at [EMAIL_1]."


def reviewed_preview():
    with SessionLocal() as db:
        from app.models import User

        user_id = db.query(User).filter_by(email="owner@example.com").one().id
        row = MaskingPreview(
            user_id=user_id,
            expires_at=datetime.now(timezone.utc) + timedelta(minutes=20),
            encrypted_payload=encrypt(json.dumps({
                "input": INPUT, "candidate": MASKED, "masked_text": MASKED,
                "mapping": {"[PERSON_NAME_1]": "Maya Patel", "[EMAIL_1]": "maya@example.com"},
                "provider": "test", "valid": True, "elapsed_seconds": 1.2,
            })),
        )
        db.add(row)
        db.commit()
        return row.id


def run_demo(client, monkeypatch, preview_id, *, save=True):
    calls = []

    async def chat(db, messages, schemas, *args):
        # Only aliases go into reasoning, even while saving a full replay.
        assert "maya@example.com" not in json.dumps(messages)
        calls.append(messages)
        if len(calls) == 1:
            return {"role": "assistant", "tool_calls": [{
                "id": "contact-check", "type": "function", "function": {
                    "name": "validate_contact",
                    "arguments": json.dumps({"email": "[EMAIL_1]", "name": "[PERSON_NAME_1]"}),
                },
            }]}, SimpleNamespace(model="test")
        return {"role": "assistant", "content": "[PERSON_NAME_1]: [EMAIL_1] has valid syntax."}, SimpleNamespace(model="test")

    monkeypatch.setattr(llm, "chat", chat)
    response = client.post("/api/agents/ask", json={
        "message": INPUT, "mask_pii": True, "reviewed": True,
        "privacy_preview_id": preview_id, "save_privacy_replay": save,
    })
    assert response.status_code == 200, response.text
    return response.json(), calls


def test_full_replay_survives_live_expiry_without_restoring_authority(client, owner, monkeypatch):
    preview_id = reviewed_preview()
    result, calls = run_demo(client, monkeypatch, preview_id)
    replay_id = result["privacy_replay_id"]
    assert replay_id and len(calls) == 2
    with SessionLocal() as db:
        row = db.get(PrivacyReplay, replay_id)
        assert "maya@example.com" not in row.encrypted_payload and INPUT not in row.encrypted_payload
        expiry = row.expires_at.replace(tzinfo=timezone.utc)
        assert datetime.now(timezone.utc) + timedelta(days=29) < expiry < datetime.now(timezone.utc) + timedelta(days=31)
        db.get(MaskingPreview, preview_id).expires_at = datetime.now(timezone.utc) - timedelta(minutes=1)
        db.get(AssistantConversation, replay_id).expires_at = datetime.now(timezone.utc) - timedelta(minutes=1)
        db.commit()
    assert client.get("/api/conversations").json() == []
    assert {row["id"] for row in client.get("/api/privacy/replays").json()} == {replay_id}
    saved = client.get(f"/api/privacy/replays/{replay_id}").json()
    assert not saved["read_only"] and saved["continuable"] and saved["trace"]["input"] == INPUT
    assert saved["trace"]["candidate"] == MASKED and saved["trace"]["masking_seconds"] == 1.2
    assert saved["trace"]["mapping"]["[EMAIL_1]"] == "maya@example.com"
    assert saved["trace"]["tool_calls"][0]["resolved_arguments"]["email"] == "maya@example.com"
    assert saved["trace"]["tool_calls"][0]["arguments"]["email"] == "[EMAIL_1]"
    assert "maya@example.com" in saved["trace"]["answer"]
    assert "maya@example.com" not in saved["trace"]["masked_answer"]
    assert len(calls) == 2, "opening/listing a replay must never invoke the model"
    assert client.post("/api/agents/ask", json={
        "message": INPUT, "mask_pii": True, "reviewed": True,
        "privacy_preview_id": preview_id,
    }).status_code == 410
    assert client.post("/api/agents/ask", json={
        "message": INPUT, "mask_pii": True, "conversation_id": replay_id,
    }).status_code == 410
    assert len(calls) == 2


def test_replay_access_delete_expiry_and_opt_out(client, owner, monkeypatch):
    result, _ = run_demo(client, monkeypatch, reviewed_preview(), save=False)
    assert result["privacy_replay_id"] is None
    with SessionLocal() as db:
        assert db.query(PrivacyReplay).count() == 0
    result, _ = run_demo(client, monkeypatch, reviewed_preview())
    replay_id = result["privacy_replay_id"]
    owner_cookies = dict(client.cookies)
    client.cookies.clear()
    assert client.get(f"/api/privacy/replays/{replay_id}").status_code == 401
    client.post("/api/auth/signup", json={"email": "replay-other@example.com", "password": "testing-password"})
    assert client.get("/api/privacy/replays").json() == []
    assert client.get(f"/api/privacy/replays/{replay_id}").status_code == 404
    assert client.delete(f"/api/privacy/replays/{replay_id}").status_code == 404
    client.cookies.clear()
    client.cookies.update(owner_cookies)
    with SessionLocal() as db:
        db.get(PrivacyReplay, replay_id).expires_at = datetime.now(timezone.utc) - timedelta(seconds=1)
        db.commit()
    assert client.get(f"/api/privacy/replays/{replay_id}").status_code == 410
    assert client.delete(f"/api/privacy/replays/{replay_id}").status_code == 200
    with SessionLocal() as db:
        assert db.get(PrivacyReplay, replay_id) is None


def test_replay_requires_review_and_has_a_size_bound(client, owner):
    assert client.post("/api/agents/ask", json={
        "message": "hello", "mask_pii": False, "save_privacy_replay": True,
    }).status_code == 400
    with SessionLocal() as db:
        assert not save_replay(db, owner["id"], "large", {"input": "x" * MAX_REPLAY_BYTES})
        assert db.get(PrivacyReplay, "large") is None


def test_bookmark_live_flow_without_opting_into_recent_archive(client, owner, monkeypatch):
    preview_id = reviewed_preview()
    result, calls = run_demo(client, monkeypatch, preview_id, save=False)
    source_id = result["conversation_id"]
    assert result["privacy_replay_id"] is None
    with SessionLocal() as db:
        assert db.query(PrivacyReplay).count() == 0
        assert INPUT not in db.get(AssistantConversation, source_id).encrypted_payload
    kept = client.post("/api/demos", json={"workspace": "privacy", "source_id": source_id})
    assert kept.status_code == 201, kept.text
    demo_id = kept.json()["id"]
    with SessionLocal() as db:
        db.get(AssistantConversation, source_id).expires_at = datetime.now(timezone.utc) - timedelta(days=800)
        db.get(MaskingPreview, preview_id).expires_at = datetime.now(timezone.utc) - timedelta(days=800)
        db.commit()
        assert db.query(PrivacyReplay).count() == 0, "bookmarking must not opt into the recent archive"
    saved = client.get(f"/api/demos/{demo_id}").json()
    assert saved["retention"] == "until_deleted"
    assert saved["content"]["trace"]["input"] == INPUT
    assert saved["content"]["trace"]["mapping"]["[EMAIL_1]"] == "maya@example.com"
    assert client.post("/api/demos", json={"workspace": "privacy", "source_id": source_id}).status_code == 410
    assert len(calls) == 2, "bookmarking and reading never call the model"
