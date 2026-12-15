import io
from types import SimpleNamespace

import pytest
from fastapi import HTTPException
from PIL import Image

from app.db import SessionLocal
from app.services import ocr, rag
from app.workspace_models import DocumentChunk


def png_bytes(size=(120, 80)):
    buffer = io.BytesIO()
    Image.new("1", size, 1).save(buffer, format="PNG")
    return buffer.getvalue()


def test_image_text_is_reviewed_and_corrections_invalidate_index(
    client, owner, monkeypatch
):
    monkeypatch.setattr(
        ocr,
        "ocr_engine",
        lambda: lambda image: SimpleNamespace(
            txts=("Keep logs for 44 days.", "Contact maya@example.com.")
        ),
    )
    monkeypatch.setattr(
        rag, "embed", lambda texts, query=False: [[1.0, 0.0] for text in texts]
    )
    result = client.post(
        "/api/documents/upload",
        files={"file": ("policy.png", png_bytes(), "image/png")},
    )
    assert result.status_code == 200, result.text
    document = result.json()
    assert document["source"] == "image_ocr" and document["approved"] is False
    document_id = document["id"]
    detail = client.get(f"/api/documents/{document_id}").json()
    assert (
        "44 days" in detail["text"] and "maya@example.com" not in detail["masked_text"]
    )
    assert (
        client.post(
            f"/api/documents/{document_id}/approve",
            json={"masked_text": detail["masked_text"]},
        ).status_code
        == 200
    )
    assert client.post(f"/api/documents/{document_id}/index").status_code == 200
    with SessionLocal() as db:
        assert (
            db.query(DocumentChunk)
            .filter(DocumentChunk.document_id == document_id)
            .count()
            > 0
        )
    corrected = client.patch(
        f"/api/documents/{document_id}/image-text",
        json={"text": "Keep logs for 45 days. Contact maya@example.com."},
    )
    assert corrected.status_code == 200 and corrected.json()["approved"] is False
    assert corrected.json()["status"] == "uploaded"
    with SessionLocal() as db:
        assert (
            db.query(DocumentChunk)
            .filter(DocumentChunk.document_id == document_id)
            .count()
            == 0
        )
    client.post(
        "/api/auth/signup",
        json={"email": "other@example.com", "password": "other-test-password"},
    )
    assert (
        client.patch(
            f"/api/documents/{document_id}/image-text", json={"text": "wrong"}
        ).status_code
        == 404
    )


def test_invalid_image_is_rejected_before_model_call(monkeypatch):
    monkeypatch.setattr(
        ocr,
        "ocr_engine",
        lambda: pytest.fail("OCR should not run on invalid image bytes"),
    )
    with pytest.raises(HTTPException) as error:
        ocr.extract_image_text(b"not an image")
    assert error.value.status_code == 422


def test_oversized_pixel_image_is_rejected_before_model_call(monkeypatch):
    monkeypatch.setattr(
        ocr, "ocr_engine", lambda: pytest.fail("OCR should not run on oversized image")
    )
    with pytest.raises(HTTPException) as error:
        ocr.extract_image_text(png_bytes((4000, 4000)))
    assert error.value.status_code == 413


def test_empty_ocr_result_is_not_saved_as_document(client, owner, monkeypatch):
    monkeypatch.setattr(
        ocr, "ocr_engine", lambda: lambda image: SimpleNamespace(txts=None)
    )
    response = client.post(
        "/api/documents/upload", files={"file": ("empty.png", png_bytes(), "image/png")}
    )
    assert response.status_code == 422 and client.get("/api/documents").json() == []
