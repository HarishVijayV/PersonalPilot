import httpx
import pytest
from datetime import datetime, timezone

from app.core.config import settings
from app.core.crypto import encrypt
from app.db import SessionLocal
from app.models import User
from app.routers.settings import write_setting
from app.services import masking
from app.workspace_models import UsageBucket


def configure(monkeypatch, transport, enabled=True):
    monkeypatch.setattr(settings, "masking_provider", "http")
    monkeypatch.setattr(settings, "masking_api_url", "https://cloud.example/mask")
    monkeypatch.setattr(settings, "masking_api_token", "cloud-secret")
    monkeypatch.setattr(settings, "local_masker_url", "")
    monkeypatch.setattr(settings, "local_masker_token", "")
    original = httpx.AsyncClient
    monkeypatch.setattr(masking.httpx, "AsyncClient", lambda **kw: original(transport=httpx.MockTransport(transport), **kw))
    with SessionLocal() as db:
        write_setting(db, "integrations", {
            "local_fallback_enabled": enabled,
            "local_masker_url": "https://laptop.trycloudflare.com",
            "encrypted_local_token": encrypt("laptop-secret"),
        })


def bucket(user_id, category, count):
    key = f"{user_id}:{category}:{datetime.now(timezone.utc).date().isoformat()}"
    with SessionLocal() as db:
        row = db.get(UsageBucket, key)
        if row:
            row.count = count
        else:
            db.add(UsageBucket(key=key, count=count))
        db.commit()


def test_laptop_skips_cloud_after_cloud_cap_and_has_own_cap(client, owner, monkeypatch):
    calls = []

    def transport(request):
        calls.append(str(request.url))
        assert request.url.host == "laptop.trycloudflare.com"
        assert request.headers["authorization"] == "Bearer laptop-secret"
        return httpx.Response(200, json={"masked_text": "Contact [EMAIL_1].", "compute": "cpu"})

    configure(monkeypatch, transport)
    with SessionLocal() as db:
        db.get(User, owner["id"]).role = "user"
        db.commit()
    bucket(owner["id"], "masking previews", 50)
    request = {"text": "Contact maya@example.com.", "source": "modal"}
    result = client.post("/api/privacy/preview", json=request)
    assert result.status_code == 429 and "select Local" in result.text
    assert calls == []
    request["source"] = "laptop"
    result = client.post("/api/privacy/preview", json=request)
    assert result.status_code == 200, result.text
    assert result.json()["runtime"]["label"] == "Local CPU"
    bucket(owner["id"], "local masking previews", 50)
    assert client.post("/api/privacy/preview", json=request).status_code == 429
    assert len(calls) == 1


def test_laptop_needs_owner_enabled_pairing_and_does_not_try_cloud(client, owner, monkeypatch):
    def unexpected(request):
        pytest.fail("Disabled laptop must not be called, even when explicitly selected")

    configure(monkeypatch, unexpected, enabled=False)
    result = client.post("/api/privacy/preview", json={"text": "Contact maya@example.com.", "source": "laptop"})
    assert result.status_code == 503 and "start-masker.bat" in result.text


def test_auto_counts_both_attempts_but_modal_only_never_falls_back(client, owner, monkeypatch):
    calls = []

    def transport(request):
        calls.append(request.url.host)
        if request.url.host == "cloud.example":
            return httpx.Response(503)
        return httpx.Response(200, json={"masked_text": "Contact [EMAIL_1]."})

    configure(monkeypatch, transport)
    payload = {"text": "Contact maya@example.com.", "source": "modal"}
    assert client.post("/api/privacy/preview", json=payload).status_code == 503
    assert calls == ["cloud.example"]
    payload["source"] = "auto"
    result = client.post("/api/privacy/preview", json=payload)
    assert result.status_code == 200 and result.json()["provider"] == "laptop"
    assert calls == ["cloud.example", "cloud.example", "laptop.trycloudflare.com"]
    with SessionLocal() as db:
        rows = {row.key.split(":")[1]: row.count for row in db.query(UsageBucket).all() if row.key.startswith(owner["id"] + ":")}
    assert rows["masking previews"] == 2 and rows["local masking previews"] == 1


def test_source_check_is_authenticated_bounded_and_does_not_infer(client, owner, monkeypatch):
    calls = []

    def transport(request):
        calls.append((request.method, request.url.path))
        assert request.headers["authorization"] == "Bearer laptop-secret"
        return httpx.Response(200, json={"device": "local-masker", "weights_available": True,
            "gpu_layers": 999, "gpu_name": "NVIDIA GeForce RTX 3060", "compute": "unverified"})

    configure(monkeypatch, transport)
    result = client.get("/api/privacy/sources")
    assert result.status_code == 200
    assert result.json()["laptop"]["available"]
    assert "RTX" not in result.text and "secret" not in result.text and "trycloudflare" not in result.text
    assert calls == [("GET", "/health")]
    bucket(owner["id"], "masker connection checks", 120)
    assert client.get("/api/privacy/sources").status_code == 429
    client.cookies.clear()
    assert client.get("/api/privacy/sources").status_code == 401
    assert len(calls) == 1


def test_gpu_tag_requires_verified_compute():
    assert "RTX" not in masking.compute_details({"compute": "gpu", "gpu_name": "RTX 3060"})["label"]
    assert "RTX 3060" in masking.compute_details({"compute": "gpu", "gpu_name": "RTX 3060", "gpu_verified": True})["label"]


def test_local_backend_auto_never_consumes_cloud(client, owner, monkeypatch):
    def transport(request):
        assert request.url.host == "laptop.trycloudflare.com"
        return httpx.Response(200, json={"masked_text": "Contact [EMAIL_1].", "compute": "cpu"})

    configure(monkeypatch, transport)
    monkeypatch.setattr(settings, "masking_provider", "local")
    bucket(owner["id"], "masking previews", 50)
    result = client.post("/api/privacy/preview", json={"text": "Contact maya@example.com."})
    assert result.status_code == 200 and result.json()["provider"] == "laptop"


@pytest.mark.parametrize("role,prior,limit", [("user", 3, 50), ("superadmin", 10, 50)])
def test_cloud_allowance_increase_preserves_usage_and_enforces_new_cap(client, owner, monkeypatch, role, prior, limit):
    calls = []

    def transport(request):
        assert request.url.host == "cloud.example"
        calls.append(1)
        return httpx.Response(200, json={"masked_text": "Contact [EMAIL_1]."})

    configure(monkeypatch, transport)
    with SessionLocal() as db:
        db.get(User, owner["id"]).role = role
        db.commit()
    payload = {"text": "Contact maya@example.com.", "source": "modal"}
    bucket(owner["id"], "masking previews", prior)
    assert client.post("/api/privacy/preview", json=payload).status_code == 200
    key = f"{owner['id']}:masking previews:{datetime.now(timezone.utc).date().isoformat()}"
    with SessionLocal() as db:
        assert db.get(UsageBucket, key).count == prior + 1
    bucket(owner["id"], "masking previews", limit - 1)
    assert client.post("/api/privacy/preview", json=payload).status_code == 200
    assert client.post("/api/privacy/preview", json=payload).status_code == 429
    assert len(calls) == 2
