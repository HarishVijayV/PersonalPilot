import asyncio

import httpx
import pytest
from fastapi import HTTPException

from app.services import connectors


@pytest.mark.parametrize(
    "path,expected",
    [
        ("drive/v3/files", "https://www.googleapis.com/drive/v3/files"),
        (
            "gmail/v1/users/me/profile",
            "https://www.googleapis.com/gmail/v1/users/me/profile",
        ),
        (
            "calendar/v3/calendars/test/events",
            "https://www.googleapis.com/calendar/v3/calendars/test/events",
        ),
        ("docs/v1/documents/test", "https://docs.googleapis.com/v1/documents/test"),
        (
            "sheets/v4/spreadsheets/test",
            "https://sheets.googleapis.com/v4/spreadsheets/test",
        ),
        (
            "people/v1/people:searchContacts",
            "https://people.googleapis.com/v1/people:searchContacts",
        ),
    ],
)
def test_google_tools_use_official_service_roots(monkeypatch, path, expected):
    async def token(*args):
        return "test-only-token"

    monkeypatch.setattr(connectors, "access_token", token)
    real_client = httpx.AsyncClient

    def respond(request):
        assert str(request.url) == expected
        assert request.headers["Authorization"] == "Bearer test-only-token"
        return httpx.Response(200, json={"ok": True})

    monkeypatch.setattr(
        connectors.httpx,
        "AsyncClient",
        lambda **kwargs: real_client(transport=httpx.MockTransport(respond), **kwargs),
    )
    assert asyncio.run(
        connectors.google_request(None, "user", "drive", "GET", path)
    ) == {"ok": True}


def test_disabled_api_error_is_actionable_without_private_provider_body(monkeypatch):
    async def token(*args):
        return "test-only-token"

    monkeypatch.setattr(connectors, "access_token", token)
    real_client = httpx.AsyncClient
    response = {
        "error": {
            "message": "private-provider-details",
            "errors": [{"reason": "accessNotConfigured"}],
        }
    }
    monkeypatch.setattr(
        connectors.httpx,
        "AsyncClient",
        lambda **kwargs: real_client(
            transport=httpx.MockTransport(
                lambda request: httpx.Response(403, json=response)
            ),
            **kwargs,
        ),
    )
    with pytest.raises(HTTPException) as error:
        asyncio.run(
            connectors.google_request(None, "user", "drive", "GET", "drive/v3/files")
        )
    assert error.value.status_code == 409
    assert "enable Google Drive API" in error.value.detail
    assert "private-provider-details" not in error.value.detail


def test_unlisted_google_api_is_rejected_before_token_access():
    with pytest.raises(HTTPException) as error:
        asyncio.run(
            connectors.google_request(
                None, "user", "drive", "GET", "https://other.example/path"
            )
        )
    assert error.value.status_code == 422
