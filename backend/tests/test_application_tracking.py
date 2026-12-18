from app.db import SessionLocal
from app.models import Application, ApplicationEvent
from app.core.crypto import encrypt
from app.workspace_models import FollowupProposal, JobPosting


def test_repeated_tracking_returns_one_record_and_preserves_progress(client, owner):
    payload = {"company": "Example", "role": "Analyst", "posting_id": "feed-job-123"}
    first = client.post("/api/applications", json=payload)
    assert first.status_code == 201
    application_id = first.json()["id"]
    assert client.patch(f"/api/applications/{application_id}", json={"status": "assessment"}).status_code == 200
    for _ in range(3):
        result = client.post("/api/applications", json={**payload, "posting_id": " feed-job-123 ", "status": "applied"})
        assert result.status_code == 200 and result.json()["id"] == application_id
        assert result.json()["status"] == "assessment"
    with SessionLocal() as db:
        assert db.query(Application).filter_by(user_id=owner["id"]).count() == 1
        assert db.query(ApplicationEvent).filter_by(application_id=application_id).count() == 2
    assert client.get("/api/applications/funnel").json()["total_applications"] == 1


def test_same_posting_can_be_tracked_by_different_accounts(client, owner):
    payload = {"company": "Example", "posting_id": "shared-public-job"}
    first = client.post("/api/applications", json=payload).json()
    client.cookies.clear()
    assert client.post("/api/auth/signup", json={"email": "other-tracker@example.com", "password": "test-passphrase-2026"}).status_code == 201
    second = client.post("/api/applications", json=payload)
    assert second.status_code == 201 and second.json()["id"] != first["id"]
    assert len(client.get("/api/applications").json()) == 1


def test_manual_entries_and_distinct_postings_remain_separate(client, owner):
    for posting in (None, None, "posting-a", "posting-b"):
        assert client.post("/api/applications", json={"company": "Same company", "role": "Analyst", "posting_id": posting}).status_code == 201
    assert len(client.get("/api/applications").json()) == 4


def test_tracker_includes_original_job_link_and_handles_missing_or_unsafe_sources(client, owner):
    with SessionLocal() as db:
        db.add_all([
            JobPosting(posting_id="linked-job", title="Analyst", company_name="Example", source="Fixture", url="https://example.com/jobs/analyst", description="Synthetic"),
            JobPosting(posting_id="unsafe-job", title="Analyst", company_name="Example", source="Fixture", url="javascript:alert(1)", description="Synthetic"),
        ])
        db.commit()
    for posting in ("linked-job", "unsafe-job", "missing-job", None):
        assert client.post("/api/applications", json={"company": "Example", "posting_id": posting}).status_code == 201
    rows = {item["posting_id"]: item for item in client.get("/api/applications").json()}
    assert rows["linked-job"]["job_url"] == "https://example.com/jobs/analyst"
    assert all(rows[key]["job_url"] is None for key in ("unsafe-job", "missing-job", None))
    assert client.patch("/api/applications/" + rows["linked-job"]["id"], json={"status": "assessment"}).status_code == 200
    linked = next(item for item in client.get("/api/applications").json() if item["posting_id"] == "linked-job")
    assert linked["job_url"] == "https://example.com/jobs/analyst"


def test_delete_removes_owned_history_and_drafts_and_allows_tracking_again(client, owner):
    with SessionLocal() as db:
        db.add(JobPosting(posting_id="delete-job", title="Analyst", source="Fixture", url="https://example.com/delete-job"))
        db.commit()
    payload = {"company": "Remove me", "posting_id": "delete-job"}
    target = client.post("/api/applications", json=payload).json()["id"]
    kept = client.post("/api/applications", json={"company": "Keep me"}).json()["id"]
    assert client.patch(f"/api/applications/{target}", json={"status": "assessment"}).status_code == 200
    with SessionLocal() as db:
        db.add_all([
            FollowupProposal(user_id=owner["id"], application_id=target, encrypted_payload=encrypt('{"text":"Delete this draft"}')),
            FollowupProposal(user_id=owner["id"], application_id=kept, encrypted_payload=encrypt('{"text":"Keep this draft"}')),
        ])
        db.commit()
    result = client.delete(f"/api/applications/{target}")
    assert result.status_code == 200 and result.json()["deleted"]
    with SessionLocal() as db:
        assert db.get(Application, target) is None
        assert db.query(ApplicationEvent).filter_by(application_id=target).count() == 0
        assert db.query(FollowupProposal).filter_by(application_id=target).count() == 0
        assert db.get(JobPosting, "delete-job") is not None
        assert db.query(ApplicationEvent).filter_by(application_id=kept).count() == 1
        assert db.query(FollowupProposal).filter_by(application_id=kept).count() == 1
    assert client.get("/api/applications/funnel").json()["total_applications"] == 1
    again = client.post("/api/applications", json=payload)
    assert again.status_code == 201 and again.json()["id"] != target


def test_delete_requires_signin_and_application_ownership(client, owner):
    target = client.post("/api/applications", json={"company": "Owner's entry"}).json()["id"]
    cookies = dict(client.cookies)
    client.cookies.clear()
    assert client.delete(f"/api/applications/{target}").status_code == 401
    client.post("/api/auth/signup", json={"email": "foreign-delete@example.com", "password": "testing-passphrase-2026"})
    assert client.delete(f"/api/applications/{target}").status_code == 404
    client.cookies.clear(); client.cookies.update(cookies)
    assert client.delete(f"/api/applications/{target}").status_code == 200
    assert client.delete(f"/api/applications/{target}").status_code == 404
