import asyncio
from types import SimpleNamespace

import pytest
from fastapi import HTTPException
from pydantic import ValidationError

from app.services import connectors as c
from app.core.crypto import decrypt, encrypt
from app.db import SessionLocal
from app.workspace_models import ActionProposal


def test_file_names_resolve_metadata_only_and_keep_id_compatibility(monkeypatch):
    calls = []

    async def google(db, uid, purpose, method, path, **kwargs):
        calls.append((uid, purpose, method, path, kwargs))
        return {"files": [{"id": "allowed_doc_123", "name": "Demo · policy"}]}

    monkeypatch.setattr(c, "google_request", google)
    result = asyncio.run(c.resolve_file_target(None, "owner", {"file_name": "Demo policy", "text": "Reviewed"}, "application/vnd.google-apps.document"))
    assert result == {"file_id": "allowed_doc_123", "text": "Reviewed"}
    assert calls[0][:4] == ("owner", "drive", "GET", "drive/v3/files")
    assert calls[0][4]["params"]["fields"] == "files(id,name,mimeType),nextPageToken"
    assert asyncio.run(c.resolve_file_target(None, "owner", {"file_id": "allowed_doc_123"}, "mime")) == {"file_id": "allowed_doc_123"}
    assert len(calls) == 1, "known IDs need no lookup"


@pytest.mark.parametrize("body", [{"files": []}, {"files": [{"id": "one", "name": "Demo policy"}, {"id": "two", "name": "Demo policy"}]}, {"files": [{"id": "one", "name": "Demo policy"}], "nextPageToken": "more"}])
def test_name_lookup_never_guesses_missing_ambiguous_or_truncated_results(monkeypatch, body):
    async def google(*args, **kwargs):
        return body
    monkeypatch.setattr(c, "google_request", google)
    with pytest.raises(HTTPException) as error:
        asyncio.run(c.resolve_file_target(None, "owner", {"file_name": "Demo policy"}, "mime"))
    assert error.value.status_code == 409


def test_targets_require_exactly_one_identifier_and_query_terms_are_safe(monkeypatch):
    with pytest.raises(ValidationError):
        c.DocumentEdit(text="hello")
    with pytest.raises(ValidationError):
        c.DocumentEdit(file_id="valid_file_id", file_name="Other file", text="hello")
    with pytest.raises(ValidationError):
        c.CalendarUpdate(summary="Review", start="2027-01-01T10:00:00Z", end="2027-01-01T10:15:00Z")
    queries = []
    async def google(*args, **kwargs):
        queries.append(kwargs["params"]["q"])
        return {"files": [{"id": "valid_file_id", "name": "Sam's policy"}]}
    monkeypatch.setattr(c, "google_request", google)
    asyncio.run(c.resolve_file_target(None, "owner", {"file_name": "Sam's policy"}, "mime"))
    assert "name contains 'Sam'" in queries[0] and "name contains 'policy'" in queries[0]


def test_short_repository_names_stay_inside_the_enabled_allowlist(monkeypatch):
    monkeypatch.setattr(c, "github_credential", lambda *args: SimpleNamespace())
    monkeypatch.setattr(c, "service_settings", lambda row: {"repositories": ["Owner/Portfolio"]})
    assert c.repository_access(None, "user", "portfolio") == ["Owner", "Portfolio"]
    with pytest.raises(HTTPException) as error:
        c.repository_access(None, "user", "Unselected/Other")
    assert error.value.status_code == 403
    monkeypatch.setattr(c, "service_settings", lambda row: {"repositories": ["Owner/Portfolio", "Other/Portfolio"]})
    with pytest.raises(HTTPException) as error:
        c.repository_access(None, "user", "Portfolio")
    assert error.value.status_code == 409


def test_distinctive_filename_words_require_a_unique_accessible_match(monkeypatch):
    async def google(*args, **kwargs):
        return {"files": [{"id": "chosen_file_123", "name": "PersonalPilot interview demo policy"}]}
    monkeypatch.setattr(c, "google_request", google)
    result = asyncio.run(c.resolve_file_target(None, "owner", {"file_name": "Demo policy"}, "mime"))
    assert result["file_id"] == "chosen_file_123"


@pytest.mark.parametrize("operation", ["docs_edit", "sheets_edit", "calendar_update"])
def test_name_based_writes_prepare_reviewed_targets_without_executing(client, owner, monkeypatch, operation):
    account = SimpleNamespace(google_email="fixture@example.com", encrypted_settings=encrypt('{"calendar_id":"app-calendar"}'))
    monkeypatch.setattr(c, "credential", lambda *args: account)
    calls = []
    async def google(db, uid, purpose, method, path, **kwargs):
        assert uid == owner["id"] and method == "GET", "resolving a name may only read"
        calls.append(path)
        if path == "drive/v3/files":
            return {"files": [{"id": "resolved_file_123", "name": "Demo policy"}]}
        if path.startswith("docs/"):
            return {"revisionId": "r1", "title": "Demo policy", "body": {"content": [{"endIndex": 2}]}}
        if path.startswith("sheets/"):
            return {"values": [["old"]]}
        if path.endswith("/events"):
            return {"items": [{"id": "event12345", "summary": "Demo Review"}]}
        return {"etag": "original-event-etag"}
    monkeypatch.setattr(c, "google_request", google)
    arguments = {"file_name": "Demo policy", "text": "Reviewed"} if operation == "docs_edit" else {"file_name": "Demo policy", "range": "A1:B2", "values": [["Policy", "Days"], ["Retention", "63"]]} if operation == "sheets_edit" else {"event_name": "Demo Review", "summary": "Demo Review", "start": "2027-01-01T10:00:00Z", "end": "2027-01-01T10:15:00Z"}
    with SessionLocal() as db:
        result = asyncio.run(c.propose(db, owner["id"], operation, arguments))
        row = db.get(ActionProposal, result["proposal_id"])
        assert row.status == "pending" and row.encrypted_result is None
        data = __import__("json").loads(decrypt(row.encrypted_payload))
        assert data["event_id" if operation == "calendar_update" else "file_id"] == ("event12345" if operation == "calendar_update" else "resolved_file_123")
        assert "file_name" not in data and "event_name" not in data
    assert len(calls) == 2


def test_protected_filename_alias_is_resolved_only_inside_trusted_python(client, owner, monkeypatch):
    from app.services.connector_tools import run_connector
    from app.services.privacy import AliasRegistry
    import json

    monkeypatch.setattr(c, "credential", lambda *args: SimpleNamespace(google_email="fixture@example.com"))
    monkeypatch.setattr("app.services.connector_tools.credential", lambda *args: SimpleNamespace(google_email="fixture@example.com"))
    async def google(db, uid, purpose, method, path, **kwargs):
        assert uid == owner["id"] and method == "GET"
        if path == "drive/v3/files":
            return {"files": [{"id": "resolved_file_123", "name": "Private policy"}]}
        return {"revisionId": "r1", "title": "Private policy"}
    monkeypatch.setattr(c, "google_request", google)
    registry = AliasRegistry()
    name = registry.alias("COMPANY_NAME", "Private policy")
    with SessionLocal() as db:
        result, _ = asyncio.run(run_connector(db, owner["id"], "propose_docs_edit", {"file_name": name, "text": "Reviewed"}, registry, True))
        assert "Private policy" not in json.dumps(result), "the resolver must not send fresh file metadata to reasoning"
        row = db.get(ActionProposal, result["proposal_id"])
        assert json.loads(decrypt(row.encrypted_payload))["file_id"] == "resolved_file_123"
        assert row.status == "pending"
