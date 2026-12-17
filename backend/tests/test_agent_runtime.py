import asyncio
import json
from datetime import datetime, timedelta, timezone
from types import SimpleNamespace

import pytest
from fastapi import HTTPException

from app.core.crypto import decrypt, encrypt
from app.db import SessionLocal
from app.services import llm
from app.services.agent_runtime import hierarchy, run_planner
from app.workspace_models import ActionProposal, MaskingPreview, ServiceCredential


def tool(name):
    return {"name": name, "description": name, "parameters": {"type": "object", "properties": {}, "additionalProperties": False}}


def call(name, arguments=None):
    return {"role": "assistant", "tool_calls": [{"id": name, "type": "function", "function": {
        "name": name, "arguments": json.dumps(arguments or {}),
    }}]}


def reply(content):
    return {"role": "assistant", "content": content}


def run(functions, responses, *, coordinated=True):
    captured, executed = [], []

    async def generate(messages, schemas):
        captured.append((json.loads(json.dumps(messages)), schemas))
        return responses[len(captured) - 1]

    async def execute(name, arguments, actor):
        executed.append((name, arguments, actor))
        return {"evidence": "fixture", "status": "pending"}

    result = asyncio.run(run_planner([
        {"role": "system", "content": "Use evidence; never approve writes."},
        {"role": "user", "content": "Read my permitted file and report."},
    ], functions, generate, execute, coordinated=coordinated))
    return result, captured, executed


def test_hierarchy_contains_only_granted_operations():
    direct, groups = hierarchy([tool("search_jobs"), tool("propose_gmail_send")])
    assert {item["name"] for item in direct} == {"search_jobs", "delegate_gmail"}
    assert set(groups) == {"gmail"}
    assert [item["name"] for item in groups["gmail"]] == ["propose_gmail_send"]
    assert "contacts_search" not in direct[-1]["description"]


def test_greeting_does_not_invoke_a_specialist():
    result, captured, executed = run([tool("github_read_file")], [reply("Hello")])
    assert result.model_calls == 1 and result.delegations == [] and executed == []


def test_real_handoff_returns_tool_evidence_to_coordinator():
    result, captured, executed = run([tool("github_read_file"), tool("propose_gmail_send")], [
        call("delegate_github", {"task": "Read the permitted README"}),
        call("github_read_file"), reply("README evidence: fixture"), reply("Project summary from the README"),
    ])
    assert result.model_calls == 4 and not result.stopped
    assert executed == [("github_read_file", {}, "github")]
    assert {item["function"]["name"] for item in captured[0][1]} == {"delegate_github", "delegate_gmail"}
    assert {item["function"]["name"] for item in captured[1][1]} == {"github_read_file"}
    assert "README evidence: fixture" in json.dumps(captured[-1][0])
    assert result.delegations[0]["tools_used"] == ["github_read_file"]


def test_file_to_email_uses_two_scoped_specialists_and_one_budget():
    result, captured, executed = run([tool("google_read_document"), tool("propose_gmail_send")], [
        call("delegate_google_files", {"task": "Read the selected document"}),
        call("google_read_document"), reply("Retention is 45 days."),
        call("delegate_gmail", {"task": "Draft the 45-day policy email to the supplied recipient"}),
        call("propose_gmail_send"), reply("Draft proposal pending approval."),
        reply("Review the email proposal before sending."),
    ])
    assert result.model_calls == 7 and result.tool_calls == 4
    assert [item[0] for item in executed] == ["google_read_document", "propose_gmail_send"]
    assert [item["agent"] for item in result.delegations] == ["google_files", "gmail"]
    assert "google_read_document" not in json.dumps(captured[4][1])


@pytest.mark.parametrize("responses", [
    [call("github_read_file")],
    [call("delegate_github", {"task": "Read"}), call("propose_gmail_send")],
    [call("delegate_github", {"task": "Read"}), call("delegate_gmail", {"task": "Send"})],
])
def test_scope_bypass_and_recursive_delegation_are_rejected(responses):
    with pytest.raises(HTTPException) as error:
        run([tool("github_read_file"), tool("propose_gmail_send")], responses)
    assert error.value.status_code == 403


def test_invalid_handoff_payload_is_rejected_before_execution():
    with pytest.raises(HTTPException) as error:
        run([tool("github_read_file")], [call("delegate_github", {"task": "x" * 4001})])
    assert error.value.status_code == 422


def test_shared_tool_budget_and_forced_final_turn():
    batch = call("search_jobs")
    batch["tool_calls"] *= 4
    result, captured, executed = run([tool("search_jobs")], [batch, batch, batch, reply("Summarized available evidence.")])
    assert result.tool_calls == 12 and len(executed) == 12
    assert captured[-1][1] == [] and result.model_calls == 4


def test_duplicate_delegation_does_not_call_specialist_again():
    handoff = call("delegate_github", {"task": "Read the permitted file"})
    result, captured, executed = run([tool("github_read_file")], [
        handoff, call("github_read_file"), reply("Evidence"), handoff, reply("Summary"),
    ])
    assert len(result.delegations) == 1 and len(executed) == 1
    assert "already answered" in json.dumps(captured[-1][0])


def test_single_mode_keeps_direct_tools_without_handoffs():
    result, captured, executed = run([tool("github_read_file")], [call("github_read_file"), reply("Summary")], coordinated=False)
    assert result.model_calls == 2 and result.delegations == []
    assert executed[0][2] == "planner"
    assert captured[0][1][0]["function"]["name"] == "github_read_file"


def test_model_turn_limit_is_shared_across_specialists():
    result, captured, executed = run([tool("github_read_file"), tool("google_read_document"), tool("propose_gmail_send")], [
        call("delegate_github", {"task": "Read"}), call("github_read_file"), reply("Repo evidence"),
        call("delegate_google_files", {"task": "Read"}), call("google_read_document"), reply("Doc evidence"),
        call("delegate_gmail", {"task": "Prepare a draft"}), reply("Two reads completed; the email remains unfinished."),
    ])
    assert result.model_calls == 8 and len(captured) == 8 and result.stopped
    assert len(result.delegations) == 2 and len(executed) == 2
    assert captured[-1][1] == []


def test_flow_setting_is_authenticated_validated_and_account_scoped(client, owner):
    assert client.get("/api/agents/flow").json() == {"mode": "single"}
    assert client.put("/api/agents/flow", json={"mode": "specialists"}).json() == {"mode": "specialists"}
    assert client.put("/api/agents/flow", json={"mode": "anything"}).status_code == 422
    old_cookies = dict(client.cookies)
    client.post("/api/auth/signup", json={"email": "flow-other@example.com", "password": "testing-password"})
    assert client.get("/api/agents/flow").json() == {"mode": "single"}
    client.cookies.clear()
    assert client.get("/api/agents/flow").status_code == 401
    assert client.put("/api/agents/flow", json={"mode": "single"}).status_code == 401
    client.cookies.update(old_cookies)
    assert client.get("/api/agents/flow").json() == {"mode": "specialists"}


def test_protected_specialist_has_aliases_only_and_creates_pending_proposal(client, owner, monkeypatch):
    client.put("/api/agents/flow", json={"mode": "specialists"})
    with SessionLocal() as db:
        db.add(ServiceCredential(user_id=owner["id"], service="gmail_send", encrypted_access_token=encrypt("fixture-token"), google_email="owner@example.com"))
        preview = MaskingPreview(user_id=owner["id"], expires_at=datetime.now(timezone.utc) + timedelta(minutes=20), encrypted_payload=encrypt(json.dumps({
            "input": "Draft for Maya Patel at maya@example.com", "candidate": "Draft for [PERSON_NAME_1] at [EMAIL_1]",
            "masked_text": "Draft for [PERSON_NAME_1] at [EMAIL_1]", "mapping": {"[PERSON_NAME_1]": "Maya Patel", "[EMAIL_1]": "maya@example.com"},
            "provider": "fixture", "valid": True,
        })))
        db.add(preview)
        db.commit()
        preview_id = preview.id
    captured = []
    responses = [
        call("delegate_gmail", {"task": "Prepare the requested draft for [PERSON_NAME_1] at [EMAIL_1]"}),
        call("propose_gmail_send", {"recipients": ["[EMAIL_1]"], "subject": "Hello", "body": "Hello [PERSON_NAME_1]"}),
        reply("Email proposal for [PERSON_NAME_1] is waiting for approval."),
        reply("Review the draft for [PERSON_NAME_1] at [EMAIL_1]."),
    ]

    async def chat(db, messages, schemas, *args):
        text = json.dumps(messages)
        assert "maya@example.com" not in text and "Maya Patel" not in text
        payload = json.loads(decrypt(db.get(MaskingPreview, preview_id).encrypted_payload))
        assert payload["run_values"]
        captured.append(schemas)
        return responses[len(captured) - 1], SimpleNamespace(model="fixture")

    monkeypatch.setattr(llm, "chat", chat)
    response = client.post("/api/agents/ask", json={"message": "Draft for Maya Patel at maya@example.com", "mask_pii": True,
        "reviewed": True, "privacy_preview_id": preview_id, "save_privacy_replay": True})
    assert response.status_code == 200, response.text
    result = response.json()
    assert result["mode"] == "specialists" and len(result["delegations"]) == 1
    assert "Maya Patel" in result["answer"]
    assert {item["function"]["name"] for item in captured[1]} == {"propose_gmail_send"}
    with SessionLocal() as db:
        proposal = db.query(ActionProposal).one()
        assert proposal.status == "pending" and proposal.encrypted_result is None
        assert json.loads(decrypt(proposal.encrypted_payload))["recipients"] == ["maya@example.com"]
    saved = client.get("/api/privacy/replays/" + result["privacy_replay_id"]).json()
    assert saved["trace"]["flow_mode"] == "specialists" and len(saved["trace"]["delegations"]) == 1


def test_resume_ignores_assistant_flow_setting(client, owner, monkeypatch):
    client.put("/api/agents/flow", json={"mode": "specialists"})

    async def chat(db, messages, schemas, config_id, role, max_tokens):
        assert max_tokens == 6000
        assert {item["function"]["name"] for item in schemas} == {"get_resume", "edit_resume", "get_job", "search_jobs", "search_documents"}
        return reply("Which resume change would you like?"), SimpleNamespace(model="fixture")

    monkeypatch.setattr(llm, "chat", chat)
    response = client.post("/api/agents/ask", json={"message": "Hi", "agent": "resume_tailor", "mask_pii": False})
    assert response.status_code == 200 and response.json()["mode"] == "single"


def test_standard_specialists_receive_original_context_without_masking(client, owner, monkeypatch):
    client.put("/api/agents/flow", json={"mode": "specialists"})
    with SessionLocal() as db:
        db.add(ServiceCredential(user_id=owner["id"], service="gmail_send", encrypted_access_token=encrypt("fixture-token")))
        db.commit()
    responses = [
        call("delegate_gmail", {"task": "Prepare a draft for Maya at maya@example.com"}),
        call("propose_gmail_send", {"recipients": ["maya@example.com"], "subject": "Hello", "body": "Hello Maya"}),
        reply("Draft for Maya is pending approval."), reply("Review the draft for Maya."),
    ]
    captured = []

    async def chat(db, messages, schemas, *args):
        assert "maya@example.com" in json.dumps(messages)
        captured.append(messages)
        return responses[len(captured) - 1], SimpleNamespace(model="fixture")

    monkeypatch.setattr(llm, "chat", chat)
    response = client.post("/api/agents/ask", json={"message": "Prepare a draft for Maya at maya@example.com", "mask_pii": False})
    assert response.status_code == 200, response.text
    assert len(captured) == 4 and response.json()["mode"] == "specialists"
    assert response.json()["masked_answer"] is None
    with SessionLocal() as db:
        assert db.query(MaskingPreview).count() == 0
        assert db.query(ActionProposal).one().status == "pending"


def test_normal_daily_ask_limit_is_50_without_resetting_used_slots(client, monkeypatch):
    from app.workspace_models import UsageBucket

    account = client.post("/api/auth/signup", json={"email": "quota30@example.com", "password": "testing-password"}).json()
    key = f"{account['id']}:assistant requests:{datetime.now(timezone.utc).date().isoformat()}"
    with SessionLocal() as db:
        db.add(UsageBucket(key=key, count=10))
        db.commit()
    model_calls = []

    async def chat(*args):
        model_calls.append(1)
        return reply("Hello"), SimpleNamespace(model="fixture")

    monkeypatch.setattr(llm, "chat", chat)
    payload = {"message": "Hello", "mask_pii": False}
    assert client.post("/api/agents/ask", json=payload).status_code == 200
    with SessionLocal() as db:
        row = db.get(UsageBucket, key)
        assert row.count == 11
        row.count = 49
        db.commit()
    assert client.post("/api/agents/ask", json=payload).status_code == 200
    assert client.post("/api/agents/ask", json=payload).status_code == 429
    assert len(model_calls) == 2
    with SessionLocal() as db:
        assert db.get(UsageBucket, key).count == 50
