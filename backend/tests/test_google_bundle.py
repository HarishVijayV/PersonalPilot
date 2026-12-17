"""Combined Gmail consent keeps account ownership and Drive tokens separate."""

from datetime import datetime, timedelta, timezone
from urllib.parse import parse_qs, urlsplit

import httpx
import pytest

from app.core.config import settings
from app.core.crypto import decrypt, encrypt
from app.db import SessionLocal
from app.models import GoogleCredential
from app.routers import drive
from app.services.google import credential
from app.workspace_models import DriveCredential, ServiceCredential


@pytest.fixture(autouse=True)
def configured_google(monkeypatch):
    monkeypatch.setattr(settings, "google_client_id", "synthetic-client")
    monkeypatch.setattr(settings, "google_client_secret", "synthetic-secret")


def google_response(
    monkeypatch, *, refresh="synthetic-refresh", email="mail@example.com", scopes=None
):
    tokens = {
        "access_token": "synthetic-mail-access",
        "expires_in": 3600,
        "scope": scopes
        if scopes is not None
        else "openid email " + drive.SCOPES["gmail_bundle"],
    }
    if refresh:
        tokens["refresh_token"] = refresh
    calls = []

    def transport(request):
        calls.append(request)
        if request.url.host == "oauth2.googleapis.com":
            return httpx.Response(200, json=tokens)
        assert request.url == "https://www.googleapis.com/oauth2/v3/userinfo"
        return httpx.Response(200, json={"email": email} if email else {})

    original = httpx.AsyncClient
    monkeypatch.setattr(
        drive.httpx,
        "AsyncClient",
        lambda **kwargs: original(transport=httpx.MockTransport(transport), **kwargs),
    )
    return tokens, calls


def begin(client, purpose="gmail_bundle"):
    response = client.get(f"/api/connectors/google/{purpose}/connect")
    assert response.status_code == 200, response.text
    return parse_qs(urlsplit(response.json()["authorization_url"]).query)


def finish(client, params):
    return client.get(
        "/api/drive/callback",
        params={"state": params["state"][0], "code": "synthetic-code"},
        follow_redirects=False,
    )


def existing_mail(user_id, *, email="mail@example.com", complete=True):
    with SessionLocal() as db:
        for name in drive.GMAIL_SERVICES if complete else ("gmail",):
            model = GoogleCredential if name == "gmail" else ServiceCredential
            row = model(
                user_id=user_id,
                google_email=email,
                scopes=drive.SCOPES[name],
                encrypted_refresh_token=encrypt("old-refresh-" + name),
                encrypted_access_token=encrypt("old-access"),
            )
            if name != "gmail":
                row.service = name
            db.add(row)
        db.commit()


def test_bundle_requests_send_contacts_with_pkce_but_no_drive(client, owner):
    params = begin(client)
    scopes = set(params["scope"][0].split())
    assert scopes == {
        "openid",
        "email",
        *(drive.SCOPES[name] for name in drive.GMAIL_SERVICES),
    }
    assert drive.SCOPES["drive"] not in scopes
    assert drive.SCOPES["calendar"] not in scopes
    assert params["code_challenge_method"] == ["S256"]
    assert params["access_type"] == ["offline"]
    assert params["include_granted_scopes"] == ["false"]
    assert params["redirect_uri"] == ["http://localhost:3000/api/drive/callback"]


def test_one_consent_connects_send_contacts_and_consumes_state(client, owner, monkeypatch):
    google_response(monkeypatch)
    params = begin(client)
    result = finish(client, params)
    assert result.status_code == 307
    assert result.headers["location"].endswith(
        "/settings?google=connected#google-gmail"
    )
    assert finish(client, params).status_code == 400
    with SessionLocal() as db:
        for name in drive.GMAIL_SERVICES:
            row = credential(db, owner["id"], name)
            assert row.google_email == "mail@example.com"
            assert decrypt(row.encrypted_access_token) == "synthetic-mail-access"
            assert decrypt(row.encrypted_refresh_token) == "synthetic-refresh"
            assert "synthetic-" not in row.encrypted_access_token
        assert db.query(DriveCredential).count() == 0
        assert db.query(ServiceCredential).count() == 2
    statuses = client.get("/api/connectors/status").json()
    assert all(statuses[name]["connected"] for name in drive.GMAIL_SERVICES)
    assert not statuses["drive"]["connected"]
    assert client.get("/api/drive/picker-token").status_code == 409


@pytest.mark.parametrize("missing", drive.GMAIL_SERVICES)
def test_partial_consent_does_not_overwrite_any_connection(
    client, owner, monkeypatch, missing
):
    existing_mail(owner["id"])
    google_response(
        monkeypatch,
        scopes=" ".join(
            drive.SCOPES[name] for name in drive.GMAIL_SERVICES if name != missing
        ),
    )
    assert finish(client, begin(client)).status_code == 403
    with SessionLocal() as db:
        assert all(
            decrypt(credential(db, owner["id"], name).encrypted_access_token)
            == "old-access"
            for name in drive.GMAIL_SERVICES
        )


@pytest.mark.parametrize("complete", [False, True])
def test_missing_refresh_reuses_only_matching_existing_grants(
    client, owner, monkeypatch, complete
):
    existing_mail(owner["id"], complete=complete)
    google_response(monkeypatch, refresh=None)
    assert finish(client, begin(client)).status_code == (307 if complete else 409)
    with SessionLocal() as db:
        preserved = "gmail_send" if complete else "gmail"
        assert (
            decrypt(credential(db, owner["id"], preserved).encrypted_refresh_token)
            == "old-refresh-" + preserved
        )
        if complete:
            assert all(
                decrypt(credential(db, owner["id"], name).encrypted_access_token)
                == "synthetic-mail-access"
                for name in drive.GMAIL_SERVICES
            )
        else:
            assert credential(db, owner["id"], "contacts") is None
            assert (
                decrypt(credential(db, owner["id"], "gmail").encrypted_access_token)
                == "old-access"
            )


def test_new_account_cannot_reuse_previous_accounts_refresh_tokens(
    client, owner, monkeypatch
):
    existing_mail(owner["id"])
    google_response(monkeypatch, refresh=None, email="different@example.com")
    assert finish(client, begin(client)).status_code == 409
    with SessionLocal() as db:
        assert all(
            credential(db, owner["id"], name).google_email == "mail@example.com"
            for name in drive.GMAIL_SERVICES
        )


def test_fresh_offline_grant_can_switch_all_three_to_another_account(
    client, owner, monkeypatch
):
    existing_mail(owner["id"])
    google_response(monkeypatch, email="different@example.com")
    assert finish(client, begin(client)).status_code == 307
    with SessionLocal() as db:
        assert all(
            credential(db, owner["id"], name).google_email == "different@example.com"
            for name in drive.GMAIL_SERVICES
        )


def test_missing_identity_does_not_create_credentials(client, owner, monkeypatch):
    google_response(monkeypatch, email=None)
    assert finish(client, begin(client)).status_code == 502
    with SessionLocal() as db:
        assert (
            db.query(GoogleCredential).count()
            == db.query(ServiceCredential).count()
            == 0
        )


def test_bundle_disconnect_is_user_scoped_and_preserves_drive_and_calendar(
    client, owner, monkeypatch
):
    google_response(monkeypatch)
    assert finish(client, begin(client)).status_code == 307
    with SessionLocal() as db:
        db.add(
            DriveCredential(
                user_id=owner["id"],
                scopes=drive.SCOPES["drive"],
                encrypted_refresh_token=encrypt("drive-refresh"),
                encrypted_access_token=encrypt("drive-only-access"),
                access_token_expires_at=datetime.now(timezone.utc) + timedelta(hours=1),
            )
        )
        db.add(
            ServiceCredential(
                user_id=owner["id"],
                service="calendar",
                encrypted_refresh_token=encrypt("calendar-refresh"),
            )
        )
        db.commit()
    monkeypatch.setattr(settings, "google_picker_api_key", "synthetic-picker")
    monkeypatch.setattr(settings, "google_project_number", "12345")
    picker = client.get("/api/drive/picker-token")
    assert picker.status_code == 200
    assert picker.json()["access_token"] == "drive-only-access"
    assert (
        client.post(
            "/api/auth/signup",
            json={"email": "other@example.com", "password": "synthetic-password-123"},
        ).status_code
        == 201
    )
    assert not any(
        client.get("/api/connectors/status").json()[name]["connected"]
        for name in drive.GMAIL_SERVICES
    )
    assert client.delete("/api/connectors/gmail_bundle").status_code == 200
    with SessionLocal() as db:
        assert all(credential(db, owner["id"], name) for name in drive.GMAIL_SERVICES)
    client.post(
        "/api/auth/login",
        json={"email": owner["email"], "password": "testing-passphrase-123"},
    )
    assert client.delete("/api/connectors/gmail_bundle").status_code == 200
    statuses = client.get("/api/connectors/status").json()
    assert not any(statuses[name]["connected"] for name in drive.GMAIL_SERVICES)
    assert statuses["drive"]["connected"] and statuses["calendar"]["connected"]
