import socket
import hashlib
import hmac
import time
from datetime import datetime, timezone

import httpx
import pytest

from app.core.config import settings
from app.core.crypto import decrypt
from app.db import SessionLocal
from app.routers import bridge
from app.routers.settings import saved_setting, write_setting
from app.workspace_models import UsageBucket


URL = "https://synthetic-model.trycloudflare.com"


def setup_bridge(monkeypatch, handler):
    monkeypatch.setattr(settings, "local_masker_token", "synthetic-model-secret")
    original = httpx.AsyncClient
    monkeypatch.setattr(bridge.httpx, "AsyncClient", lambda **kwargs: original(transport=httpx.MockTransport(handler), **kwargs))


def normal_operator(client):
    account = client.post("/api/auth/signup", json={"email": "operator@example.com", "password": "testing-password"}).json()
    with SessionLocal() as db:
        write_setting(db, "local-masker-operator", {"user_id": account["id"]})
    return account


def test_manual_pairing_requires_login_and_does_not_expose_settings(client):
    assert client.get("/api/model-bridge/manual").status_code == 401
    assert client.put("/api/model-bridge/manual", json={"url": URL}).status_code == 401


def test_other_normal_users_cannot_read_or_replace_shared_connection(client, owner, monkeypatch):
    with SessionLocal() as db:
        write_setting(db, "integrations", {"local_masker_url": URL})
    client.post("/api/auth/signup", json={"email": "other@example.com", "password": "testing-password"})
    setup_bridge(monkeypatch, lambda request: pytest.fail("Unauthorized user must not trigger a bridge request"))
    assert client.get("/api/model-bridge/manual").json() == {"can_manage": False}
    assert client.put("/api/model-bridge/manual", json={"url": URL}).status_code == 403


def test_designated_normal_operator_verifies_then_saves_without_exposing_secret(client, monkeypatch):
    normal_operator(client)
    calls = []

    def handler(request):
        calls.append(request)
        assert str(request.url) == URL + "/health"
        assert request.headers["authorization"] == "Bearer synthetic-model-secret"
        return httpx.Response(200, json={"device": "local-masker", "weights_available": True})

    setup_bridge(monkeypatch, handler)
    with SessionLocal() as db:
        write_setting(db, "integrations", {"google_client_id": "preserve-existing-registration"})
    status = client.get("/api/model-bridge/manual")
    assert status.json()["can_manage"] and "synthetic-model-secret" not in status.text
    response = client.put("/api/model-bridge/manual", json={"url": "  " + URL + "/  "})
    assert response.status_code == 200 and response.json()["connected"]
    assert "synthetic-model-secret" not in response.text
    assert len(calls) == 1
    with SessionLocal() as db:
        config = saved_setting(db, "integrations")
        assert config["local_masker_url"] == URL and config["local_fallback_enabled"]
        assert config["google_client_id"] == "preserve-existing-registration"
        assert decrypt(config["encrypted_local_token"]) == "synthetic-model-secret"


@pytest.mark.parametrize("url", ["http://localhost:8011", "https://127.0.0.1", "https://fake.trycloudflare.com.evil.example",
    "https://secret@fake.trycloudflare.com", URL + "/mask", URL + "?x=1", URL + "#fragment", URL + ":8443", "https://fake.nested.trycloudflare.com"])
def test_manual_origin_validation_prevents_token_forwarding(client, owner, monkeypatch, url):
    setup_bridge(monkeypatch, lambda request: pytest.fail("Invalid origins must not receive authentication"))
    assert client.put("/api/model-bridge/manual", json={"url": url}).status_code == 400


@pytest.mark.parametrize("status", [401, 302, 530])
def test_failed_or_redirecting_tunnel_never_replaces_saved_connection(client, owner, monkeypatch, status):
    calls = []

    def handler(request):
        calls.append(request)
        return httpx.Response(status, headers={"location": "https://elsewhere.example"}, text="untrusted tunnel response")

    setup_bridge(monkeypatch, handler)
    with SessionLocal() as db:
        write_setting(db, "integrations", {"local_masker_url": "https://previous.trycloudflare.com"})
    response = client.put("/api/model-bridge/manual", json={"url": URL})
    assert response.status_code == 502 and "untrusted tunnel response" not in response.text
    assert len(calls) == 1
    with SessionLocal() as db:
        assert saved_setting(db, "integrations")["local_masker_url"] == "https://previous.trycloudflare.com"


@pytest.mark.parametrize("payload", [{"device": "local-masker", "weights_available": False},
    {"device": "local-masker", "weights_available": "false"}, {"device": "other", "weights_available": True}])
def test_unready_or_unrelated_health_is_not_saved(client, owner, monkeypatch, payload):
    setup_bridge(monkeypatch, lambda request: httpx.Response(200, json=payload))
    assert client.put("/api/model-bridge/manual", json={"url": URL}).status_code == 502
    with SessionLocal() as db:
        assert not saved_setting(db, "integrations").get("local_fallback_enabled")


def test_dns_failure_has_an_actionable_message_and_keeps_settings(client, owner, monkeypatch):
    def handler(request):
        raise httpx.ConnectError("untrusted diagnostic", request=request) from socket.gaierror(-2, "not found")

    setup_bridge(monkeypatch, handler)
    response = client.put("/api/model-bridge/manual", json={"url": URL})
    assert response.status_code == 502 and "not resolving in public DNS" in response.text
    assert "untrusted diagnostic" not in response.text


def test_manual_pairing_uses_daily_allowance_without_inference(client, monkeypatch):
    account = normal_operator(client)
    calls = []

    def handler(request):
        assert request.url.path == "/health"
        calls.append(1)
        return httpx.Response(200, json={"device": "local-masker", "weights_available": True})

    setup_bridge(monkeypatch, handler)
    with SessionLocal() as db:
        db.add(UsageBucket(key=f"{account['id']}:model tunnel pairing:{datetime.now(timezone.utc).date().isoformat()}", count=49))
        db.commit()
    assert client.put("/api/model-bridge/manual", json={"url": URL}).status_code == 200
    assert client.put("/api/model-bridge/manual", json={"url": URL}).status_code == 429
    assert len(calls) == 1


@pytest.mark.parametrize("url", ["https://synthetic.ngrok-free.app", "https://synthetic.ngrok-free.dev"])
def test_ngrok_manual_and_signed_pairing_keep_bearer_authentication(client, owner, monkeypatch, url):
    def handler(request):
        assert request.headers["ngrok-skip-browser-warning"] == "true"
        assert request.headers["authorization"] == "Bearer synthetic-model-secret"
        return httpx.Response(200, json={"device": "local-masker", "weights_available": True})

    setup_bridge(monkeypatch, handler)
    monkeypatch.setattr(settings, "local_pairing_key", "synthetic-pairing-key")
    assert client.put("/api/model-bridge/manual", json={"url": url}).status_code == 200
    timestamp = int(time.time())
    signature = hmac.new(b"synthetic-pairing-key", f"{timestamp}\n{url}".encode(), hashlib.sha256).hexdigest()
    assert client.post("/api/model-bridge/register", json={"url": url, "timestamp": timestamp, "signature": signature}).status_code == 200
