import asyncio
import json
from datetime import datetime, timedelta, timezone
from types import SimpleNamespace

import pytest
from fastapi import HTTPException

from app.core.crypto import decrypt, encrypt
from app.db import SessionLocal
from app.services import llm, rag
from app.services.agent_runtime import run_planner
from app.workspace_models import MaskingPreview


def collection(client, name):
    result = client.post("/api/collections", json={"name": name})
    assert result.status_code == 201
    return result.json()["id"]


def document(client, monkeypatch, collection_id, text, *, reviewed=False):
    monkeypatch.setattr(rag, "embed", lambda texts, query=False: [[1.0, 0.0] for _ in texts])
    row = client.post("/api/documents/text", json={
        "title": "Synthetic policy", "text": text, "collection_id": collection_id,
    }).json()
    if reviewed:
        assert client.post(f"/api/documents/{row['id']}/approve", json={
            "masked_text": text.replace("Maya Patel", "[PERSON_NAME_1]").replace("maya@example.com", "[EMAIL_1]"),
            "known_names": ["Maya Patel"],
        }).status_code == 200
    assert client.post(f"/api/documents/{row['id']}/index").status_code == 200
    return row["id"]


def evidence(messages):
    return json.loads(next(item["content"] for item in reversed(messages) if item["role"] == "tool"))["evidence"]


@pytest.mark.parametrize("mode", ["single", "specialists"])
@pytest.mark.parametrize("attachment", ["collection_ids", "document_ids"])
def test_attached_evidence_is_supplied_before_direct_model_answer(client, owner, monkeypatch, mode, attachment):
    selected = collection(client, "Selected")
    doc_id = document(client, monkeypatch, selected, "The retention period is 45 days.")
    document(client, monkeypatch, collection(client, "Other"), "UNATTACHED_MARKER: retention is 999 days.")
    client.put("/api/agents/flow", json={"mode": mode})
    captured = []

    async def chat(db, messages, *args):
        captured.append(messages)
        rows = evidence(messages)
        assert rows[0]["text"] == "The retention period is 45 days."
        assert "UNATTACHED_MARKER" not in json.dumps(messages)
        assert "do not substitute an uncited general-knowledge answer" in messages[0]["content"]
        return {"role": "assistant", "content": f"45 days [D:{doc_id}:0]."}, SimpleNamespace(model="fixture")

    monkeypatch.setattr(llm, "chat", chat)
    payload = {"message": "Tell me about retention", "mask_pii": False,
               attachment: [selected if attachment == "collection_ids" else doc_id]}
    response = client.post("/api/agents/ask", json=payload)
    assert response.status_code == 200, response.text
    result = response.json()
    assert len(captured) == 1 and result["iterations"] == 1
    assert result["tool_calls"][0]["tool"] == "search_documents"
    assert result["tool_calls"][0]["agent"] == "retrieval"
    assert {item["document_id"] for item in result["sources"]} == {doc_id}


@pytest.mark.parametrize("mode", ["single", "specialists"])
def test_protected_attachment_stays_masked_and_map_is_saved_before_reasoning(client, owner, monkeypatch, mode):
    selected = collection(client, "Reviewed")
    doc_id = document(client, monkeypatch, selected,
                      "Contact Maya Patel at maya@example.com. Retention is 45 days.", reviewed=True)
    client.put("/api/agents/flow", json={"mode": mode})
    question = "Tell me about the policy contact"
    with SessionLocal() as db:
        preview = MaskingPreview(user_id=owner["id"], expires_at=datetime.now(timezone.utc) + timedelta(minutes=20),
            encrypted_payload=encrypt(json.dumps({"input": question, "candidate": question, "masked_text": question,
                "mapping": {}, "provider": "fixture", "valid": True})))
        db.add(preview)
        db.commit()
        preview_id = preview.id

    async def chat(db, messages, *args):
        text = json.dumps(messages)
        assert "Maya Patel" not in text and "maya@example.com" not in text
        assert "[PERSON_NAME_1]" in evidence(messages)[0]["text"]
        saved = json.loads(decrypt(db.get(MaskingPreview, preview_id).encrypted_payload))
        assert saved["run_values"]["[EMAIL_1]"] == "maya@example.com"
        return {"role": "assistant", "content": f"[PERSON_NAME_1] at [EMAIL_1] [D:{doc_id}:0]."}, SimpleNamespace(model="fixture")

    monkeypatch.setattr(llm, "chat", chat)
    response = client.post("/api/agents/ask", json={"message": question, "mask_pii": True,
        "collection_ids": [selected], "privacy_preview_id": preview_id, "reviewed": True})
    assert response.status_code == 200, response.text
    result = response.json()
    assert "Maya Patel" in result["answer"] and "maya@example.com" in result["answer"]
    assert "Maya Patel" not in result["masked_answer"]
    assert result["private_tool_trace"][0]["tool"] == "search_documents"
    assert result["sources"][0]["document_id"] == doc_id


@pytest.mark.parametrize("empty", [True, False])
def test_empty_or_unreviewed_selection_never_broadens_retrieval(client, owner, monkeypatch, empty):
    selected = collection(client, "Selected")
    if not empty:
        document(client, monkeypatch, selected, "UNREVIEWED_PRIVATE_MARKER retention is 45 days.")
    document(client, monkeypatch, collection(client, "Other"), "UNATTACHED_MARKER retention is 999 days.", reviewed=True)

    async def chat(db, messages, *args):
        assert evidence(messages) == []
        text = json.dumps(messages)
        assert "UNREVIEWED_PRIVATE_MARKER" not in text and "UNATTACHED_MARKER" not in text
        assert "could not find the answer" in messages[0]["content"]
        return {"role": "assistant", "content": "I could not find that in the selected documents."}, SimpleNamespace(model="fixture")

    monkeypatch.setattr(llm, "chat", chat)
    response = client.post("/api/agents/ask", json={"message": "Explain retention", "mask_pii": not empty,
        "collection_ids": [selected]})
    assert response.status_code == 200, response.text
    assert response.json()["sources"] == []
    assert response.json()["tool_calls"][0]["tool"] == "search_documents"


def test_another_users_collection_is_rejected_before_model_or_retrieval(client, owner, monkeypatch):
    selected = collection(client, "Owned")
    document(client, monkeypatch, selected, "Retention is 45 days.")
    client.post("/api/auth/signup", json={"email": "other-grounding@example.com", "password": "testing-password"})

    async def forbidden(*args):
        pytest.fail("Model must not run for another user's collection")

    monkeypatch.setattr(llm, "chat", forbidden)
    response = client.post("/api/agents/ask", json={"message": "Explain retention", "mask_pii": False, "collection_ids": [selected]})
    assert response.status_code == 404


def test_failed_required_retrieval_does_not_fall_back_to_model_knowledge(client, owner, monkeypatch):
    selected = collection(client, "Selected")
    document(client, monkeypatch, selected, "Retention is 45 days.")

    def unavailable(*args, **kwargs):
        raise HTTPException(503, "Synthetic embedding failure")

    async def forbidden(*args):
        pytest.fail("Model must not run after retrieval failed")

    monkeypatch.setattr(rag, "embed", unavailable)
    monkeypatch.setattr(llm, "chat", forbidden)
    response = client.post("/api/agents/ask", json={"message": "Explain retention", "mask_pii": False, "collection_ids": [selected]})
    assert response.status_code == 503


def test_required_search_counts_toward_shared_tool_budget():
    schema = {"name": "search_documents", "parameters": {"type": "object", "properties": {"query": {"type": "string"}}, "required": ["query"]}}
    executed, captured = [], []

    async def execute(name, arguments, actor):
        executed.append(actor)
        return {"evidence": []}

    async def generate(messages, tools):
        captured.append(tools)
        if not tools:
            return {"role": "assistant", "content": "No evidence found."}
        count = 4 if len(captured) < 3 else 3
        return {"role": "assistant", "tool_calls": [{"id": f"{len(captured)}-{i}", "type": "function",
            "function": {"name": "search_documents", "arguments": json.dumps({"query": f"query {i}"})}} for i in range(count)]}

    result = asyncio.run(run_planner([{"role": "system", "content": "Use evidence"}, {"role": "user", "content": "Explain"}],
        [schema], generate, execute, initial_tool=("search_documents", {"query": "Explain"})))
    assert result.tool_calls == 12 and len(executed) == 12 and executed[0] == "retrieval"
    assert result.model_calls == 4 and captured[-1] == []
