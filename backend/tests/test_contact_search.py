import asyncio
import json
from datetime import datetime, timedelta, timezone

import pytest
from fastapi import HTTPException

from app.core.crypto import encrypt
from app.db import SessionLocal
from app.services import contact_search
from app.workspace_models import AppSetting, ServiceCredential


def grant(db, uid):
    row = ServiceCredential(user_id=uid, service="contacts", google_email="fixture@example.com", encrypted_refresh_token=encrypt("fixture-refresh"))
    db.add(row)
    db.commit()
    return row


def fixture_body():
    return {"connections": [
        {"names": [{"displayName": "Phone Only"}]},
        {"names": [{"displayName": "Maya Patel"}], "emailAddresses": [{"value": "maya@example.com"}]},
        {"names": [{"displayName": "Duplicate"}], "emailAddresses": [{"value": "MAYA@example.com"}]},
    ]}


def test_name_and_email_matching_use_encrypted_bounded_cache(client, owner, monkeypatch):
    calls = []

    async def provider(*args, **kwargs):
        calls.append(kwargs["params"])
        return fixture_body()

    monkeypatch.setattr(contact_search, "google_request", provider)
    with SessionLocal() as db:
        grant(db, owner["id"])
        found = asyncio.run(contact_search.search_contacts(db, owner["id"], "mAyA pAt"))
        assert found["contacts"] == [{"name": "Maya Patel", "email": "maya@example.com"}]
        assert asyncio.run(contact_search.search_contacts(db, owner["id"], "maya@example"))["contacts"] == found["contacts"]
        row = db.get(AppSetting, "contacts-cache:user:" + owner["id"])
        assert "maya@example.com" not in json.dumps(row.payload) and "Maya Patel" not in json.dumps(row.payload)
    assert len(calls) == 1 and calls[0]["pageSize"] == 1000


def test_contact_cache_cannot_be_used_by_another_account(client, owner, monkeypatch):
    async def provider(*args, **kwargs):
        return fixture_body()

    monkeypatch.setattr(contact_search, "google_request", provider)
    with SessionLocal() as db:
        grant(db, owner["id"])
        asyncio.run(contact_search.search_contacts(db, owner["id"], "Maya"))
    other = client.post("/api/auth/signup", json={"email": "contact-other@example.com", "password": "testing-password"}).json()
    with SessionLocal() as db:
        with pytest.raises(HTTPException) as error:
            asyncio.run(contact_search.search_contacts(db, other["id"], "Maya"))
        assert error.value.status_code == 409


def test_expiry_and_reconnect_refresh_the_cache(client, owner, monkeypatch):
    calls = []

    async def provider(*args, **kwargs):
        calls.append(1)
        return fixture_body()

    monkeypatch.setattr(contact_search, "google_request", provider)
    with SessionLocal() as db:
        account = grant(db, owner["id"])
        asyncio.run(contact_search.search_contacts(db, owner["id"], "Maya"))
        cached = db.get(AppSetting, "contacts-cache:user:" + owner["id"])
        cached.payload = {**cached.payload, "expires_at": (datetime.now(timezone.utc) - timedelta(seconds=1)).isoformat()}
        db.commit()
        asyncio.run(contact_search.search_contacts(db, owner["id"], "Maya"))
        account.encrypted_refresh_token = encrypt("reconnected-fixture")
        db.commit()
        asyncio.run(contact_search.search_contacts(db, owner["id"], "Maya"))
    assert len(calls) == 3


def test_disconnect_purges_contact_cache_and_rejects_more_searches(client, owner, monkeypatch):
    async def provider(*args, **kwargs):
        return fixture_body()

    monkeypatch.setattr(contact_search, "google_request", provider)
    with SessionLocal() as db:
        grant(db, owner["id"])
    assert client.get("/api/contacts/search?q=Maya").json()["contacts"]
    assert client.delete("/api/connectors/gmail_bundle").status_code == 200
    with SessionLocal() as db:
        assert db.get(AppSetting, "contacts-cache:user:" + owner["id"]) is None
    assert client.get("/api/contacts/search?q=Maya").status_code == 409


def test_corrupt_optional_cache_is_refetched_without_exposing_values(client, owner, monkeypatch):
    async def provider(*args, **kwargs):
        return fixture_body()

    monkeypatch.setattr(contact_search, "google_request", provider)
    with SessionLocal() as db:
        grant(db, owner["id"])
        asyncio.run(contact_search.search_contacts(db, owner["id"], "Maya"))
        row = db.get(AppSetting, "contacts-cache:user:" + owner["id"])
        row.payload = {**row.payload, "encrypted_contacts": "corrupt-fixture"}
        db.commit()
        assert asyncio.run(contact_search.search_contacts(db, owner["id"], "Maya"))["contacts"]


def test_disconnect_during_provider_fetch_cannot_recreate_the_cache(client, owner, monkeypatch):
    async def provider(db, user_id, *args, **kwargs):
        account = db.query(ServiceCredential).filter_by(user_id=user_id, service="contacts").one()
        db.delete(account)
        db.commit()
        return fixture_body()

    monkeypatch.setattr(contact_search, "google_request", provider)
    with SessionLocal() as db:
        grant(db, owner["id"])
        with pytest.raises(HTTPException) as error:
            asyncio.run(contact_search.search_contacts(db, owner["id"], "Maya"))
        assert error.value.status_code == 409
        assert db.get(AppSetting, "contacts-cache:user:" + owner["id"]) is None
