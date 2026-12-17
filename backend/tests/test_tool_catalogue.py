"""The tool menu follows planner permissions without exposing account secrets."""

from app.core.crypto import encrypt
from app.db import SessionLocal
from app.routers.assistant import AGENTS, planner_functions
from app.workspace_models import DriveCredential, ServiceCredential


def names(response, available_only=True):
    assert response.status_code == 200, response.text
    return {
        item["name"] for item in response.json()["tools"]
        if not available_only or item["available"]
    }


def connect_fixtures(user_id):
    with SessionLocal() as db:
        db.add(DriveCredential(user_id=user_id, encrypted_refresh_token=encrypt("fixture-private-drive-token")))
        for service in ("github", "calendar", "contacts", "gmail_send"):
            db.add(ServiceCredential(user_id=user_id, service=service, encrypted_access_token=encrypt("fixture-private-service-token")))
        db.commit()


def test_tools_require_login_and_a_known_workspace(client, owner):
    assert client.get("/api/agents/tools?workspace=unknown").status_code == 422
    client.cookies.clear()
    assert client.get("/api/agents/tools").status_code == 401


def test_internal_catalogue_matches_each_workspace(client, owner):
    assert names(client.get("/api/agents/tools?workspace=assistant")) == set(AGENTS["assistant"]["tools"])
    assert names(client.get("/api/agents/tools?workspace=resume")) == {"get_resume", "edit_resume", "get_job", "search_jobs", "search_documents"}
    assert names(client.get("/api/agents/tools?workspace=privacy")) == set(AGENTS["assistant"]["tools"]) - {"read_memory", "get_resume"}


def test_disconnected_tools_stay_visible_without_becoming_executable(client, owner):
    response = client.get("/api/agents/tools")
    tools = {item["name"]: item for item in response.json()["tools"]}
    for name in ("drive_files", "google_read_sheet", "contacts_search", "propose_gmail_send", "github_read_file"):
        assert name in tools and tools[name]["available"] is False
        assert tools[name]["connect_url"].startswith("/settings#")
    assert tools["validate_contact"]["available"] is True
    assert tools["validate_contact"]["connect_url"] is None
    with SessionLocal() as db:
        executable = {tool["name"] for tool in planner_functions(db, owner["id"], "assistant", False)}
    assert executable == names(response)
    assert not {"github_read_file", "propose_gmail_send"} & executable
    private = names(client.get("/api/agents/tools?workspace=privacy"), available_only=False)
    assert "propose_gmail_send" in private
    assert not {"drive_files", "github_read_file", "read_memory", "get_resume"} & private


def test_connected_tools_respect_privacy_and_resume_boundaries(client, owner):
    connect_fixtures(owner["id"])
    standard = client.get("/api/agents/tools?workspace=assistant")
    private = client.get("/api/agents/tools?workspace=privacy")
    assert {"drive_files", "google_read_document", "contacts_search", "calendar_events", "github_read_file", "read_memory"} <= names(standard)
    assert not {"drive_files", "google_read_document", "contacts_search", "calendar_events", "github_read_file", "read_memory"} & names(private)
    writes = {"propose_gmail_send", "propose_docs_edit", "propose_sheets_edit", "propose_calendar_create", "propose_calendar_update", "propose_github_edit", "propose_github_rename"}
    assert writes <= names(standard)
    assert writes <= names(private)
    assert names(client.get("/api/agents/tools?workspace=resume")) == set(AGENTS["resume_tailor"]["tools"])
    assert all(tool["requires_approval"] == tool["name"].startswith("propose_") for tool in standard.json()["tools"])
    assert all(set(tool) == {"name", "description", "service", "requires_approval", "available", "connect_url"} for tool in standard.json()["tools"])
    assert "fixture-private" not in standard.text


def test_other_accounts_do_not_inherit_connected_tools(client, owner):
    connect_fixtures(owner["id"])
    assert "github_repositories" in names(client.get("/api/agents/tools"))
    signup = client.post("/api/auth/signup", json={"email": "tools-other@example.com", "password": "testing-password"})
    assert signup.status_code == 201
    assert names(client.get("/api/agents/tools")) == set(AGENTS["assistant"]["tools"])
    assert names(client.get("/api/agents/tools?workspace=privacy")) == set(AGENTS["assistant"]["tools"]) - {"read_memory", "get_resume"}
    disconnected = client.get("/api/agents/tools")
    assert "github_repositories" in names(disconnected, available_only=False)
    assert "fixture-private" not in disconnected.text
