import asyncio
import hashlib
import json
from datetime import datetime, timezone

import pytest
from app.db import SessionLocal
from app.models import User, GoogleCredential, Application, ApplicationEvent
from app.core.crypto import encrypt
from app.core.security import create_access_token
from app.services.privacy import (
    AliasRegistry,
    validate_masked_source,
    render_private_excerpt,
)
from app.services.rag import chunk_text
from app.workspace_models import LLMConfiguration, InboxCandidate, DocumentChunk


def test_public_signup_and_existing_account_owner_setup(client):
    signup = client.post(
        "/api/auth/signup",
        json={"email": "first@example.com", "password": "normal-pass"},
    )
    assert signup.status_code == 201
    assert signup.json()["role"] == "user"
    account_id = signup.json()["id"]
    setup = {
        "email": "first@example.com",
        "password": "normal-pass",
        "setup_token": "incorrect",
    }
    assert client.post("/api/auth/bootstrap", json=setup).status_code == 403
    setup.update(setup_token="test-bootstrap", password="incorrect-pass")
    assert client.post("/api/auth/bootstrap", json=setup).status_code == 403
    with SessionLocal() as db:
        assert db.get(User, account_id).role == "user"
    setup["password"] = "normal-pass"
    promoted = client.post("/api/auth/bootstrap", json=setup)
    assert promoted.status_code == 200
    assert promoted.json()["id"] == account_id
    assert promoted.json()["role"] == "superadmin"
    assert client.post("/api/auth/bootstrap", json=setup).status_code == 409
    assert client.get("/api/auth/setup-status").json()["needs_setup"] is False


def test_new_owner_still_requires_long_password(client):
    setup = {
        "email": "new@example.com",
        "password": "short-pass",
        "setup_token": "test-bootstrap",
    }
    assert client.post("/api/auth/bootstrap", json=setup).status_code == 422
    assert client.get("/api/auth/setup-status").json()["needs_setup"] is True


def test_authorization_and_owner_once(client, owner):
    assert (
        client.post(
            "/api/auth/bootstrap",
            json={
                "email": "other@example.com",
                "password": "testing-passphrase-123",
                "setup_token": "test-bootstrap",
            },
        ).status_code
        == 409
    )
    assert (
        client.post(
            "/api/auth/signup",
            json={"email": "normal@example.com", "password": "testing-passphrase-123"},
        ).status_code
        == 201
    )
    assert (
        client.get(
            "/api/settings/integrations", headers={"X-User-Role": "superadmin"}
        ).status_code
        == 403
    )
    client.cookies.clear()
    assert (
        client.get(
            "/api/documents",
            headers={"X-User-Id": owner["id"], "X-User-Role": "superadmin"},
        ).status_code
        == 401
    )
    assert (
        client.post(
            "/api/auth/login",
            json={"email": "normal@example.com", "password": "testing-passphrase-123"},
            headers={"Origin": "https://evil.example"},
        ).status_code
        == 403
    )


def test_document_isolation_and_review(client, owner, monkeypatch):
    source = "Contact Maya Patel at maya@example.com. Retention is 45 days."
    row = client.post(
        "/api/documents/text", json={"title": "Policy", "text": source}
    ).json()
    detail = client.get("/api/documents/" + row["id"]).json()
    assert "maya@example.com" not in detail["masked_text"]
    assert (
        client.post(
            f"/api/documents/{row['id']}/approve",
            json={"masked_text": detail["masked_text"], "known_names": ["Maya Patel"]},
        ).status_code
        == 200
    )
    from app.services import rag

    monkeypatch.setattr(
        rag, "embed", lambda texts, query=False: [[1.0, 0.0] for _ in texts]
    )
    assert client.post(f"/api/documents/{row['id']}/index").status_code == 200
    matches = client.post("/api/documents/search", json={"query": "retention"}).json()[
        "results"
    ]
    assert matches[0]["document_id"] == row["id"]
    client.post(
        "/api/auth/signup",
        json={"email": "other@example.com", "password": "testing-passphrase-123"},
    )
    assert client.get("/api/documents/" + row["id"]).status_code == 404
    assert (
        client.post(
            "/api/documents/search",
            json={"query": "retention", "document_ids": [row["id"]]},
        ).json()["results"]
        == []
    )


def test_span_alignment_and_chunk_boundaries():
    original = "Maya Patel uses maya@example.com. Maya Patel owns the document."
    masked, mapping = validate_masked_source(
        original,
        "Maya Patel uses [EMAIL_1]. [PERSON_NAME_1] owns the document.",
        ["Maya Patel"],
    )
    assert "Maya Patel" not in masked
    registry = AliasRegistry()
    excerpt = render_private_excerpt(original, mapping, 2, 8, registry)
    assert excerpt == "[PERSON_NAME_1]"
    assert registry.restore(excerpt) == "Maya Patel"
    with pytest.raises(ValueError):
        registry.restore("[PERSON_NAME_99]")
    with pytest.raises(ValueError):
        validate_masked_source(
            "a@example.com and b@example.com", "[EMAIL_1] and [EMAIL_1]"
        )
    with pytest.raises(ValueError):
        validate_masked_source("The policy is 45 days", "The policy is 30 days")
    pieces = chunk_text("abc " * 1000)
    assert pieces[0][0] == 0 and pieces[-1][1] == 4000
    assert all(a[1] > b[0] for a, b in zip(pieces, pieces[1:]))


@pytest.mark.parametrize("use_application", [False, True])
def test_followup_trace_keeps_field_aliases_and_record_references_distinct(
    client, owner, monkeypatch, use_application
):
    from types import SimpleNamespace
    from app.services import llm

    application_id = None
    if use_application:
        with SessionLocal() as db:
            application = Application(
                user_id=owner["id"], company="Example Company",
                role="Data Analyst", status="applied",
            )
            db.add(application)
            db.commit()
            application_id = application.id
    captured = []

    async def chat(db, messages, tools=None, config_id=None, role=None):
        captured.append(json.loads(json.dumps(messages)))
        config = SimpleNamespace(id="tested-config", model="test-model")
        if tools:
            context = json.loads(messages[1]["content"])
            return {
                "role": "assistant", "content": None,
                "tool_calls": [{
                    "id": "followup-call", "type": "function",
                    "function": {
                        "name": "prepare_application_followup",
                        "arguments": json.dumps({
                            "contact_ref": context["contact_ref"],
                            "application_ref": context["application"]["reference"],
                        }),
                    },
                }],
            }, config
        return {"content": "Subject: Update\nDear [PERSON_NAME_1], may I ask for an application update?"}, config

    monkeypatch.setattr(llm, "chat", chat)
    result = client.post("/api/privacy/contact-demo", json={
        "name": "Maya Patel", "email": "maya@example.com", "company": "Example Company",
        "application_id": application_id,
    })
    assert result.status_code == 200, result.text
    data = result.json()
    assert data["masked_record"]["name"] == "[PERSON_NAME_1]"
    assert data["tool_arguments"] == {
        "contact_ref": "[CONTACT_1]", "application_ref": "[APPLICATION_1]",
    }
    assert data["tool_result"]["contact"] == data["masked_record"]
    assert data["tool_result"]["application"]["reference"] == "[APPLICATION_1]"
    assert data["application_summary"]["is_sample"] is not use_application
    assert data["application_summary"]["company"] == "Example Company"
    assert "Dear Maya Patel" in data["answer"]
    assert "Maya Patel" not in json.dumps(captured)
    assert "maya@example.com" not in json.dumps(captured)


def test_untested_model_blocked_and_backup(client, owner, monkeypatch):
    from app.services import llm
    from fastapi import HTTPException

    body = {
        "provider": "fireworks",
        "api_key": "fake-key",
        "name": "primary",
        "model": "test/model",
    }
    first = client.post("/api/settings/llm", json=body).json()
    assert (
        client.post(
            f"/api/settings/llm/{first['id']}/activate", json={"mode": "primary"}
        ).status_code
        == 409
    )
    with SessionLocal() as db:
        row = db.get(LLMConfiguration, first["id"])
        row.tested_at, row.tool_test_passed, row.is_primary = (
            datetime.now(timezone.utc),
            True,
            True,
        )
        backup = LLMConfiguration(
            name="backup",
            model="backup/model",
            provider="fireworks",
            encrypted_key=encrypt("fake-backup"),
            key_fingerprint="x",
            tested_at=datetime.now(timezone.utc),
            tool_test_passed=True,
            backup_priority=1,
        )
        db.add(backup)
        db.commit()

    async def mock_send(provider, key, model, messages, tools=None, *args, **kwargs):
        if model == "test/model":
            raise HTTPException(502, "Selected model is unavailable")
        return {"role": "assistant", "content": "Backup answer"}

    monkeypatch.setattr(llm, "send", mock_send)
    response = client.post(
        "/api/agents/ask", json={"message": "Help plan my applications"}
    )
    assert response.status_code == 200, response.text
    assert response.json()["model"] == "backup/model"


def test_inbox_dedup_review_and_ownership(client, owner, monkeypatch):
    from app.routers import inbox

    with SessionLocal() as db:
        db.add(
            GoogleCredential(
                user_id=owner["id"], encrypted_refresh_token=encrypt("fake")
            )
        )
        db.commit()

    async def token(*args):
        return "fake"

    async def messages(*args):
        return [
            {
                "message_id": "m1",
                "subject": "Thank you for applying",
                "sender": "Acme",
                "date": "today",
                "snippet": "Application received",
            }
        ]

    monkeypatch.setattr(inbox, "access_token", token)
    monkeypatch.setattr(inbox, "fetch_messages", messages)
    assert client.post("/api/applications/sync-inbox").json()["new_candidates"] == 1
    candidate = client.get("/api/applications/inbox-candidates").json()[0]
    assert candidate["proposed_status"] == "applied"
    payload = {
        "action": "approve",
        "company": "Acme",
        "role": "Engineer",
        "status": "applied",
    }
    assert (
        client.post(
            f"/api/applications/inbox-candidates/{candidate['id']}/review", json=payload
        ).status_code
        == 200
    )
    assert client.post(
        f"/api/applications/inbox-candidates/{candidate['id']}/review", json=payload
    ).json()["already_reviewed"]
    assert len(client.get("/api/applications").json()) == 1
    with SessionLocal() as db:
        assert db.query(ApplicationEvent).count() == 1
    client.post(
        "/api/auth/signup",
        json={"email": "other@example.com", "password": "testing-passphrase-123"},
    )
    assert (
        client.post(
            f"/api/applications/inbox-candidates/{candidate['id']}/review", json=payload
        ).status_code
        == 404
    )


def test_mcp_protocol_and_revocation(client, owner):
    assert client.post("/api/mcp/", json={}).status_code == 401
    key = client.post("/api/mcp-keys").json()
    headers = {
        "Authorization": "Bearer " + key["token"],
        "Accept": "application/json, text/event-stream",
    }
    initialize = client.post(
        "/api/mcp/",
        headers=headers,
        json={
            "jsonrpc": "2.0",
            "id": 1,
            "method": "initialize",
            "params": {
                "protocolVersion": "2025-03-26",
                "capabilities": {},
                "clientInfo": {"name": "test", "version": "1"},
            },
        },
    )
    assert initialize.status_code == 200, initialize.text
    listing = client.post(
        "/api/mcp/",
        headers=headers,
        json={"jsonrpc": "2.0", "id": 2, "method": "tools/list", "params": {}},
    )
    assert {t["name"] for t in listing.json()["result"]["tools"]} == {
        "search_documents",
        "search_jobs",
    }
    call = client.post(
        "/api/mcp/",
        headers=headers,
        json={
            "jsonrpc": "2.0",
            "id": 3,
            "method": "tools/call",
            "params": {"name": "search_jobs", "arguments": {"query": "Python"}},
        },
    )
    assert call.status_code == 200 and not call.json()["result"].get("isError"), (
        call.text
    )
    client.delete("/api/mcp-keys/" + key["id"])
    assert client.post("/api/mcp/", headers=headers, json={}).status_code == 401


def test_masker_http_failure_uses_authenticated_local_only(client, owner, monkeypatch):
    import httpx
    from app.services import masking
    from app.core.config import settings
    from app.routers.settings import write_setting
    from fastapi import HTTPException

    monkeypatch.setattr(settings, "masking_provider", "http")
    monkeypatch.setattr(settings, "masking_api_url", "https://model.example/mask")
    monkeypatch.setattr(settings, "masking_api_token", "cloud-test-token")
    called = []

    def transport(request):
        called.append(str(request.url))
        if request.url.host == "model.example":
            assert request.headers["authorization"] == "Bearer cloud-test-token"
            return httpx.Response(503)
        assert request.url.host == "laptop.trycloudflare.com"
        assert request.headers["authorization"] == "Bearer laptop-test-token"
        return httpx.Response(200, json={"masked_text": "Contact [EMAIL_1]."})

    original = httpx.AsyncClient
    monkeypatch.setattr(
        masking.httpx,
        "AsyncClient",
        lambda **kw: original(transport=httpx.MockTransport(transport), **kw),
    )
    with SessionLocal() as db:
        write_setting(
            db,
            "integrations",
            {
                "local_fallback_enabled": True,
                "local_masker_url": "https://laptop.trycloudflare.com",
                "encrypted_local_token": encrypt("laptop-test-token"),
            },
        )
        result, provider = asyncio.run(
            masking.mask_text(db, "Contact demo@example.com.")
        )
        assert provider == "laptop" and result == "Contact [EMAIL_1]."
        write_setting(db, "integrations", {"local_fallback_enabled": False})
        with pytest.raises(HTTPException) as error:
            asyncio.run(masking.mask_text(db, "Contact demo@example.com."))
        assert (
            error.value.status_code == 503
            and "start-personalpilot.bat" in error.value.detail
        )
    assert called == [
        "https://model.example/mask",
        "https://laptop.trycloudflare.com/mask",
        "https://model.example/mask",
    ]


def test_signed_laptop_registration(client, owner, monkeypatch):
    import hmac, time, httpx
    from app.core.config import settings
    from app.routers import bridge

    monkeypatch.setattr(settings, "local_pairing_key", "scoped-pair-key")
    monkeypatch.setattr(settings, "local_masker_token", "local-test-token")
    timestamp = int(time.time())
    url = "https://laptop.trycloudflare.com"
    signature = hmac.new(
        b"scoped-pair-key", f"{timestamp}\n{url}".encode(), hashlib.sha256
    ).hexdigest()
    assert (
        client.post(
            "/api/model-bridge/register",
            json={"url": url, "timestamp": timestamp, "signature": "wrong"},
        ).status_code
        == 401
    )
    original = httpx.AsyncClient

    def transport(request):
        assert request.headers["authorization"] == "Bearer local-test-token"
        return httpx.Response(
            200, json={"device": "local-masker", "weights_available": True}
        )

    monkeypatch.setattr(
        bridge.httpx,
        "AsyncClient",
        lambda **kw: original(transport=httpx.MockTransport(transport), **kw),
    )
    result = client.post(
        "/api/model-bridge/register",
        json={"url": url, "timestamp": timestamp, "signature": signature},
    )
    assert result.status_code == 200 and result.json()["mode"] == "fallback_only"
    from app.routers.settings import saved_setting
    from app.core.crypto import decrypt

    with SessionLocal() as db:
        config = saved_setting(db, "integrations")
        assert config["local_masker_url"] == url and config["local_fallback_enabled"]
        assert decrypt(config["encrypted_local_token"]) == "local-test-token"


def test_google_oauth_state_and_drive_only_grant(client, owner, monkeypatch):
    import httpx
    from urllib.parse import urlsplit, parse_qs
    from app.routers import drive
    from app.core.config import settings
    from app.workspace_models import DriveCredential

    monkeypatch.setattr(settings, "google_client_id", "test-client")
    monkeypatch.setattr(settings, "google_client_secret", "test-secret")
    response = client.get("/api/drive/connect")
    params = parse_qs(urlsplit(response.json()["authorization_url"]).query)
    assert "drive.file" in params["scope"][0] and "gmail" not in params["scope"][0]
    assert params["code_challenge_method"] == ["S256"]

    def transport(request):
        if request.url.host == "oauth2.googleapis.com":
            return httpx.Response(
                200,
                json={
                    "access_token": "drive-only",
                    "refresh_token": "refresh-only",
                    "expires_in": 3600,
                    "scope": "openid email https://www.googleapis.com/auth/drive.file",
                },
            )
        return httpx.Response(200, json={"email": "demo@example.com"})

    original = httpx.AsyncClient
    monkeypatch.setattr(
        drive.httpx,
        "AsyncClient",
        lambda **kw: original(transport=httpx.MockTransport(transport), **kw),
    )
    callback = "/api/drive/callback?code=one-use-code&state=" + params["state"][0]
    result = client.get(callback, follow_redirects=False)
    assert (
        result.status_code == 307
        and "/settings?google=connected" in result.headers["location"]
    )
    assert client.get(callback, follow_redirects=False).status_code == 400
    with SessionLocal() as db:
        assert (
            db.query(DriveCredential).count() == 1
            and db.query(GoogleCredential).count() == 0
        )


def test_daily_budget_is_persistent(client, owner):
    from app.core.usage import reserve
    from fastapi import HTTPException

    reserve(owner["id"], "test budget", 1)
    with pytest.raises(HTTPException) as error:
        reserve(owner["id"], "test budget", 1)
    assert error.value.status_code == 429


def test_followup_commit_is_scoped_and_idempotent(client, owner):
    from app.workspace_models import FollowupProposal

    with SessionLocal() as db:
        application = Application(
            user_id=owner["id"], company="Example", status="applied"
        )
        db.add(application)
        db.flush()
        row = FollowupProposal(
            user_id=owner["id"],
            application_id=application.id,
            encrypted_payload=encrypt(
                json.dumps(
                    {
                        "recipient": "demo@example.com",
                        "text": "Subject: Follow up\nPlease share an update.",
                    }
                )
            ),
        )
        db.add(row)
        db.commit()
        proposal_id = row.id
    path = "/api/privacy/proposals/" + proposal_id + "/commit"
    first = client.post(path).json()
    assert first["saved"] and not first["sent"] and not first["already_saved"]
    assert client.post(path).json()["already_saved"]
    with SessionLocal() as db:
        assert db.query(ApplicationEvent).count() == 1
        assert db.query(Application).first().status == "applied"
    client.post(
        "/api/auth/signup",
        json={"email": "other@example.com", "password": "testing-passphrase-123"},
    )
    assert client.post(path).status_code == 404
    assert client.get("/api/privacy/proposals").json() == []
