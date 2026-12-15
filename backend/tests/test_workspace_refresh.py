import json
import asyncio
from datetime import datetime, timedelta, timezone
from types import SimpleNamespace
from urllib.parse import parse_qs, urlsplit

import httpx
import pytest

from app.core.crypto import decrypt, encrypt
from app.db import SessionLocal
from app.models import Application, ApplicationEvent, User, UserProfile
from app.workspace_models import AgentTrace, AssistantConversation, GoogleLoginState
from app.routers import google_login


def test_dashboard_snapshot_is_private_and_does_not_create_profile(client, owner):
    with SessionLocal() as db:
        application = Application(user_id=owner["id"], company="Example")
        db.add(application)
        db.flush()
        db.add(ApplicationEvent(application_id=application.id, status="applied"))
        db.add(AgentTrace(user_id=owner["id"], agent="assistant", status="completed"))
        db.add_all(
            [
                AgentTrace(
                    user_id=owner["id"],
                    agent="assistant",
                    status="completed",
                    created_at=datetime.now(timezone.utc) - timedelta(days=120),
                ),
                AgentTrace(
                    user_id=owner["id"],
                    agent="assistant",
                    status="completed",
                    created_at=datetime.now(timezone.utc) - timedelta(days=190),
                ),
            ]
        )
        db.commit()
    data = client.get("/api/workspace/summary").json()
    assert data["applications"] == 1 and len(data["activity"]) == 182
    assert sum(day["count"] for day in data["activity"]) == 3
    with SessionLocal() as db:
        assert db.query(UserProfile).count() == 0
    client.post(
        "/api/auth/signup",
        json={"email": "other@example.com", "password": "other-test-password"},
    )
    other = client.get("/api/workspace/summary").json()
    assert (
        other["applications"] == 0 and sum(d["count"] for d in other["activity"]) == 0
    )


def test_chat_history_preserves_aliases_without_resending_originals(
    client, owner, monkeypatch
):
    from app.routers import assistant

    with SessionLocal() as db:
        db.add(UserProfile(user_id=owner["id"], full_name="Maya Patel"))
        db.commit()
    received = []

    async def chat(db, messages, *args):
        received.append(messages.copy())
        if len(received) == 1:
            return {
                "role": "assistant",
                "content": "Contact [PERSON_NAME_1] at [EMAIL_1].",
            }, SimpleNamespace(model="test-model")
        return {
            "role": "assistant",
            "content": "The first address is [EMAIL_1]; the second is [EMAIL_2].",
        }, SimpleNamespace(model="test-model")

    monkeypatch.setattr(assistant.llm, "chat", chat)
    first = client.post(
        "/api/agents/ask", json={"message": "Maya Patel uses maya@example.com"}
    )
    assert first.status_code == 200, first.text
    session_id = first.json()["conversation_id"]
    second = client.post(
        "/api/agents/ask",
        json={
            "message": "And compare that to next@example.com",
            "conversation_id": session_id,
        },
    )
    assert second.status_code == 200, second.text
    assert (
        "maya@example.com" in second.json()["answer"]
        and "next@example.com" in second.json()["answer"]
    )
    context = json.dumps(received[1])
    assert (
        "maya@example.com" not in context
        and "next@example.com" not in context
        and "Maya Patel" not in context
    )
    assert "[EMAIL_1]" in context and "[EMAIL_2]" in context
    restored = client.get(f"/api/conversations/{session_id}").json()
    assert "maya@example.com" in restored["exchanges"][0]["answer"]
    with SessionLocal() as db:
        encrypted = db.get(AssistantConversation, session_id).encrypted_payload
        assert "maya@example.com" not in encrypted
    client.post(
        "/api/auth/signup",
        json={"email": "other@example.com", "password": "other-test-password"},
    )
    assert client.get(f"/api/conversations/{session_id}").status_code == 404
    assert (
        client.post(
            "/api/agents/ask",
            json={"message": "continue", "conversation_id": session_id},
        ).status_code
        == 404
    )
    assert client.get("/api/conversations").json() == []


@pytest.fixture
def google_mock(monkeypatch):
    monkeypatch.setattr(
        google_login,
        "google_config",
        lambda db: {
            "client_id": "client",
            "client_secret": "secret",
            "redirect_uri": "http://localhost:3000/api/drive/callback",
        },
    )

    class FakeClient:
        def __init__(self, **kwargs):
            pass

        async def __aenter__(self):
            return self

        async def __aexit__(self, *args):
            pass

        async def post(self, *args, **kwargs):
            return httpx.Response(200, json={"id_token": "signed-token"})

    monkeypatch.setattr(google_login.httpx, "AsyncClient", FakeClient)

    async def verify(*args):
        return {
            "sub": "google-subject",
            "email": "owner@example.com",
            "email_verified": True,
            "name": "Example Owner",
        }

    monkeypatch.setattr(google_login, "verify_identity", verify)


def google_state(client):
    response = client.get("/api/auth/google/signin", follow_redirects=False)
    assert response.status_code == 307
    return parse_qs(urlsplit(response.headers["location"]).query)["state"][0]


def test_google_login_requires_browser_binding(client, google_mock):
    state = google_state(client)
    client.cookies.clear()
    result = client.get(
        "/api/drive/callback",
        params={"state": state, "code": "code"},
        follow_redirects=False,
    )
    assert "google=state" in result.headers["location"]
    with SessionLocal() as db:
        assert db.query(User).count() == 0


def test_google_does_not_merge_password_account_by_email(client, owner, google_mock):
    client.cookies.clear()
    state = google_state(client)
    result = client.get(
        "/api/drive/callback",
        params={"state": state, "code": "code"},
        follow_redirects=False,
    )
    assert "link_required" in result.headers["location"]
    with SessionLocal() as db:
        assert db.get(User, owner["id"]).google_sub is None


def test_google_authenticated_link_retains_owner_and_is_one_use(
    client, owner, google_mock
):
    result = client.post("/api/auth/google/link")
    state = parse_qs(urlsplit(result.json()["authorization_url"]).query)["state"][0]
    finished = client.get(
        "/api/drive/callback",
        params={"state": state, "code": "code"},
        follow_redirects=False,
    )
    assert "google=linked" in finished.headers["location"]
    assert client.get("/api/auth/me").json()["role"] == "superadmin"
    assert client.get("/api/auth/google/identity").json()["linked"] is True
    assert (
        client.get(
            "/api/drive/callback", params={"state": state, "code": "code"}
        ).status_code
        == 400
    )
    client.cookies.clear()
    state = google_state(client)
    client.get(
        "/api/drive/callback",
        params={"state": state, "code": "code"},
        follow_redirects=False,
    )
    assert client.get("/api/auth/me").json()["id"] == owner["id"]


def test_google_new_account_gets_no_admin_or_mail_grants(client, google_mock):
    state = google_state(client)
    response = client.get(
        "/api/drive/callback",
        params={"state": state, "code": "code"},
        follow_redirects=False,
    )
    assert response.status_code == 303
    assert client.get("/api/auth/me").json()["role"] == "user"
    assert client.get("/api/auth/google/status").json()["connected"] is False


def test_signed_in_password_user_can_link_from_google_button(
    client, owner, google_mock
):
    state = google_state(client)
    result = client.get(
        "/api/drive/callback",
        params={"state": state, "code": "code"},
        follow_redirects=False,
    )
    assert "google=linked" in result.headers["location"]
    assert client.get("/api/auth/me").json()["id"] == owner["id"]


def test_expired_conversation_cannot_be_resumed(client, owner):
    with SessionLocal() as db:
        row = AssistantConversation(
            user_id=owner["id"],
            encrypted_payload=encrypt(json.dumps({"values": {}, "exchanges": []})),
            expires_at=datetime.now(timezone.utc) - timedelta(seconds=1),
        )
        db.add(row)
        db.commit()
        session_id = row.id
    assert client.get(f"/api/conversations/{session_id}").status_code == 410


@pytest.mark.parametrize(
    "changed",
    [
        {},
        {"nonce": "wrong"},
        {"aud": "wrong"},
        {"iss": "https://wrong.example"},
        {"email_verified": False},
        {"exp": 0},
    ],
)
def test_google_id_token_signature_and_claims_are_checked(monkeypatch, changed):
    import jwt
    from cryptography.hazmat.primitives.asymmetric import rsa
    from fastapi import HTTPException

    key = rsa.generate_private_key(public_exponent=65537, key_size=2048)
    public = json.loads(jwt.algorithms.RSAAlgorithm.to_jwk(key.public_key()))
    public["kid"] = "test-key"
    claims = {
        "iss": "https://accounts.google.com",
        "aud": "client",
        "sub": "subject",
        "email": "example@example.com",
        "email_verified": True,
        "nonce": "expected",
        "iat": datetime.now(timezone.utc),
        "exp": datetime.now(timezone.utc) + timedelta(minutes=5),
        **changed,
    }
    token = jwt.encode(claims, key, algorithm="RS256", headers={"kid": "test-key"})

    class FakeClient:
        def __init__(self, **kwargs):
            pass

        async def __aenter__(self):
            return self

        async def __aexit__(self, *args):
            pass

        async def get(self, *args):
            return httpx.Response(
                200,
                json={"keys": [public]},
                request=httpx.Request(
                    "GET", "https://www.googleapis.com/oauth2/v3/certs"
                ),
            )

    monkeypatch.setattr(google_login.httpx, "AsyncClient", FakeClient)
    if changed:
        with pytest.raises(HTTPException):
            asyncio.run(google_login.verify_identity(token, "client", "expected"))
    else:
        assert (
            asyncio.run(google_login.verify_identity(token, "client", "expected"))[
                "sub"
            ]
            == "subject"
        )
