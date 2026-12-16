"""Expiring GitHub credentials renew before REST/MCP actions, without replaying writes."""

import asyncio
import json
from datetime import datetime, timedelta, timezone
from urllib.parse import parse_qs, urlsplit

import httpx
import pytest
from fastapi import HTTPException

from app.core.config import settings
from app.core.crypto import decrypt, encrypt
from app.db import SessionLocal
from app.services import connectors
from app.workspace_models import ServiceCredential


@pytest.fixture(autouse=True)
def configured_github(monkeypatch):
    monkeypatch.setattr(settings, "github_client_id", "synthetic-github-client")
    monkeypatch.setattr(settings, "github_client_secret", "synthetic-github-secret")


def mock_http(monkeypatch, transport):
    original = httpx.AsyncClient
    monkeypatch.setattr(
        connectors.httpx,
        "AsyncClient",
        lambda **kwargs: original(transport=httpx.MockTransport(transport), **kwargs),
    )


def seed(user_id, *, refresh="old-refresh", expires=True):
    with SessionLocal() as db:
        row = ServiceCredential(
            user_id=user_id,
            service="github",
            google_email="synthetic-owner",
            encrypted_access_token=encrypt("old-access"),
            encrypted_refresh_token=encrypt(refresh) if refresh else "",
            access_token_expires_at=datetime.now(timezone.utc) - timedelta(minutes=1)
            if expires
            else None,
            scopes="repo read:user",
            encrypted_settings=encrypt(
                json.dumps({"repositories": ["synthetic/repo"]})
            ),
        )
        db.add(row)
        db.commit()
        return row.id


def test_oauth_callback_saves_expiry_and_refresh_encrypted(client, owner, monkeypatch):
    auth = client.get("/api/github/connect")
    assert auth.status_code == 200
    state = parse_qs(urlsplit(auth.json()["authorization_url"]).query)["state"][0]

    def transport(request):
        if request.url.host == "github.com":
            return httpx.Response(
                200,
                json={
                    "access_token": "new-access",
                    "refresh_token": "new-refresh",
                    "expires_in": 28800,
                    "scope": "repo read:user",
                },
            )
        assert request.url == "https://api.github.com/user"
        return httpx.Response(200, json={"login": "synthetic-owner"})

    mock_http(monkeypatch, transport)
    response = client.get(
        "/api/github/callback",
        params={"state": state, "code": "synthetic-code"},
        follow_redirects=False,
    )
    assert response.status_code == 307
    with SessionLocal() as db:
        row = connectors.github_credential(db, owner["id"])
        assert decrypt(row.encrypted_refresh_token) == "new-refresh"
        assert decrypt(row.encrypted_access_token) == "new-access"
        assert connectors.utc(row.access_token_expires_at) > datetime.now(
            timezone.utc
        ) + timedelta(hours=7)
        assert "new-refresh" not in row.encrypted_refresh_token
    assert (
        client.get(
            "/api/github/callback", params={"state": state, "code": "synthetic-code"}
        ).status_code
        == 400
    )


def test_expired_token_rotates_before_rest_call_and_keeps_repository_selection(
    client, owner, monkeypatch
):
    seed(owner["id"])
    refreshes = []

    def transport(request):
        if request.url.host == "github.com":
            fields = parse_qs(request.content.decode())
            assert fields["grant_type"] == ["refresh_token"]
            assert fields["refresh_token"] == ["old-refresh"]
            refreshes.append(request.url)
            return httpx.Response(
                200,
                json={
                    "access_token": "rotated-access",
                    "refresh_token": "rotated-refresh",
                    "expires_in": 28800,
                },
            )
        assert request.headers["authorization"] == "Bearer rotated-access"
        return httpx.Response(200, json=[])

    mock_http(monkeypatch, transport)
    with SessionLocal() as db:
        assert (
            asyncio.run(connectors.github_request(db, owner["id"], "GET", "user/repos"))
            == []
        )
        assert (
            asyncio.run(connectors.github_request(db, owner["id"], "GET", "user/repos"))
            == []
        )
        row = connectors.github_credential(db, owner["id"])
        assert decrypt(row.encrypted_refresh_token) == "rotated-refresh"
        assert connectors.service_settings(row) == {"repositories": ["synthetic/repo"]}
        assert row.google_email == "synthetic-owner"
    assert len(refreshes) == 1


@pytest.mark.parametrize(
    "response",
    [
        {"error": "bad_refresh_token"},
        {"access_token": "incomplete", "expires_in": 28800},
    ],
)
def test_refresh_failure_keeps_credentials_and_never_runs_the_action(
    client, owner, monkeypatch, response
):
    seed(owner["id"])
    calls = []

    def transport(request):
        calls.append(request.url.host)
        assert request.url.host == "github.com"
        return httpx.Response(200, json=response)

    mock_http(monkeypatch, transport)
    with SessionLocal() as db:
        with pytest.raises(HTTPException):
            asyncio.run(
                connectors.github_request(
                    db,
                    owner["id"],
                    "POST",
                    "repos/synthetic/repo/issues",
                    json={"title": "Never sent"},
                )
            )
        assert (
            decrypt(
                connectors.github_credential(db, owner["id"]).encrypted_access_token
            )
            == "old-access"
        )
    assert calls == ["github.com"]


def test_expired_connection_without_refresh_requires_reconnect(client, owner):
    seed(owner["id"], refresh=None)
    with SessionLocal() as db:
        with pytest.raises(HTTPException) as error:
            asyncio.run(connectors.github_access_token(db, owner["id"]))
        assert error.value.status_code == 409


def test_legacy_non_expiring_token_remains_usable_and_user_scoped(client, owner):
    seed(owner["id"], refresh=None, expires=False)
    with SessionLocal() as db:
        assert (
            asyncio.run(connectors.github_access_token(db, owner["id"])) == "old-access"
        )
        with pytest.raises(HTTPException) as error:
            asyncio.run(connectors.github_access_token(db, "different-user"))
        assert error.value.status_code == 409
