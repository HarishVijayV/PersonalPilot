from urllib.parse import parse_qs, urlsplit

from app.core.config import Settings, settings
from app.routers import inbox


def test_inbox_disabled_by_default(monkeypatch):
    monkeypatch.delenv("GMAIL_INBOX_SYNC_ENABLED", raising=False)
    assert not Settings(_env_file=None).gmail_inbox_sync_enabled


def test_disabled_inbox_cannot_read_or_update_tracker(client, owner, monkeypatch):
    monkeypatch.setattr(settings, "gmail_inbox_sync_enabled", False)

    async def forbidden(*args):
        raise AssertionError("Disabled sync must never reach Gmail")

    monkeypatch.setattr(inbox, "access_token", forbidden)
    monkeypatch.setattr(inbox, "fetch_messages", forbidden)
    for method, path, body in [
        ("POST", "/api/applications/sync-inbox", None),
        ("GET", "/api/applications/sync-status", None),
        ("GET", "/api/applications/inbox-candidates", None),
        ("POST", "/api/applications/inbox-candidates/unused/review", {"action": "approve"}),
        ("GET", "/api/auth/google/connect", None),
        ("GET", "/api/connectors/google/gmail/connect", None),
    ]:
        result = client.request(method, path, json=body)
        assert result.status_code == 410, (path, result.text)
    assert "/api/applications/sync-inbox" not in client.get("/openapi.json").json()["paths"]
    added = client.post("/api/applications", json={"company": "Synthetic Demo", "role": "Analyst"})
    assert added.status_code == 201


def test_gmail_connection_keeps_send_and_contacts_without_inbox(client, owner, monkeypatch):
    monkeypatch.setattr(settings, "gmail_inbox_sync_enabled", False)
    monkeypatch.setattr(settings, "google_client_id", "test-client")
    monkeypatch.setattr(settings, "google_client_secret", "test-secret")
    result = client.get("/api/connectors/google/gmail_bundle/connect")
    assert result.status_code == 200
    scopes = parse_qs(urlsplit(result.json()["authorization_url"]).query)["scope"][0].split()
    assert "https://www.googleapis.com/auth/gmail.send" in scopes
    assert "https://www.googleapis.com/auth/contacts.readonly" in scopes
    assert "https://www.googleapis.com/auth/gmail.readonly" not in scopes
