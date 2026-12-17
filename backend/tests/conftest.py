import os
import sys
from pathlib import Path

os.environ.update(
    DATABASE_URL="sqlite://",
    JWT_SECRET_KEY="test-session-secret-which-is-only-used-by-tests",
    TOKEN_ENCRYPTION_KEY="test-encryption",
    ADMIN_SETUP_TOKEN="test-bootstrap",
    APP_ENV="test",
    COOKIE_SECURE="false",
    FRONTEND_URL="http://localhost:3000",
    GOOGLE_CLIENT_ID="",
    GOOGLE_CLIENT_SECRET="",
    FIREWORKS_API_KEY="",
    OPENAI_API_KEY="",
    MASKING_API_URL="",
    MASKING_API_TOKEN="",
    RESUME_WORKSPACE_ENABLED="true",  # Retained editor tests; pause coverage explicitly sets false.
    GMAIL_INBOX_SYNC_ENABLED="true",  # Legacy importer tests; disabled-feature tests set false.
)
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

import pytest
from fastapi.testclient import TestClient
from app.main import app
from app.db import Base, engine


@pytest.fixture(scope="session")
def client():
    with TestClient(app, raise_server_exceptions=True) as value:
        yield value


@pytest.fixture(autouse=True)
def clean_database(client):
    Base.metadata.drop_all(engine)
    Base.metadata.create_all(engine)
    client.cookies.clear()


@pytest.fixture
def owner(client):
    result = client.post(
        "/api/auth/bootstrap",
        json={
            "email": "owner@example.com",
            "password": "testing-passphrase-123",
            "setup_token": "test-bootstrap",
        },
    )
    assert result.status_code == 200, result.text
    return result.json()
