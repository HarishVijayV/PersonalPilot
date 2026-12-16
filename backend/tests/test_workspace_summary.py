import pytest
from sqlalchemy.exc import OperationalError

from app.routers import workspace
from app.db import SessionLocal
from app.models import Application, User
from app.workspace_models import Document, AgentTrace


class InterruptedSession:
    invalidated = 0

    def invalidate(self):
        self.invalidated += 1


def test_dashboard_read_recovers_once_from_a_broken_connection(monkeypatch):
    calls = []
    db = InterruptedSession()

    def read(user_id, session):
        calls.append(user_id)
        assert session is db
        if len(calls) == 1:
            raise OperationalError(
                "read", {}, RuntimeError("connection lost"), connection_invalidated=True
            )
        return {"documents": 2}

    monkeypatch.setattr(workspace, "_summary_data", read)
    assert workspace.summary(claims={"sub": "owner"}, db=db) == {"documents": 2}
    assert calls == ["owner", "owner"] and db.invalidated == 1


def test_dashboard_stops_after_a_second_connection_failure(monkeypatch):
    calls = []
    db = InterruptedSession()

    def read(*args):
        calls.append(True)
        raise OperationalError("read", {}, RuntimeError("database unavailable"))

    monkeypatch.setattr(workspace, "_summary_data", read)
    with pytest.raises(OperationalError):
        workspace.summary(claims={"sub": "owner"}, db=db)
    assert len(calls) == 2 and db.invalidated == 2


def test_dashboard_does_not_retry_unrelated_errors(monkeypatch):
    db = InterruptedSession()

    def read(*args):
        raise ValueError("unrelated failure")

    monkeypatch.setattr(workspace, "_summary_data", read)
    with pytest.raises(ValueError):
        workspace.summary(claims={"sub": "owner"}, db=db)
    assert db.invalidated == 0


def test_dashboard_snapshot_counts_only_owned_activity(client, owner):
    with SessionLocal() as db:
        other = User(
            email="summary-other@example.com", hashed_password="unused-test-hash"
        )
        db.add(other)
        db.flush()
        for uid in (owner["id"], other.id):
            db.add(
                Document(
                    user_id=uid,
                    title="Synthetic",
                    content_text="Policy",
                    content_hash=uid,
                    status="indexed",
                )
            )
            db.add(
                AgentTrace(
                    user_id=uid,
                    agent="assistant",
                    question="Synthetic",
                    answer="Synthetic",
                    tools=[],
                    sources=[],
                    elapsed_ms=1,
                    status="completed",
                )
            )
            db.add(
                Application(
                    user_id=uid, company="Synthetic", role="Engineer", status="applied"
                )
            )
        db.commit()
    response = client.get("/api/workspace/summary")
    assert response.status_code == 200, response.text
    data = response.json()
    assert data["documents"] == 1 and data["applications"] == 1
    assert (
        len(data["activity"]) == 182
        and sum(day["count"] for day in data["activity"]) == 2
    )
