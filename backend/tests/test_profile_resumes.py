"""Paused editing must not break Profile uploads or Current-resume lookup."""

from datetime import datetime, timezone

from app.core.config import Settings, settings
from app.db import SessionLocal
from app.models import ResumeVersion, UserProfile
from app.services.privacy import AliasRegistry
from app.services.resume_word import build_word
from app.services.tools import run_tool
from app.workspace_models import UsageBucket


def upload(client, name):
    data = build_word(f"Jack Smith\n\nPython and SQL. {name}")
    result = client.post(
        "/api/resume/upload",
        files={
            "file": (
                name + ".docx",
                data,
                "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
            )
        },
    )
    return result, data


def test_resume_editor_defaults_to_paused(monkeypatch):
    monkeypatch.delenv("RESUME_WORKSPACE_ENABLED", raising=False)
    assert Settings(_env_file=None).resume_workspace_enabled is False


def test_paused_editor_rejects_chat_saves_and_branches_before_quota(
    client, owner, monkeypatch
):
    monkeypatch.setattr(settings, "resume_workspace_enabled", False)
    for path, payload in [
        (
            "/api/agents/ask",
            {
                "message": "Edit this resume",
                "agent": "resume_tailor",
                "mask_pii": False,
            },
        ),
        ("/api/resume/save", {"content_text": "New content"}),
        ("/api/resume/agent-save", {"content_text": "New draft"}),
        ("/api/agents/branch", {"workspace": "resume", "before_trace_id": "missing"}),
        ("/api/demos", {"workspace": "resume", "source_id": "missing"}),
    ]:
        result = client.post(path, json=payload)
        assert result.status_code == 409, (path, result.text)
        assert "paused" in result.json()["detail"]
    assert "resume_tailor" not in client.get("/api/agents").json()
    assert client.get("/api/agents/tools?workspace=resume").status_code == 409
    with SessionLocal() as db:
        key = f"{owner['id']}:assistant requests:{datetime.now(timezone.utc).date().isoformat()}"
        assert db.get(UsageBucket, key) is None
        assert db.query(ResumeVersion).filter_by(user_id=owner["id"]).count() == 0


def test_three_profile_uploads_current_switch_download_and_lookup(
    client, owner, monkeypatch
):
    monkeypatch.setattr(settings, "resume_workspace_enabled", False)
    versions = [upload(client, name) for name in ("Alpha", "Beta", "Gamma")]
    assert all(response.status_code == 201 for response, _ in versions)
    assert upload(client, "Fourth")[0].status_code == 409
    first = versions[0][0].json()["id"]
    assert client.post(f"/api/resume/versions/{first}/activate").status_code == 200
    assert client.get("/api/resume/active").json()["id"] == first
    assert client.get("/api/profile").json()["resume_text"].endswith("Alpha")
    assert (
        client.post("/api/profile/from-resume").json()["suggestion"]["full_name"]
        == "Jack Smith"
    )
    assert (
        client.get(
            "/api/resume/download", params={"fmt": "docx", "version_id": first}
        ).content
        == versions[0][1]
    )
    with SessionLocal() as db:
        result, _ = run_tool(
            db, owner["id"], "get_resume", {}, AliasRegistry(), mask_pii=False
        )
        assert result["text"].endswith("Alpha")
        assert (
            db.query(ResumeVersion)
            .filter_by(user_id=owner["id"], is_active=True)
            .count()
            == 1
        )
        assert (
            db.query(UserProfile)
            .filter_by(user_id=owner["id"])
            .one()
            .resume_text.endswith("Alpha")
        )
    standard = {
        t["name"]
        for t in client.get("/api/agents/tools").json()["tools"]
        if t["available"]
    }
    private = {
        t["name"]
        for t in client.get("/api/agents/tools?workspace=privacy").json()["tools"]
    }
    assert (
        "get_resume" in standard
        and "edit_resume" not in standard
        and "get_resume" not in private
    )
    assert client.delete(f"/api/resume/versions/{first}").status_code == 409
    inactive = versions[1][0].json()["id"]
    assert client.delete(f"/api/resume/versions/{inactive}").status_code == 200
    assert upload(client, "Replacement")[0].status_code == 201
    assert len(client.get("/api/resume/versions").json()) == 3


def test_profile_resume_actions_remain_owned(client, owner, monkeypatch):
    monkeypatch.setattr(settings, "resume_workspace_enabled", False)
    result, _ = upload(client, "Owned")
    version = result.json()["id"]
    client.post(
        "/api/auth/signup",
        json={"email": "profile-other@example.com", "password": "testing-password"},
    )
    assert client.post(f"/api/resume/versions/{version}/activate").status_code == 404
    assert client.delete(f"/api/resume/versions/{version}").status_code == 404
    assert (
        client.get(
            "/api/resume/download", params={"fmt": "docx", "version_id": version}
        ).status_code
        == 404
    )
