import base64
import hashlib
import json
from datetime import datetime, timedelta, timezone
from urllib.parse import parse_qs, urlsplit

import httpx
import pytest

from app.core.crypto import decrypt
from app.db import SessionLocal
from app.models import RefreshToken
from app.routers import google_login
from app.workspace_models import DesktopLogin, GoogleLoginState

VERIFIER = "A" * 43


def start(client):
    challenge = (
        base64.urlsafe_b64encode(hashlib.sha256(VERIFIER.encode()).digest())
        .decode()
        .rstrip("=")
    )
    response = client.post(
        "/api/auth/desktop/start", json={"code_challenge": challenge}
    )
    assert response.status_code == 200, response.text
    data = response.json()
    assert data["approval_url"].startswith(
        "http://localhost:3000/desktop/connect?ticket="
    )
    assert "access_token" not in response.text and VERIFIER not in response.text
    return data["ticket"]


def test_desktop_requires_approval_and_matching_proof_then_exchanges_once(
    client, owner
):
    ticket = start(client)
    body = {"ticket": ticket, "verifier": VERIFIER}
    assert client.post("/api/auth/desktop/exchange", json=body).status_code == 202
    wrong = {**body, "verifier": "B" * 43}
    assert client.post("/api/auth/desktop/exchange", json=wrong).status_code == 403
    assert (
        client.post("/api/auth/desktop/authorize", json={"ticket": ticket}).status_code
        == 200
    )
    client.cookies.clear()
    assert client.post("/api/auth/desktop/exchange", json=wrong).status_code == 403
    result = client.post("/api/auth/desktop/exchange", json=body)
    assert result.status_code == 200 and result.json() == {"status": "ready"}
    assert "access_token" not in result.text and "refresh_token" not in result.text
    assert all("HttpOnly" in value for value in result.headers.get_list("set-cookie"))
    assert client.get("/api/auth/me").json()["id"] == owner["id"]
    assert client.post("/api/auth/desktop/exchange", json=body).status_code == 404
    with SessionLocal() as db:
        assert db.query(RefreshToken).filter_by(user_id=owner["id"]).count() == 2


def test_desktop_approval_needs_login_and_cannot_be_rebound(client, owner):
    ticket = start(client)
    cookies = dict(client.cookies)
    client.cookies.clear()
    assert (
        client.post("/api/auth/desktop/authorize", json={"ticket": ticket}).status_code
        == 401
    )
    client.cookies.update(cookies)
    assert (
        client.post("/api/auth/desktop/authorize", json={"ticket": ticket}).status_code
        == 200
    )
    client.post(
        "/api/auth/signup",
        json={"email": "desktop-other@example.com", "password": "testing-password"},
    )
    assert (
        client.post("/api/auth/desktop/authorize", json={"ticket": ticket}).status_code
        == 409
    )
    with SessionLocal() as db:
        assert db.get(DesktopLogin, ticket).user_id == owner["id"]


def test_desktop_expiry_and_input_validation(client):
    assert (
        client.post(
            "/api/auth/desktop/start", json={"code_challenge": "invalid"}
        ).status_code
        == 422
    )
    ticket = start(client)
    with SessionLocal() as db:
        db.get(DesktopLogin, ticket).expires_at = datetime.now(
            timezone.utc
        ) - timedelta(seconds=1)
        db.commit()
    assert client.get(f"/api/auth/desktop/request/{ticket}").status_code == 410
    assert (
        client.post(
            "/api/auth/desktop/exchange", json={"ticket": ticket, "verifier": VERIFIER}
        ).status_code
        == 410
    )


@pytest.mark.parametrize("already_signed_in", [True, False])
def test_google_callback_preserves_desktop_destination(
    client, owner, monkeypatch, already_signed_in
):
    ticket = start(client)
    if not already_signed_in:
        client.cookies.clear()
    monkeypatch.setattr(
        google_login,
        "google_config",
        lambda db: {"client_id": "test-client", "client_secret": "test-secret"},
    )
    begun = client.get(
        f"/api/auth/google/signin?desktop_ticket={ticket}", follow_redirects=False
    )
    assert begun.status_code == 307
    state = parse_qs(urlsplit(begun.headers["location"]).query)["state"][0]
    with SessionLocal() as db:
        payload = json.loads(
            decrypt(
                db.get(
                    GoogleLoginState, hashlib.sha256(state.encode()).hexdigest()
                ).encrypted_payload
            )
        )
        assert payload["desktop_ticket"] == ticket

    async def identity(*args):
        return {
            "sub": "google-desktop-user",
            "email": "owner@example.com",
            "email_verified": True,
        }

    class Client:
        def __init__(self, **kwargs):
            pass

        async def __aenter__(self):
            return self

        async def __aexit__(self, *args):
            pass

        async def post(self, url, **kwargs):
            return httpx.Response(200, json={"id_token": "synthetic"})

    monkeypatch.setattr(google_login, "verify_identity", identity)
    monkeypatch.setattr(google_login.httpx, "AsyncClient", Client)
    result = client.get(
        f"/api/drive/callback?state={state}&code=synthetic", follow_redirects=False
    )
    assert result.status_code == 303
    if already_signed_in:
        assert (
            result.headers["location"]
            == f"http://localhost:3000/desktop/connect?ticket={ticket}"
        )
    else:
        query = parse_qs(urlsplit(result.headers["location"]).query)
        assert query["google"] == ["link_required"] and query["desktop_ticket"] == [
            ticket
        ]
