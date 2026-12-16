import json
from datetime import datetime, timedelta, timezone

import pytest
from fastapi import HTTPException

from app.core.crypto import encrypt
from app.db import SessionLocal
from app.routers import settings
from app.services import llm, ocr
from app.workspace_models import MaskingPreview, UsageBucket


@pytest.mark.parametrize("category", ["model tests", "approved actions", "protected lab requests", "contact demos", "image text extraction"])
def test_daily_features_admit_25th_and_reject_26th_without_external_actions(client, monkeypatch, category):
    account = client.post("/api/auth/signup", json={"email": "daily-limit@example.com", "password": "testing-password"}).json()
    key = f"{account['id']}:{category}:{datetime.now(timezone.utc).date().isoformat()}"
    with SessionLocal() as db:
        db.add(UsageBucket(key=key, count=24))
        if category == "protected lab requests":
            preview = MaskingPreview(user_id=account["id"], expires_at=datetime.now(timezone.utc) + timedelta(minutes=20),
                encrypted_payload=encrypt(json.dumps({"valid": False})))
            db.add(preview)
            db.flush()
            preview_id = preview.id
        db.commit()
    if category == "model tests":
        monkeypatch.setattr(settings, "shared_provider_key", lambda *args: "synthetic-key")

        async def catalogue(*args):
            return []

        monkeypatch.setattr(llm, "catalogue", catalogue)
        path, arguments, expected = "/api/settings/llm/test-selection", {"json": {"provider": "fireworks", "model": "missing"}}, 409
    elif category == "approved actions":
        path, arguments, expected = "/api/actions/missing/approve", {}, 404
    elif category == "protected lab requests":
        path, arguments, expected = "/api/privacy/workflow", {"json": {"preview_id": preview_id, "reviewed": True}}, 409
    elif category == "contact demos":
        path, arguments, expected = "/api/privacy/contact-demo", {"json": {"name": "Maya", "email": "maya@example.com", "application_id": "missing"}}, 404
    else:
        def unavailable(*args):
            raise HTTPException(503, "Synthetic OCR failure after quota admission")

        monkeypatch.setattr(ocr, "extract_image_text", unavailable)
        path, arguments, expected = "/api/documents/upload", {"files": {"file": ("fixture.png", b"synthetic-image", "image/png")}}, 503
    # Invalid synthetic targets avoid provider writes/inference after quota admission.
    assert client.post(path, **arguments).status_code == expected
    assert client.post(path, **arguments).status_code == 429
    with SessionLocal() as db:
        assert db.get(UsageBucket, key).count == 25
