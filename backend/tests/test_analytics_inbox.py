from datetime import datetime, timedelta, timezone

import pytest

from app.db import SessionLocal
from app.models import Application, ApplicationEvent
from app.workspace_models import JobPosting
from app.routers.inbox import propose
from app.routers.jobs import posting_month


@pytest.mark.parametrize(
    "subject,snippet,expected",
    [
        (
            "Complete your online assessment",
            "Thank you for applying. Your recruiter will help.",
            "assessment",
        ),
        (
            "Invitation to the next round",
            "Your application was received.",
            "next_round",
        ),
        (
            "Schedule your interview",
            "We have an opportunity for you.",
            "interview_invite",
        ),
        (
            "Unfortunately we need to reschedule",
            "Please share your interview availability.",
            "interview_invite",
        ),
        (
            "Application update",
            "We are not moving forward with your application.",
            "rejected",
        ),
        ("Offer letter", "We are pleased to offer employment.", "offer"),
        ("Next steps", "Thanks for the update.", None),
    ],
)
def test_inbox_progression_phrases(subject, snippet, expected):
    assert propose(subject, snippet) == expected


def test_analytics_filters_skill_counts_event_dedup_and_csv_scope(client, owner):
    start = datetime(2026, 12, 1, tzinfo=timezone.utc)
    with SessionLocal() as db:
        db.add_all(
            [
                JobPosting(
                    posting_id="job-1",
                    title="Data Analyst",
                    company_name="Example",
                    location="Remote",
                    source="Feed A",
                    url="https://example.com/1",
                    remote=True,
                    required_skills=["Python", "python", "SQL"],
                    posted_month=202612,
                ),
                JobPosting(
                    posting_id="job-2",
                    title="Engineer",
                    company_name="Other",
                    location="Berlin",
                    source="Feed B",
                    url="https://example.com/2",
                    remote=False,
                    required_skills=["Python"],
                    posted_month=12,
                ),
                JobPosting(
                    posting_id="fake",
                    title="Synthetic",
                    company_name="Fake",
                    source="Synthetic",
                    url="https://example.com/3",
                    is_real=False,
                ),
            ]
        )
        application = Application(
            user_id=owner["id"],
            company="Example",
            status="next_round",
            applied_at=start,
            resume_version="v1",
        )
        db.add(application)
        db.flush()
        db.add_all(
            [
                ApplicationEvent(
                    application_id=application.id, status="applied", occurred_at=start
                ),
                ApplicationEvent(
                    application_id=application.id,
                    status="assessment",
                    occurred_at=start + timedelta(days=2),
                ),
                ApplicationEvent(
                    application_id=application.id,
                    status="next_round",
                    occurred_at=start + timedelta(days=3),
                ),
            ]
        )
        db.commit()
    result = client.get("/api/analytics/dashboard")
    assert result.status_code == 200, result.text
    data = result.json()
    assert data["market"]["postings"] == 2 and data["market"]["remote_percent"] == 50
    assert (
        next(r for r in data["market"]["skills"] if r["label"] == "Python")["count"]
        == 2
    )
    assert (
        data["personal"]["positive_responses"] == 1
        and data["personal"]["median_response_days"] == 2
    )
    assert data["personal"]["resume_versions"][0]["response_interval_95"][1] <= 100
    filtered = client.get(
        "/api/analytics/dashboard?source=Feed%20A&work_mode=remote"
    ).json()
    assert filtered["market"]["postings"] == 1
    export = client.get("/api/analytics/export?source=Feed%20A&dataset=jobs")
    assert (
        "Data Analyst" in export.text
        and "Engineer" not in export.text
        and "Synthetic" not in export.text
    )
    client.post(
        "/api/auth/signup",
        json={"email": "other@example.com", "password": "testing-password"},
    )
    assert client.get("/api/analytics/dashboard").json()["personal"]["total"] == 0
    assert (
        "Example" not in client.get("/api/analytics/export?dataset=applications").text
    )
    client.post("/api/applications", json={"company": "=FORMULA()", "role": "Analyst"})
    assert (
        "'=FORMULA()" in client.get("/api/analytics/export?dataset=applications").text
    )


def test_ingestion_preserves_source_year_and_month():
    assert posting_month({"publication_date": "2025-12-02T10:00:00Z"}) == 202512


def test_location_filters_dashboard_and_export_with_literal_matching(client, owner):
    with SessionLocal() as db:
        db.add_all(
            [
                JobPosting(
                    posting_id="berlin",
                    title="Python Analyst",
                    company_name="A",
                    location="Berlin, Germany",
                    source="Feed A",
                    url="https://example.com/berlin",
                ),
                JobPosting(
                    posting_id="seattle",
                    title="Python Analyst",
                    company_name="B",
                    location="Seattle, USA",
                    source="Feed A",
                    url="https://example.com/seattle",
                ),
                JobPosting(
                    posting_id="literal",
                    title="Analyst",
                    company_name="C",
                    location="Area_1",
                    source="Feed A",
                    url="https://example.com/literal",
                ),
                JobPosting(
                    posting_id="wildcard",
                    title="Analyst",
                    company_name="D",
                    location="AreaX1",
                    source="Feed A",
                    url="https://example.com/wildcard",
                ),
            ]
        )
        db.commit()
    parameters = {"location": "BERLIN", "q": "Python", "source": "Feed A"}
    response = client.get("/api/analytics/dashboard", params=parameters)
    assert response.status_code == 200, response.text
    data = response.json()
    assert data["market"]["postings"] == 1
    assert data["market"]["locations"] == [{"label": "Berlin, Germany", "count": 1}]
    assert "Seattle, USA" in data["available_locations"]
    exported = client.get(
        "/api/analytics/export", params={**parameters, "dataset": "jobs"}
    )
    assert "Berlin, Germany" in exported.text and "Seattle" not in exported.text
    assert (
        client.get("/api/analytics/dashboard", params={"location": "Area_1"}).json()[
            "market"
        ]["postings"]
        == 1
    )
    assert (
        client.get(
            "/api/analytics/dashboard", params={"location": "not-a-location"}
        ).json()["market"]["postings"]
        == 0
    )


def test_inbox_suggests_existing_application_and_preserves_received_date(
    client, owner, monkeypatch
):
    from app.core.crypto import encrypt
    from app.models import GoogleCredential
    from app.routers import inbox

    with SessionLocal() as db:
        application = Application(
            user_id=owner["id"],
            company="Example Company",
            role="Analyst",
            status="applied",
        )
        db.add(application)
        db.add(
            GoogleCredential(
                user_id=owner["id"],
                google_email="demo@example.com",
                encrypted_refresh_token=encrypt("fake"),
            )
        )
        db.commit()
        application_id = application.id

    async def token(*args):
        return "fake"

    async def messages(*args):
        return [
            {
                "message_id": "assessment-1",
                "subject": "Example Company online assessment",
                "sender": "Recruiter <recruiter@example.com>",
                "date": "Wed, 02 Dec 2026 10:00:00 +0000",
                "snippet": "Please complete the assessment. Thank you for applying.",
            }
        ]

    monkeypatch.setattr(inbox, "access_token", token)
    monkeypatch.setattr(inbox, "fetch_messages", messages)
    assert client.post("/api/applications/sync-inbox").json()["new_candidates"] == 1
    candidate = client.get("/api/applications/inbox-candidates").json()[0]
    assert (
        candidate["proposed_status"] == "assessment"
        and candidate["suggested_application_id"] == application_id
    )
    result = client.post(
        f"/api/applications/inbox-candidates/{candidate['id']}/review",
        json={
            "action": "approve",
            "application_id": application_id,
            "status": "assessment",
        },
    )
    assert result.status_code == 200, result.text
    with SessionLocal() as db:
        assert db.query(Application).count() == 1
        event = db.query(ApplicationEvent).one()
        assert event.status == "assessment" and event.occurred_at.day == 2
    # Same OAuth application, separate least-privilege grants, with the connected account suggested.
    from urllib.parse import parse_qs, urlsplit
    from app.core.config import settings

    monkeypatch.setattr(settings, "google_client_id", "test-oauth-client")
    monkeypatch.setattr(settings, "google_client_secret", "test-oauth-secret")
    connected = client.get("/api/drive/connect")
    assert connected.status_code == 200, connected.text
    auth = connected.json()["authorization_url"]
    params = parse_qs(urlsplit(auth).query)
    assert params["login_hint"] == ["demo@example.com"]
    assert "drive.file" in params["scope"][0] and "gmail" not in params["scope"][0]
