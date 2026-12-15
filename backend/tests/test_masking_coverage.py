import pytest
from app.services import masking
from app.services.privacy import check_introduced_name


def test_missed_self_introduction_requires_correction(client, owner, monkeypatch):
    async def missed(db, text, **kwargs):
        return text, "modal"

    monkeypatch.setattr(masking, "mask_text", missed)
    result = client.post(
        "/api/privacy/preview", json={"text": "hi im vikram call mt nam epls"}
    )
    data = result.json()
    assert result.status_code == 200 and not data["valid"] and data["mapping"] == {}
    assert "still visible" in data["message"] and data["elapsed_seconds"] >= 0
    assert (
        client.post(
            "/api/agents/ask",
            json={
                "message": "hi im vikram call mt nam epls",
                "mask_pii": True,
                "privacy_preview_id": data["preview_id"],
                "reviewed": True,
            },
        ).status_code
        == 409
    )
    assert (
        client.post(
            "/api/privacy/review",
            json={
                "preview_id": data["preview_id"],
                "masked_text": "hi im vikram call mt nam epls",
            },
        ).status_code
        == 422
    )
    corrected = client.post(
        "/api/privacy/review",
        json={
            "preview_id": data["preview_id"],
            "masked_text": "hi im [PERSON_NAME_1] call mt nam epls",
        },
    )
    assert corrected.status_code == 200 and corrected.json()["valid"]
    assert corrected.json()["mapping"]["[PERSON_NAME_1]"] == "vikram"


def test_intro_guard_does_not_block_ordinary_tasks():
    for text in [
        "I am a developer",
        "I am looking for work",
        "I'm from Chennai",
        "I am using Python",
        "Summarize a policy",
    ]:
        check_introduced_name(text, text)
    with pytest.raises(ValueError):
        check_introduced_name("My name is Maya Patel", "My name is Maya Patel")
    check_introduced_name("My name is Maya Patel", "My name is [PERSON_NAME_1]")
