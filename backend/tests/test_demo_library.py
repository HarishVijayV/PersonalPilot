import json
from datetime import datetime, timedelta, timezone
from types import SimpleNamespace

from app.core.crypto import encrypt
from app.db import SessionLocal
from app.services import demo_library
from app.workspace_models import ActionProposal, AgentTrace, AssistantConversation, KeptDemo, PrivacyReplay


def source(user_id, *, workspace="assistant", stopped=False):
    with SessionLocal() as db:
        action = ActionProposal(user_id=user_id, service="gmail_send", operation="gmail_send", status="completed",
                                expires_at=datetime.now(timezone.utc) + timedelta(minutes=10),
                                encrypted_payload=encrypt(json.dumps({"recipients": ["demo@example.com"]})),
                                encrypted_result=encrypt(json.dumps({"message_id": "provider-receipt"})))
        db.add(action)
        db.flush()
        call = {"tool": "propose_gmail_send", "proposal_id": action.id, "arguments": {"recipients": ["demo@example.com"]}}
        trace = AgentTrace(user_id=user_id, agent="resume_tailor" if workspace == "resume" else "assistant", status="completed", tools=[call], sources=[{"citation": "D:fixture:0"}])
        db.add(trace)
        db.flush()
        row = AssistantConversation(user_id=user_id, expires_at=datetime.now(timezone.utc) + timedelta(days=30), encrypted_payload=encrypt(json.dumps({
            "mask_pii": workspace == "privacy", "agent": trace.agent, "exchanges": [{"question": "Email demo@example.com", "answer": "Prepared email.", "trace_id": trace.id, "stopped_early": stopped}],
        })))
        db.add(row)
        db.flush()
        if workspace == "privacy":
            db.add(PrivacyReplay(id=row.id, user_id=user_id, expires_at=row.expires_at, encrypted_payload=encrypt(json.dumps({
                "input": "Email demo@example.com", "masked_input": "Email [EMAIL_1]", "mapping": {"[EMAIL_1]": "demo@example.com"},
                "trace_id": trace.id, "tool_calls": [{"tool": "propose_gmail_send", "arguments": {"recipients": ["[EMAIL_1]"]}, "resolved_arguments": {"recipients": ["demo@example.com"]}, "masked_result": {"proposal_id": action.id}}],
                "answer": "Prepared email to demo@example.com", "masked_answer": "Prepared email to [EMAIL_1]", "stopped_early": stopped,
            }))))
        db.commit()
        return row.id, trace.id, action.id


def keep(client, source_id, workspace="assistant", title="Interview email"):
    return client.post("/api/demos", json={"workspace": workspace, "source_id": source_id, "title": title})


def test_snapshot_is_encrypted_independent_and_read_only(client, owner):
    source_id, trace_id, action_id = source(owner["id"])
    response = keep(client, source_id)
    assert response.status_code == 201, response.text
    summary = response.json()
    assert summary["retention"] == "until_deleted" and summary["read_only"]
    with SessionLocal() as db:
        row = db.get(KeptDemo, summary["id"])
        assert "demo@example.com" not in row.encrypted_payload and "Interview email" not in row.encrypted_payload
        assert "expires_at" not in KeptDemo.__table__.columns
        db.delete(db.get(AssistantConversation, source_id))
        db.delete(db.get(AgentTrace, trace_id))
        db.delete(db.get(ActionProposal, action_id))
        db.commit()
    saved = client.get(f"/api/demos/{summary['id']}").json()
    assert saved["content"]["exchanges"][0]["result"]["tool_calls"][0]["proposal_id"] == action_id
    assert saved["content"]["actions"][0]["result"]["message_id"] == "provider-receipt"
    assert client.post(f"/api/actions/{action_id}/approve").status_code == 404
    assert client.get("/api/demos?workspace=resume").json() == []
    assert client.get("/api/demos?workspace=assistant").json()[0]["id"] == summary["id"]


def test_private_snapshot_survives_expired_replay_without_execution_authority(client, owner):
    source_id, _, action_id = source(owner["id"], workspace="privacy")
    response = keep(client, source_id, "privacy")
    assert response.status_code == 201, response.text
    demo_id = response.json()["id"]
    with SessionLocal() as db:
        for model in (AssistantConversation, PrivacyReplay):
            db.get(model, source_id).expires_at = datetime.now(timezone.utc) - timedelta(days=800)
        db.get(ActionProposal, action_id).expires_at = datetime.now(timezone.utc) - timedelta(days=800)
        db.commit()
    assert client.get(f"/api/privacy/replays/{source_id}").status_code == 410
    saved = client.get(f"/api/demos/{demo_id}").json()["content"]
    assert saved["trace"]["mapping"]["[EMAIL_1]"] == "demo@example.com"
    assert saved["actions"][0]["id"] == action_id
    assert client.post("/api/agents/ask", json={"message": "Send another", "mask_pii": True, "conversation_id": source_id}).status_code == 410
    assert keep(client, source_id, "privacy").status_code == 410


def test_access_is_account_owned_and_delete_is_explicit(client, owner):
    source_id, _, _ = source(owner["id"])
    demo_id = keep(client, source_id).json()["id"]
    cookies = dict(client.cookies)
    client.cookies.clear()
    assert client.get(f"/api/demos/{demo_id}").status_code == 401
    client.post("/api/auth/signup", json={"email": "other-demo@example.com", "password": "testing-password"})
    assert client.get("/api/demos?workspace=assistant").json() == []
    assert client.get(f"/api/demos/{demo_id}").status_code == 404
    assert client.delete(f"/api/demos/{demo_id}").status_code == 404
    assert keep(client, source_id).status_code == 404
    client.cookies.clear()
    client.cookies.update(cookies)
    assert client.delete(f"/api/demos/{demo_id}").status_code == 200
    assert client.get(f"/api/demos/{demo_id}").status_code == 404


def test_upsert_bounds_and_workspace_validation(client, owner, monkeypatch):
    source_id, _, _ = source(owner["id"])
    first = keep(client, source_id).json()
    second = keep(client, source_id, title="Updated title").json()
    assert first["id"] == second["id"] and second["title"] == "Updated title"
    assert keep(client, source_id, "resume").status_code == 409
    assert keep(client, source_id, "invalid").status_code == 422
    monkeypatch.setattr(demo_library, "MAX_DEMOS", 1)
    another, _, _ = source(owner["id"])
    assert keep(client, another).status_code == 409
    assert keep(client, source_id).status_code == 201
    monkeypatch.setattr(demo_library, "MAX_DEMO_BYTES", 30)
    assert keep(client, source_id).status_code == 413


def test_reject_unfinished_and_wrong_workspace(client, owner):
    unfinished, _, _ = source(owner["id"], stopped=True)
    assert keep(client, unfinished).status_code == 409
    protected, _, _ = source(owner["id"], workspace="privacy", stopped=True)
    assert keep(client, protected, "privacy").status_code == 409
    assert keep(client, protected).status_code == 409
    resume, _, _ = source(owner["id"], workspace="resume")
    assert keep(client, resume, "resume").status_code == 201
    assert keep(client, resume, "assistant").status_code == 409


def test_new_completed_chat_keeps_full_tool_result(client, owner, monkeypatch):
    from app.services import llm

    calls = 0

    async def chat(*args, **kwargs):
        nonlocal calls
        calls += 1
        if calls == 1:
            return {"role": "assistant", "tool_calls": [{"id": "check-email", "type": "function", "function": {"name": "validate_contact", "arguments": json.dumps({"email": "demo@example.com"})}}]}, SimpleNamespace(model="test")
        return {"role": "assistant", "content": "The address has valid email syntax."}, SimpleNamespace(model="test")

    monkeypatch.setattr(llm, "chat", chat)
    result = client.post("/api/agents/ask", json={"message": "Check demo@example.com", "mask_pii": False})
    assert result.status_code == 200, result.text
    kept = keep(client, result.json()["conversation_id"])
    assert kept.status_code == 201, kept.text
    content = client.get(f"/api/demos/{kept.json()['id']}").json()["content"]
    assert content["exchanges"][0]["result"]["tool_calls"][0]["result"]["format_valid"] is True
    assert calls == 2, "saving and viewing must not call the model"
