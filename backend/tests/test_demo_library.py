import json
from datetime import datetime, timedelta, timezone
from types import SimpleNamespace
import pytest

from app.core.crypto import decrypt, encrypt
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


def test_snapshot_is_encrypted_independent_and_continuable(client, owner):
    source_id, trace_id, action_id = source(owner["id"])
    response = keep(client, source_id)
    assert response.status_code == 201, response.text
    summary = response.json()
    assert summary["retention"] == "until_deleted" and not summary["read_only"] and summary["continuable"]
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
    assert client.post("/api/agents/ask", json={"message": "Send another", "mask_pii": True, "conversation_id": source_id}).status_code == 400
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


def test_live_private_save_skips_archive_reads_and_keeps_full_flow(client, owner):
    from sqlalchemy import event
    from app.db import engine

    source_id, _, _ = source(owner["id"], workspace="privacy")
    with SessionLocal() as db:
        live = db.get(AssistantConversation, source_id)
        archive = db.get(PrivacyReplay, source_id)
        trace = json.loads(decrypt(archive.encrypted_payload))
        context = json.loads(decrypt(live.encrypted_payload))
        context.update({"private_trace": trace, "values": trace["mapping"]})
        live.encrypted_payload = encrypt(json.dumps(context))
        db.delete(archive)
        db.commit()
    selects = []
    def capture(_connection, _cursor, statement, *_args):
        if statement.lstrip().upper().startswith("SELECT"):
            selects.append(statement)
    event.listen(engine, "before_cursor_execute", capture)
    try:
        response = keep(client, source_id, "privacy")
    finally:
        event.remove(engine, "before_cursor_execute", capture)
    assert response.status_code == 201, response.text
    assert len(selects) <= 6
    assert not any("privacy_replays" in statement for statement in selects)
    stored = client.get(f"/api/demos/{response.json()['id']}").json()["content"]
    assert stored["trace"]["mapping"]["[EMAIL_1]"] == "demo@example.com"
    assert stored["actions"][0]["result"]["message_id"] == "provider-receipt"


@pytest.mark.parametrize("workspace", ["assistant", "resume", "privacy"])
def test_saved_chat_only_appears_in_saved_then_returns_to_recents(client, owner, workspace):
    source_id, _, _ = source(owner["id"], workspace=workspace)
    path = "/api/privacy/replays" if workspace == "privacy" else "/api/conversations?mask_pii=false&agent=" + ("resume_tailor" if workspace == "resume" else "assistant")
    assert source_id in {row["id"] for row in client.get(path).json()}
    kept = keep(client, source_id, workspace).json()
    assert source_id not in {row["id"] for row in client.get(path).json()}
    result = client.post(f"/api/demos/{kept['id']}/unsave")
    assert result.status_code == 200, result.text
    assert source_id in {row["id"] for row in client.get(path).json()}
    assert client.get(f"/api/demos?workspace={workspace}").json() == []
    expiry = datetime.fromisoformat(result.json()["expires_at"])
    assert datetime.now(timezone.utc) + timedelta(days=29) < expiry < datetime.now(timezone.utc) + timedelta(days=31)


def test_unsave_preserves_last_activity_instead_of_using_unsave_time(client, owner):
    older, _, _ = source(owner["id"])
    newer, _, _ = source(owner["id"])
    old_date = datetime.now(timezone.utc) - timedelta(days=10)
    new_date = old_date + timedelta(days=5)
    with SessionLocal() as db:
        db.get(AssistantConversation, older).updated_at = old_date
        db.get(AssistantConversation, newer).updated_at = new_date
        db.commit()
    old_kept = keep(client, older).json()
    new_kept = keep(client, newer).json()
    assert [row["id"] for row in client.get("/api/demos?workspace=assistant").json()] == [new_kept["id"], old_kept["id"]]
    assert client.post(f"/api/demos/{new_kept['id']}/unsave").status_code == 200
    assert client.post(f"/api/demos/{old_kept['id']}/unsave").status_code == 200
    assert [row["id"] for row in client.get("/api/conversations?mask_pii=false").json()] == [newer, older]
    with SessionLocal() as db:
        restored = db.get(AssistantConversation, older).updated_at.replace(tzinfo=timezone.utc)
        assert restored == old_date


@pytest.mark.parametrize("workspace", ["assistant", "resume", "privacy"])
def test_unsave_after_years_restores_messages_receipts_and_can_be_saved_again(client, owner, workspace):
    source_id, trace_id, action_id = source(owner["id"], workspace=workspace)
    first = keep(client, source_id, workspace).json()
    with SessionLocal() as db:
        replay = db.get(PrivacyReplay, source_id)
        if replay:
            db.delete(replay)
        db.delete(db.get(AssistantConversation, source_id))
        db.delete(db.get(AgentTrace, trace_id))
        db.delete(db.get(ActionProposal, action_id))
        db.get(KeptDemo, first["id"]).created_at = datetime.now(timezone.utc) - timedelta(days=800)
        db.commit()
    result = client.post(f"/api/demos/{first['id']}/unsave")
    assert result.status_code == 200, result.text
    if workspace == "privacy":
        assert client.get(f"/api/privacy/replays/{source_id}").status_code == 200
        with SessionLocal() as db:
            assert db.get(AssistantConversation, source_id) is None, "never restore private execution authority"
    else:
        assert client.get(f"/api/conversations/{source_id}").status_code == 200
    again = keep(client, source_id, workspace)
    assert again.status_code == 201, again.text
    restored = client.get(f"/api/demos/{again.json()['id']}").json()
    assert restored["content"]["actions"][0]["result"]["message_id"] == "provider-receipt"
    assert client.post(f"/api/actions/{action_id}/approve").status_code == 404


def test_unsave_is_owned_and_does_not_renew_private_authority(client, owner):
    source_id, _, _ = source(owner["id"], workspace="privacy")
    kept = keep(client, source_id, "privacy").json()
    with SessionLocal() as db:
        db.get(AssistantConversation, source_id).expires_at = datetime.now(timezone.utc) - timedelta(days=1)
        db.commit()
    cookies = dict(client.cookies)
    client.cookies.clear()
    assert client.post(f"/api/demos/{kept['id']}/unsave").status_code == 401
    client.post("/api/auth/signup", json={"email": "other-unsave@example.com", "password": "testing-password"})
    assert client.post(f"/api/demos/{kept['id']}/unsave").status_code == 404
    client.cookies.clear()
    client.cookies.update(cookies)
    assert client.post(f"/api/demos/{kept['id']}/unsave").status_code == 200
    assert client.post("/api/agents/ask", json={"message": "Send again", "mask_pii": True, "conversation_id": source_id}).status_code == 410


@pytest.mark.parametrize("workspace", ["assistant", "resume"])
def test_saved_followup_after_source_cleanup_uses_six_pairs_and_keeps_twelve(client, owner, monkeypatch, workspace):
    from app.services import llm

    source_id, trace_id, _ = source(owner["id"], workspace=workspace)
    with SessionLocal() as db:
        row = db.get(AssistantConversation, source_id)
        data = json.loads(decrypt(row.encrypted_payload))
        data["exchanges"] = [{"question": f"Question {i}", "answer": f"Answer {i}", "trace_id": trace_id} for i in range(12)]
        row.encrypted_payload = encrypt(json.dumps(data))
        db.commit()
    saved_id = keep(client, source_id, workspace).json()["id"]
    with SessionLocal() as db:
        db.delete(db.get(AssistantConversation, source_id))
        db.delete(db.get(AgentTrace, trace_id))
        db.commit()

    async def chat(db, messages, *args):
        assert [item for item in messages[1:] if item["role"] != "system"] == [item for i in range(6, 12) for item in (
            {"role": "user", "content": f"Question {i}"}, {"role": "assistant", "content": f"Answer {i}"})] + [{"role": "user", "content": "Continue normally"}]
        return {"role": "assistant", "content": "Continued."}, SimpleNamespace(model="test")

    monkeypatch.setattr(llm, "chat", chat)
    result = client.post("/api/agents/ask", json={"message": "Continue normally", "mask_pii": False,
        "agent": "resume_tailor" if workspace == "resume" else "assistant", "saved_chat_id": saved_id})
    assert result.status_code == 200, result.text
    assert result.json()["saved_chat"]["id"] == saved_id
    saved = client.get(f"/api/demos/{saved_id}").json()
    turns = saved["content"]["exchanges"]
    assert saved["retention"] == "until_deleted" and saved["continuable"]
    assert len(turns) == 12 and turns[0]["question"] == "Question 1"
    assert turns[-1]["result"]["answer"] == "Continued."
    path = "/api/conversations?mask_pii=false&agent=" + ("resume_tailor" if workspace == "resume" else "assistant")
    assert client.get(path).json() == [], "continuing Saved must not add a duplicate Recent"
    assert client.post(f"/api/demos/{saved_id}/unsave").status_code == 200
    assert client.get(path).json()[0]["id"] == result.json()["conversation_id"]


def private_preview(user_id, text, masked, mapping):
    from app.workspace_models import MaskingPreview

    with SessionLocal() as db:
        row = MaskingPreview(user_id=user_id, expires_at=datetime.now(timezone.utc) + timedelta(minutes=20),
            encrypted_payload=encrypt(json.dumps({"input": text, "candidate": masked, "masked_text": masked,
                "mapping": mapping, "provider": "test", "valid": True})))
        db.add(row)
        db.commit()
        return row.id


@pytest.mark.parametrize("saved", [True, False])
def test_private_followup_masks_old_and_new_context_and_keeps_both_flows(client, owner, monkeypatch, saved):
    from app.services import llm
    from app.workspace_models import MaskingPreview

    first_text, second_text = "Contact Maya at maya@example.com", "Also Nila at nila@example.com"
    first = private_preview(owner["id"], first_text, "Contact [PERSON_NAME_1] at [EMAIL_1]",
                            {"[PERSON_NAME_1]": "Maya", "[EMAIL_1]": "maya@example.com"})
    async def first_chat(*args):
        return {"role": "assistant", "content": "[PERSON_NAME_1] uses [EMAIL_1]."}, SimpleNamespace(model="test")
    monkeypatch.setattr(llm, "chat", first_chat)
    result = client.post("/api/agents/ask", json={"message": first_text, "mask_pii": True, "reviewed": True,
        "privacy_preview_id": first, "save_privacy_replay": True}).json()
    source_id = result["conversation_id"]
    saved_id = keep(client, source_id, "privacy").json()["id"] if saved else None
    with SessionLocal() as db:
        db.get(AssistantConversation, source_id).expires_at = datetime.now(timezone.utc) - timedelta(days=1)
        db.get(MaskingPreview, first).expires_at = datetime.now(timezone.utc) - timedelta(days=1)
        if saved:
            db.delete(db.get(AssistantConversation, source_id))
            db.delete(db.get(PrivacyReplay, source_id))
        db.commit()
    second = private_preview(owner["id"], second_text, "Also [PERSON_NAME_1] at [EMAIL_1]",
                             {"[PERSON_NAME_1]": "Nila", "[EMAIL_1]": "nila@example.com"})
    seen = []
    async def chat(db, messages, *args):
        seen.append(messages)
        serialized = json.dumps(messages)
        assert all(value not in serialized for value in ("Maya", "Nila", "maya@example.com", "nila@example.com"))
        assert messages[1]["content"] == "Contact [PERSON_NAME_1] at [EMAIL_1]"
        assert messages[-1]["content"] == "Also [PERSON_NAME_2] at [EMAIL_2]"
        return {"role": "assistant", "content": "[PERSON_NAME_1] and [PERSON_NAME_2]: [EMAIL_1], [EMAIL_2]."}, SimpleNamespace(model="test")
    monkeypatch.setattr(llm, "chat", chat)
    body = {"message": second_text, "mask_pii": True, "reviewed": True, "privacy_preview_id": second,
            "save_privacy_replay": True, **({"saved_chat_id": saved_id} if saved else {"conversation_id": source_id})}
    if saved:
        assert client.post("/api/agents/ask", json={**body, "privacy_preview_id": None}).status_code == 400
        assert client.post("/api/agents/ask", json={**body, "privacy_preview_id": first}).status_code == 410
    response = client.post("/api/agents/ask", json=body)
    assert response.status_code == 200, response.text
    assert response.json()["answer"] == "Maya and Nila: maya@example.com, nila@example.com."
    assert len(seen) == 1, "opening history never calls the model"
    history = client.get(f"/api/demos/{saved_id}" if saved else f"/api/privacy/replays/{source_id}").json()
    turns = history["content"]["exchanges"] if saved else history["exchanges"]
    assert len(turns) == 2 and turns[0]["journey"]["input"] == first_text and turns[1]["journey"]["input"] == second_text
    with SessionLocal() as db:
        assert db.get(MaskingPreview, first).expires_at.replace(tzinfo=timezone.utc) < datetime.now(timezone.utc)
        assert "Maya" not in db.get(AssistantConversation, response.json()["conversation_id"]).encrypted_payload


def test_continuing_a_just_bookmarked_chat_auto_updates_saved(client, owner, monkeypatch):
    from app.services import llm
    source_id, _, _ = source(owner["id"])
    saved_id = keep(client, source_id).json()["id"]
    async def chat(*args):
        return {"role": "assistant", "content": "Another reply."}, SimpleNamespace(model="test")
    monkeypatch.setattr(llm, "chat", chat)
    response = client.post("/api/agents/ask", json={"message": "Continue", "mask_pii": False, "conversation_id": source_id})
    assert response.status_code == 200, response.text
    assert response.json()["saved_chat"]["id"] == saved_id
    assert len(client.get(f"/api/demos/{saved_id}").json()["content"]["exchanges"]) == 2


@pytest.mark.parametrize("failure", ["size", "concurrent"])
def test_failed_saved_update_keeps_original_and_rolls_back_new_history(client, owner, monkeypatch, failure):
    from app.services import llm
    source_id, _, _ = source(owner["id"])
    saved_id = keep(client, source_id).json()["id"]
    with SessionLocal() as db:
        original = db.get(KeptDemo, saved_id).encrypted_payload
        live_original = db.get(AssistantConversation, source_id).encrypted_payload
    async def chat(db, *args):
        if failure == "concurrent":
            # Simulate another tab having saved a newer encrypted revision.
            db.get(KeptDemo, saved_id).encrypted_payload = encrypt(decrypt(original))
            db.commit()
        return {"role": "assistant", "content": "Unsaved new answer."}, SimpleNamespace(model="test")
    monkeypatch.setattr(llm, "chat", chat)
    if failure == "size":
        monkeypatch.setattr(demo_library, "MAX_DEMO_BYTES", 10)
    response = client.post("/api/agents/ask", json={"message": "Continue", "mask_pii": False, "saved_chat_id": saved_id})
    assert response.status_code == (413 if failure == "size" else 409), response.text
    with SessionLocal() as db:
        assert decrypt(db.get(KeptDemo, saved_id).encrypted_payload) == decrypt(original)
        assert db.get(AssistantConversation, source_id).encrypted_payload == live_original
        assert db.query(AgentTrace).filter_by(status="completed").count() == 1


def test_saved_workspace_and_owner_are_checked_before_model_calls(client, owner, monkeypatch):
    from app.services import llm
    def fail(*args):
        raise AssertionError("invalid requests must not call the model")
    monkeypatch.setattr(llm, "chat", fail)
    source_id, _, _ = source(owner["id"])
    saved_id = keep(client, source_id).json()["id"]
    assert client.post("/api/agents/ask", json={"message": "Hi", "mask_pii": False, "agent": "resume_tailor", "saved_chat_id": saved_id}).status_code == 409
    client.cookies.clear()
    client.post("/api/auth/signup", json={"email": "different-user@example.com", "password": "testing-password"})
    assert client.post("/api/agents/ask", json={"message": "Hi", "mask_pii": False, "saved_chat_id": saved_id}).status_code == 404


def test_action_receipts_sync_without_reexecuting_provider(client, owner):
    source_id, _, action_id = source(owner["id"])
    saved_id = keep(client, source_id).json()["id"]
    with SessionLocal() as db:
        action = db.get(ActionProposal, action_id)
        action.encrypted_result = encrypt(json.dumps({"message_id": "fresh-receipt"}))
        db.commit()
        demo_library.sync_action(db, owner["id"], action_id)
    assert client.get(f"/api/demos/{saved_id}").json()["content"]["actions"][0]["result"]["message_id"] == "fresh-receipt"


@pytest.mark.parametrize("protected", [True, False])
@pytest.mark.parametrize("connected", [True, False])
def test_saved_followups_use_current_grants_and_writes_still_need_approval(client, owner, monkeypatch, protected, connected):
    from app.services import llm
    from app.workspace_models import ServiceCredential
    source_id, _, _ = source(owner["id"], workspace="privacy" if protected else "assistant")
    saved_id = keep(client, source_id, "privacy" if protected else "assistant").json()["id"]
    if connected:
        with SessionLocal() as db:
            db.add(ServiceCredential(user_id=owner["id"], service="gmail_send", google_email="owner@example.com", encrypted_access_token=encrypt("fixture")))
            db.commit()
    message = "Prepare email to demo@example.com"
    preview_id = private_preview(owner["id"], message, "Prepare email to [EMAIL_1]", {"[EMAIL_1]": "demo@example.com"}) if protected else None
    calls = []
    async def chat(db, messages, schemas, *args):
        calls.append(messages)
        assert ("propose_gmail_send" in {tool["function"]["name"] for tool in schemas}) == connected
        if len(calls) == 1:
            return {"role": "assistant", "tool_calls": [{"id": "new-email", "type": "function", "function": {
                "name": "propose_gmail_send", "arguments": json.dumps({"recipients": ["[EMAIL_1]" if protected else "demo@example.com"], "subject": "Demo", "body": "Hello"})}}]}, SimpleNamespace(model="test")
        return {"role": "assistant", "content": "Review the new proposal."}, SimpleNamespace(model="test")
    monkeypatch.setattr(llm, "chat", chat)
    response = client.post("/api/agents/ask", json={"message": message, "mask_pii": protected, "saved_chat_id": saved_id,
        "privacy_preview_id": preview_id, "reviewed": protected})
    assert response.status_code == (200 if connected else 403), response.text
    with SessionLocal() as db:
        pending = db.query(ActionProposal).filter_by(status="pending").all()
        assert len(pending) == (1 if connected else 0)
        if connected:
            assert pending[0].encrypted_result is None
            assert json.loads(decrypt(pending[0].encrypted_payload))["recipients"] == ["demo@example.com"]
    if connected:
        content = client.get(f"/api/demos/{saved_id}").json()["content"]
        assert len(content["actions"]) == 2, "old receipt and new pending proposal are both retained"


def test_receipt_copy_error_does_not_turn_successful_action_into_failed_send(client, owner, monkeypatch):
    from app.routers import connectors
    async def completed(*args):
        return {"status": "completed", "result": {"message_id": "already-sent"}}
    def broken_copy(*args):
        raise RuntimeError("copy failed")
    monkeypatch.setattr(connectors.service, "execute_proposal", completed)
    monkeypatch.setattr(demo_library, "sync_action", broken_copy)
    response = client.post("/api/actions/fixture/approve")
    assert response.status_code == 200 and response.json()["status"] == "completed"


@pytest.mark.parametrize("deleted", [False, True])
def test_saved_document_scope_is_preserved_and_never_broadens(client, owner, monkeypatch, deleted):
    from app.services import llm
    from app.routers import assistant
    from app.workspace_models import Document
    source_id, _, _ = source(owner["id"])
    with SessionLocal() as db:
        doc = Document(user_id=owner["id"], title="Selected policy", content_text="Demo text", content_hash="synthetic")
        db.add(doc)
        db.flush()
        document_id = doc.id
        row = db.get(AssistantConversation, source_id)
        data = json.loads(decrypt(row.encrypted_payload))
        data["scope"] = [document_id]
        row.encrypted_payload = encrypt(json.dumps(data))
        db.commit()
    saved_id = keep(client, source_id).json()["id"]
    if deleted:
        with SessionLocal() as db:
            db.delete(db.get(Document, document_id))
            db.commit()
    seen = []
    def tool(db, uid, name, arguments, registry, scope, *args):
        seen.append(scope)
        assert scope == ([] if deleted else [document_id])
        return {"evidence": []}, []
    async def chat(*args):
        return {"role": "assistant", "content": "No evidence found."}, SimpleNamespace(model="test")
    monkeypatch.setattr(assistant, "run_tool", tool)
    monkeypatch.setattr(llm, "chat", chat)
    opened = client.get(f"/api/demos/{saved_id}").json()
    assert opened["content"]["scope"] == ([] if deleted else [document_id])
    response = client.post("/api/agents/ask", json={"message": "What does the policy say?", "mask_pii": False,
        "saved_chat_id": saved_id, "document_ids": opened["content"]["scope"]})
    assert response.status_code == 200, response.text
    assert len(seen) == 1
