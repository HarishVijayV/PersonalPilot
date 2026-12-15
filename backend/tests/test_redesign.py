import asyncio
import json
from datetime import datetime, timedelta, timezone
from types import SimpleNamespace

import pytest
from fastapi import HTTPException

from app.core.crypto import encrypt, decrypt
from app.db import SessionLocal
from app.models import UserProfile
from app.services import llm, rag, connectors
from app.services.connector_tools import available_tools, run_connector
from app.services.privacy import AliasRegistry
from app.workspace_models import (
    LLMConfiguration,
    MaskingPreview,
    DocumentChunk,
    ServiceCredential,
    ActionProposal,
    JobPosting,
    DriveCredential,
)


def signup(client):
    return client.post(
        "/api/auth/signup",
        json={"email": "second@example.com", "password": "testing-password-123"},
    ).json()


def test_collection_ownership_duplicates_and_non_destructive_removal(client, owner):
    group = client.post("/api/collections", json={"name": " Interview Notes "}).json()
    assert group["name"] == "Interview Notes"
    assert (
        client.post("/api/collections", json={"name": "interview   notes"}).status_code
        == 409
    )
    doc = client.post(
        "/api/documents/text",
        json={
            "title": "Notes",
            "text": "Retention is 45 days.",
            "collection_id": group["id"],
        },
    ).json()
    assert client.get("/api/collections").json()[0]["document_ids"] == [doc["id"]]
    signup(client)
    assert client.get("/api/collections").json() == []
    assert (
        client.put(f"/api/collections/{group['id']}/documents/{doc['id']}").status_code
        == 404
    )
    assert (
        client.post(
            "/api/documents/text",
            json={
                "title": "Other",
                "text": "Other notes",
                "collection_id": group["id"],
            },
        ).status_code
        == 404
    )
    client.post(
        "/api/auth/login",
        json={"email": owner["email"], "password": "testing-passphrase-123"},
    )
    assert client.delete(f"/api/collections/{group['id']}").json()[
        "documents_preserved"
    ]
    assert client.get(f"/api/documents/{doc['id']}").status_code == 200


def test_empty_collection_cannot_widen_retrieval(client, owner, monkeypatch):
    group = client.post("/api/collections", json={"name": "Empty"}).json()
    doc = client.post(
        "/api/documents/text",
        json={"title": "Other topic", "text": "Retention lasts 45 days"},
    ).json()
    monkeypatch.setattr(
        rag, "embed", lambda texts, query=False: [[1.0, 0.0] for _ in texts]
    )
    assert client.post(f"/api/documents/{doc['id']}/index").status_code == 200
    assert (
        client.post(
            "/api/documents/search",
            json={"query": "retention", "collection_ids": [group["id"]]},
        ).json()["results"]
        == []
    )
    with SessionLocal() as db:
        assert rag.retrieve(db, owner["id"], "retention", [], mode="keyword") == []


def test_model_choice_is_account_scoped_and_validated(client, owner, monkeypatch):
    with SessionLocal() as db:
        model = LLMConfiguration(
            name="Choice",
            provider="fireworks",
            model="example",
            encrypted_key=encrypt("key"),
            key_fingerprint="test",
            tested_at=datetime.now(timezone.utc),
            tool_test_passed=True,
        )
        db.add(model)
        db.commit()
        model_id = model.id
    assert (
        client.put(
            "/api/settings/llm/preference", json={"config_id": "unknown"}
        ).status_code
        == 409
    )
    assert (
        client.put(
            "/api/settings/llm/preference", json={"config_id": model_id}
        ).status_code
        == 200
    )
    assert client.get("/api/settings/llm").json()["selected_config_id"] == model_id
    seen = []

    async def chat(db, messages, tools=None, config_id=None, role=None):
        seen.append(config_id)
        return {"role": "assistant", "content": "OK"}, SimpleNamespace(model="example")

    monkeypatch.setattr(llm, "chat", chat)
    assert (
        client.post(
            "/api/agents/ask", json={"message": "Hello", "mask_pii": False}
        ).status_code
        == 200
    )
    assert seen == [model_id]
    signup(client)
    assert client.get("/api/settings/llm").json()["selected_config_id"] is None


def test_standard_context_and_scoped_document_tools(client, owner, monkeypatch):
    group = client.post("/api/collections", json={"name": "Selected"}).json()
    selected = client.post(
        "/api/documents/text",
        json={
            "title": "Selected evidence",
            "text": "Maya uses maya@example.com. Retention is 45 days.",
            "collection_id": group["id"],
        },
    ).json()
    other = client.post(
        "/api/documents/text",
        json={
            "title": "Other evidence",
            "text": "Retention is 100 years for a different file.",
        },
    ).json()
    monkeypatch.setattr(
        rag, "embed", lambda texts, query=False: [[1.0, 0.0] for _ in texts]
    )
    for doc in [selected, other]:
        assert client.post(f"/api/documents/{doc['id']}/index").status_code == 200
    received = []

    async def chat(db, messages, *args):
        received.append(json.loads(json.dumps(messages)))
        if len(received) == 1:
            return {
                "role": "assistant",
                "tool_calls": [
                    {
                        "id": "search",
                        "type": "function",
                        "function": {
                            "name": "search_documents",
                            "arguments": '{"query":"retention"}',
                        },
                    }
                ],
            }, SimpleNamespace(model="example")
        return {
            "role": "assistant",
            "content": "Retention is 45 days.",
        }, SimpleNamespace(model="example")

    monkeypatch.setattr(llm, "chat", chat)
    result = client.post(
        "/api/agents/ask",
        json={
            "message": "Maya uses maya@example.com. What is retention?",
            "mask_pii": False,
            "collection_ids": [group["id"]],
            "retrieval_mode": "keyword",
        },
    )
    assert result.status_code == 200, result.text
    context = json.dumps(received)
    assert "maya@example.com" in context and "100 years" not in context
    assert result.json()["sources"][0]["document_id"] == selected["id"]
    assert (
        client.post(
            "/api/agents/ask",
            json={
                "message": "Continue",
                "mask_pii": False,
                "conversation_id": result.json()["conversation_id"],
            },
        ).status_code
        == 409
    )


def test_protected_shared_runner_saves_map_before_reasoning(client, owner, monkeypatch):
    from app.services import masking

    async def mask(*args, **kwargs):
        return "Summarize [PERSON_NAME_1] at [EMAIL_1]", "test"

    monkeypatch.setattr(masking, "mask_text", mask)
    text = "Summarize Maya at maya@example.com"
    preview = client.post("/api/privacy/preview", json={"text": text}).json()
    received = []

    async def chat(db, messages, *args):
        row = db.get(MaskingPreview, preview["preview_id"])
        saved = json.loads(decrypt(row.encrypted_payload))
        assert saved["run_values"]["[EMAIL_1]"] == "maya@example.com"
        assert "maya@example.com" not in row.encrypted_payload
        received.append(json.dumps(messages))
        return {
            "role": "assistant",
            "content": "Contact [PERSON_NAME_1] at [EMAIL_1].",
        }, SimpleNamespace(model="example")

    monkeypatch.setattr(llm, "chat", chat)
    payload = {
        "message": text,
        "mask_pii": True,
        "privacy_preview_id": preview["preview_id"],
        "reviewed": True,
    }
    response = client.post("/api/agents/ask", json=payload)
    assert response.status_code == 200, response.text
    assert "maya@example.com" in response.json()["answer"]
    assert "Maya" not in received[0] and "maya@example.com" not in received[0]
    assert (
        client.post(
            "/api/agents/ask", json={**payload, "message": "Changed"}
        ).status_code
        == 409
    )
    assert (
        client.post("/api/agents/ask", json={**payload, "reviewed": False}).status_code
        == 400
    )
    with SessionLocal() as db:
        row = db.get(MaskingPreview, preview["preview_id"])
        row.expires_at = datetime.now(timezone.utc) - timedelta(seconds=1)
        db.commit()
    assert client.post("/api/agents/ask", json=payload).status_code == 410


def grant(db, user_id, service):
    row = ServiceCredential(
        user_id=user_id,
        service=service,
        encrypted_refresh_token=encrypt("refresh"),
        encrypted_access_token=encrypt("access"),
        google_email="me@example.com",
    )
    db.add(row)
    db.commit()
    return row


def test_exact_email_approval_once_and_account_binding(client, owner, monkeypatch):
    calls = []

    async def google(db, user_id, purpose, method, path, **kwargs):
        calls.append((purpose, method, path, kwargs))
        import base64

        raw = base64.urlsafe_b64decode(kwargs["json"]["raw"]).decode()
        assert "From: me@example.com" in raw and "To: recipient@example.com" in raw
        return {"id": "sent-one"}

    monkeypatch.setattr(connectors, "google_request", google)
    with SessionLocal() as db:
        account = grant(db, owner["id"], "gmail_send")
        proposed = asyncio.run(
            connectors.propose(
                db,
                owner["id"],
                "gmail_send",
                {
                    "recipients": ["recipient@example.com"],
                    "subject": "Interview",
                    "body": "Hello",
                },
            )
        )
        assert calls == []
        assert (
            "recipient@example.com"
            not in db.get(ActionProposal, proposed["proposal_id"]).encrypted_payload
        )
    preview = client.get("/api/actions/" + proposed["proposal_id"]).json()
    assert preview["preview"]["recipients"] == ["recipient@example.com"]
    result = client.post("/api/actions/" + proposed["proposal_id"] + "/approve")
    assert result.status_code == 200, result.text
    assert result.json()["status"] == "completed" and len(calls) == 1
    assert (
        client.post("/api/actions/" + proposed["proposal_id"] + "/approve").status_code
        == 409
    )
    with SessionLocal() as db:
        proposed2 = asyncio.run(
            connectors.propose(
                db,
                owner["id"],
                "gmail_send",
                {
                    "recipients": ["recipient@example.com"],
                    "subject": "Other",
                    "body": "Hello",
                },
            )
        )
        account = (
            db.query(ServiceCredential)
            .filter_by(user_id=owner["id"], service="gmail_send")
            .first()
        )
        account.google_email = "different@example.com"
        db.commit()
    assert (
        client.post("/api/actions/" + proposed2["proposal_id"] + "/approve").status_code
        == 409
    )
    assert len(calls) == 1
    signup(client)
    assert client.get("/api/actions/" + proposed["proposal_id"]).status_code == 404
    assert (
        client.post("/api/actions/" + proposed2["proposal_id"] + "/approve").status_code
        == 404
    )


def test_email_timeout_records_uncertain_and_never_resends(client, owner, monkeypatch):
    count = []

    async def failed(*args, **kwargs):
        count.append(1)
        raise HTTPException(502, "Timeout")

    monkeypatch.setattr(connectors, "google_request", failed)
    with SessionLocal() as db:
        grant(db, owner["id"], "gmail_send")
        proposal = asyncio.run(
            connectors.propose(
                db,
                owner["id"],
                "gmail_send",
                {
                    "recipients": ["one@example.com", "two@example.com"],
                    "subject": "Test",
                    "body": "Hello",
                },
            )
        )
    url = "/api/actions/" + proposal["proposal_id"] + "/approve"
    result = client.post(url).json()
    assert result["status"] == "needs_review"
    assert result["result"]["deliveries"][0]["status"] == "uncertain"
    assert len(count) == 1 and client.post(url).status_code == 409


def test_protected_write_resolves_only_approved_aliases(client, owner):
    registry = AliasRegistry()
    alias = registry.alias("EMAIL", "person@example.com")
    with SessionLocal() as db:
        grant(db, owner["id"], "gmail_send")
        result, _ = asyncio.run(
            run_connector(
                db,
                owner["id"],
                "propose_gmail_send",
                {"recipients": [alias], "subject": "Hello", "body": "Welcome"},
                registry,
                True,
            )
        )
        assert "person@example.com" not in json.dumps(result)
        row = db.get(ActionProposal, result["proposal_id"])
        assert json.loads(decrypt(row.encrypted_payload))["recipients"] == [
            "person@example.com"
        ]
        with pytest.raises(ValueError):
            asyncio.run(
                run_connector(
                    db,
                    owner["id"],
                    "propose_gmail_send",
                    {
                        "recipients": ["[EMAIL_99]"],
                        "subject": "Hello",
                        "body": "Welcome",
                    },
                    registry,
                    True,
                )
            )


def test_github_repo_allowlist_and_private_read_boundary(client, owner, monkeypatch):
    captured = []

    async def mcp(db, user_id, name, args):
        captured.append((name, args))
        return "first line\nsecond line\nthird line"

    monkeypatch.setattr(connectors, "github_mcp", mcp)
    with SessionLocal() as db:
        account = grant(db, owner["id"], "github")
        connectors.save_service_settings(
            db, account, {"repositories": ["example/allowed"]}
        )
        tools = {tool["name"] for tool in available_tools(db, owner["id"], True)}
        assert "github_read_file" not in tools and "propose_github_edit" in tools
        with pytest.raises(HTTPException) as blocked:
            asyncio.run(
                run_connector(
                    db,
                    owner["id"],
                    "github_read_file",
                    {"repository": "example/other", "path": "README.md"},
                    AliasRegistry(),
                )
            )
        assert blocked.value.status_code == 403 and not captured
        result, _ = asyncio.run(
            run_connector(
                db,
                owner["id"],
                "github_read_file",
                {
                    "repository": "example/allowed",
                    "path": "README.md",
                    "start_line": 2,
                    "end_line": 2,
                },
                AliasRegistry(),
            )
        )
        assert (
            result["lines"] == "2: second line"
            and captured[0][0] == "get_file_contents"
        )


@pytest.mark.parametrize("role", ["DataAnalyst", "  data   analyst  ", "DATA_ANALYST"])
def test_role_normalization_keeps_distinct_roles(client, owner, role):
    with SessionLocal() as db:
        db.add_all(
            [
                JobPosting(
                    posting_id="analyst",
                    title="Senior Data-Analyst",
                    description="SQL",
                    source="test",
                    url="https://example.com/a",
                ),
                JobPosting(
                    posting_id="engineer",
                    title="Software Engineer",
                    description="Works with a data analyst",
                    source="test",
                    url="https://example.com/b",
                ),
            ]
        )
        db.commit()
    result = client.get("/api/jobs/search", params={"q": role}).json()
    assert [job["posting_id"] for job in result["jobs"]] == ["analyst"]
    assert (
        client.get("/api/analytics/dashboard", params={"q": role}).json()["market"][
            "postings"
        ]
        == 1
    )


def drive_grant(db, user_id):
    row = DriveCredential(
        user_id=user_id,
        encrypted_refresh_token=encrypt("refresh"),
        google_email="me@example.com",
    )
    db.add(row)
    db.commit()
    return row


def test_docs_revision_control_and_no_write_before_approval(client, owner, monkeypatch):
    calls = []

    async def google(db, user_id, purpose, method, path, **kwargs):
        calls.append((method, path, kwargs))
        if method == "GET":
            return {
                "title": "Test",
                "revisionId": "revision-one",
                "body": {"content": [{"endIndex": 20}]},
            }
        assert kwargs["json"]["writeControl"] == {"requiredRevisionId": "revision-one"}
        return {"replies": []}

    monkeypatch.setattr(connectors, "google_request", google)
    with SessionLocal() as db:
        drive_grant(db, owner["id"])
        proposal = asyncio.run(
            connectors.propose(
                db,
                owner["id"],
                "docs_edit",
                {"file_id": "testdocument123", "text": "Approved append"},
            )
        )
    assert [call[0] for call in calls] == ["GET"]
    result = client.post(f"/api/actions/{proposal['proposal_id']}/approve")
    assert result.status_code == 200, result.text
    assert [call[0] for call in calls] == ["GET", "POST"]


def test_sheets_changed_cells_block_write(client, owner, monkeypatch):
    calls = []

    async def google(db, user_id, purpose, method, path, **kwargs):
        calls.append(method)
        assert method == "GET"
        return {"values": [["original" if len(calls) == 1 else "changed"]]}

    monkeypatch.setattr(connectors, "google_request", google)
    with SessionLocal() as db:
        drive_grant(db, owner["id"])
        proposal = asyncio.run(
            connectors.propose(
                db,
                owner["id"],
                "sheets_edit",
                {
                    "file_id": "sheetdocument123",
                    "range": "Sheet1!A1",
                    "values": [["new"]],
                },
            )
        )
    result = client.post(f"/api/actions/{proposal['proposal_id']}/approve")
    assert result.status_code == 409 and calls == ["GET", "GET"]
    assert (
        client.get(f"/api/actions/{proposal['proposal_id']}").json()["status"]
        == "needs_review"
    )


def test_calendar_update_uses_dedicated_calendar_and_etag(client, owner, monkeypatch):
    calls = []

    async def google(db, user_id, purpose, method, path, **kwargs):
        calls.append((method, path, kwargs))
        if method == "GET":
            return {"etag": "event-v1"}
        return {"id": "event123", "htmlLink": "https://calendar.google.com/test"}

    monkeypatch.setattr(connectors, "google_request", google)
    with SessionLocal() as db:
        account = grant(db, owner["id"], "calendar")
        connectors.save_service_settings(
            db, account, {"calendar_id": "dedicated-calendar"}
        )
        proposal = asyncio.run(
            connectors.propose(
                db,
                owner["id"],
                "calendar_update",
                {
                    "event_id": "event123",
                    "summary": "Interview",
                    "start": "2027-01-01T10:00:00+05:30",
                    "end": "2027-01-01T11:00:00+05:30",
                },
            )
        )
    result = client.post(f"/api/actions/{proposal['proposal_id']}/approve")
    assert result.status_code == 200, result.text
    assert calls[-1][0] == "PUT" and "dedicated-calendar" in calls[-1][1]
    assert calls[-1][2]["headers"] == {"If-Match": "event-v1"}
    assert "attendees" not in calls[-1][2]["json"]


def test_expired_write_proposal_never_calls_provider(client, owner, monkeypatch):
    async def forbidden(*args, **kwargs):
        raise AssertionError("No provider call expected")

    monkeypatch.setattr(connectors, "google_request", forbidden)
    with SessionLocal() as db:
        grant(db, owner["id"], "gmail_send")
        proposal = asyncio.run(
            connectors.propose(
                db,
                owner["id"],
                "gmail_send",
                {"recipients": ["a@example.com"], "subject": "Hello", "body": "Draft"},
            )
        )
        row = db.get(ActionProposal, proposal["proposal_id"])
        row.expires_at = datetime.now(timezone.utc) - timedelta(seconds=1)
        db.commit()
    assert (
        client.post(f"/api/actions/{proposal['proposal_id']}/approve").status_code
        == 410
    )


def test_github_diff_approval_commits_to_new_branch_only(client, owner, monkeypatch):
    import base64

    calls = []

    async def github(db, user_id, method, path, **kwargs):
        assert method == "GET"
        if path.endswith("contents/README.md"):
            return {
                "sha": "source-sha",
                "encoding": "base64",
                "content": base64.b64encode(b"Old readme\n").decode(),
                "size": 11,
            }
        return {"default_branch": "main"}

    async def mcp(db, user_id, name, args):
        calls.append((name, args))
        return "ok"

    monkeypatch.setattr(connectors, "github_request", github)
    monkeypatch.setattr(connectors, "github_mcp", mcp)
    with SessionLocal() as db:
        account = grant(db, owner["id"], "github")
        connectors.save_service_settings(db, account, {"repositories": ["sample/repo"]})
        proposal = asyncio.run(
            connectors.propose(
                db,
                owner["id"],
                "github_edit",
                {
                    "repository": "sample/repo",
                    "path": "README.md",
                    "content": "New readme\n",
                    "message": "Update readme",
                },
            )
        )
    assert not calls
    preview = client.get(f"/api/actions/{proposal['proposal_id']}").json()
    assert (
        "-Old readme" in preview["preview"]["diff"]
        and "+New readme" in preview["preview"]["diff"]
    )
    result = client.post(f"/api/actions/{proposal['proposal_id']}/approve")
    assert result.status_code == 200, result.text
    assert [call[0] for call in calls] == [
        "create_branch",
        "push_files",
        "create_pull_request",
    ]
    assert calls[1][1]["branch"].startswith("personalpilot/") and calls[2][1]["draft"]


def test_cloud_packaging_keeps_runtime_and_explicit_ocr_assets(tmp_path, monkeypatch):
    import build_assets

    site = tmp_path / "site-packages"
    (site / "rapidocr" / "models").mkdir(parents=True)
    (site / "sympy" / "core" / "tests").mkdir(parents=True)
    (site / "numpy" / "tests").mkdir(parents=True)
    for name in [
        "rapidocr/__init__.py",
        "rapidocr/default_models.yaml",
        "sympy/__init__.py",
        "numpy/__init__.py",
    ]:
        (site / name).write_text("runtime")
    (site / "rapidocr" / "models" / "default.onnx").write_bytes(b"unused default")
    (site / "sympy" / "core" / "tests" / "test.py").write_text("test data")
    explicit = tmp_path / "ocr_assets"
    explicit.mkdir()
    (explicit / "english.onnx.xz").write_bytes(b"explicit verified asset")
    monkeypatch.setattr(
        build_assets.rapidocr, "__file__", str(site / "rapidocr" / "__init__.py")
    )
    monkeypatch.delenv("VERCEL", raising=False)
    build_assets.prune_cloud_dependencies()
    assert (site / "numpy" / "tests").exists()
    monkeypatch.setenv("VERCEL", "1")
    build_assets.prune_cloud_dependencies()
    assert (
        not (site / "numpy" / "tests").exists()
        and not (site / "sympy" / "core" / "tests").exists()
    )
    assert not (site / "rapidocr" / "models" / "default.onnx").exists()
    assert (site / "rapidocr" / "default_models.yaml").read_text() == "runtime"
    assert (site / "sympy" / "__init__.py").read_text() == "runtime"
    assert (explicit / "english.onnx.xz").exists()


def test_protected_resume_requires_review_and_memory_is_not_silently_shared(
    client, owner
):
    from app.models import ResumeVersion
    from app.workspace_models import MemoryNote
    from app.services.tools import run_tool

    source = "Employee at Example Company; contact person@example.com"
    with SessionLocal() as db:
        db.add(
            ResumeVersion(
                user_id=owner["id"], label="Resume", content_text=source, is_active=True
            )
        )
        db.add(
            MemoryNote(user_id=owner["id"], content="Private note from Example Company")
        )
        db.commit()
        with pytest.raises(HTTPException) as failure:
            run_tool(db, owner["id"], "get_resume", {}, AliasRegistry())
        assert failure.value.status_code == 409
        standard, _ = run_tool(
            db, owner["id"], "get_resume", {}, AliasRegistry(), mask_pii=False
        )
        assert standard["text"] == source
        notes, _ = run_tool(db, owner["id"], "read_memory", {}, AliasRegistry())
        assert notes["notes"] == []
    doc = client.post(
        "/api/documents/text", json={"title": "Reviewed resume", "text": source}
    ).json()
    masked = "Employee at [COMPANY_1]; contact [EMAIL_1]"
    assert (
        client.post(
            f"/api/documents/{doc['id']}/approve", json={"masked_text": masked}
        ).status_code
        == 200
    )
    with SessionLocal() as db:
        result, _ = run_tool(db, owner["id"], "get_resume", {}, AliasRegistry())
        assert (
            "Example Company" not in result["text"]
            and "person@example.com" not in result["text"]
        )


def test_shared_contact_tool_resolves_alias_only_inside_python(client, owner):
    from app.services.tools import run_tool

    registry = AliasRegistry()
    email = registry.alias("EMAIL", "synthetic@example.com")
    with SessionLocal() as db:
        result, _ = run_tool(
            db, owner["id"], "validate_contact", {"email": email}, registry
        )
        assert result["email"] == email and result["format_valid"] is True
        assert "synthetic@example.com" not in json.dumps(result)
        with pytest.raises(ValueError):
            run_tool(
                db, owner["id"], "validate_contact", {"email": "[EMAIL_99]"}, registry
            )
        standard, _ = run_tool(
            db,
            owner["id"],
            "validate_contact",
            {"email": "synthetic@example.com"},
            AliasRegistry(),
            mask_pii=False,
        )
        assert (
            standard["email"] == "synthetic@example.com"
            and standard["format_valid"] is True
        )


def test_branded_and_legacy_origins_keep_google_callbacks_bound(
    client, owner, monkeypatch
):
    import httpx
    from urllib.parse import parse_qs, urlsplit
    from app.core.config import settings
    from app.routers import drive

    monkeypatch.setattr(settings, "frontend_url", "https://personalpilot-hv.vercel.app")
    monkeypatch.setattr(settings, "frontend_aliases", "http://localhost:3000")
    monkeypatch.setattr(settings, "google_client_id", "test-client")
    monkeypatch.setattr(settings, "google_client_secret", "test-secret")
    legacy = {"X-Workspace-Origin": "http://localhost:3000"}
    params = parse_qs(
        urlsplit(
            client.get("/api/drive/connect", headers=legacy).json()["authorization_url"]
        ).query
    )
    assert params["redirect_uri"] == ["http://localhost:3000/api/drive/callback"]
    current = client.get(
        "/api/auth/google/signin",
        headers={"X-Workspace-Origin": "https://personalpilot-hv.vercel.app"},
        follow_redirects=False,
    )
    assert parse_qs(urlsplit(current.headers["location"]).query)["redirect_uri"] == [
        "https://personalpilot-hv.vercel.app/api/drive/callback"
    ]
    malicious = client.get(
        "/api/auth/google/signin",
        headers={"X-Workspace-Origin": "https://evil.example"},
        follow_redirects=False,
    )
    assert "evil.example" not in malicious.headers["location"]

    def transport(request):
        if request.url.host == "oauth2.googleapis.com":
            assert parse_qs(request.content.decode())["redirect_uri"] == [
                "http://localhost:3000/api/drive/callback"
            ]
            return httpx.Response(
                200,
                json={
                    "access_token": "token",
                    "refresh_token": "refresh",
                    "scope": "openid email https://www.googleapis.com/auth/drive.file",
                },
            )
        return httpx.Response(200, json={"email": "synthetic@example.com"})

    original = httpx.AsyncClient
    monkeypatch.setattr(
        drive.httpx,
        "AsyncClient",
        lambda **kwargs: original(transport=httpx.MockTransport(transport), **kwargs),
    )
    callback = client.get(
        "/api/drive/callback",
        params={"state": params["state"][0], "code": "test-code"},
        headers=legacy,
        follow_redirects=False,
    )
    assert (
        callback.status_code == 307
        and callback.headers["location"]
        == "http://localhost:3000/settings?google=connected"
    )
    assert (
        client.post(
            "/api/collections",
            json={"name": "New branded origin"},
            headers={"Origin": "https://personalpilot-hv.vercel.app"},
        ).status_code
        == 201
    )
    assert (
        client.post(
            "/api/collections",
            json={"name": "Blocked"},
            headers={"Origin": "https://evil.example"},
        ).status_code
        == 403
    )
