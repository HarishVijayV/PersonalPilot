import io
import json
from types import SimpleNamespace

import pytest
from reportlab.pdfgen import canvas

from app.db import SessionLocal
from app.models import ResumeVersion
from app.services import llm
from app.services.resume_editor import extract_draft

LATEX = r"""\documentclass{article}
\begin{document}
\textbf{Maya Patel}
Python and SQL experience.
\end{document}"""


@pytest.mark.parametrize(
    "answer",
    [
        "```latex\n\\section{Fragment}\n```",
        "```latex\n" + LATEX + "x" * 100_000 + "\n```",
        "```resume\n" + "x" * 50_001 + "\n```",
        "```python\nprint('not a resume')\n```",
    ],
)
def test_invalid_or_oversize_drafts_are_not_saved(answer):
    assert extract_draft(answer) is None


def test_latex_version_review_exports_and_ownership(client, owner):
    first = client.post(
        "/api/resume/upload",
        files={"file": ("resume.tex", LATEX.encode(), "text/plain")},
    )
    assert first.status_code == 201, first.text
    first_id = first.json()["id"]
    second = client.post(
        "/api/resume/save", json={"content_text": "Revised resume", "label": "Revised"}
    )
    assert second.status_code == 201
    assert (
        client.get(f"/api/resume/versions/{first_id}").json()["content_latex"] == LATEX
    )
    assert client.get("/api/resume/active").json()["id"] == second.json()["id"]
    assert (
        client.get(f"/api/resume/download?fmt=tex&version_id={first_id}").text == LATEX
    )
    pdf = client.get(f"/api/resume/download?fmt=pdf&version_id={first_id}")
    assert pdf.status_code == 200 and pdf.content.startswith(b"%PDF")
    client.post(
        "/api/auth/signup",
        json={"email": "other-resume@example.com", "password": "testing-password"},
    )
    assert client.get(f"/api/resume/versions/{first_id}").status_code == 404
    assert (
        client.get(f"/api/resume/download?fmt=tex&version_id={first_id}").status_code
        == 404
    )
    assert client.post(f"/api/resume/versions/{first_id}/activate").status_code == 404


def test_archived_original_pdf_is_preserved(client, owner):
    output = io.BytesIO()
    pdf = canvas.Canvas(output)
    pdf.drawString(72, 700, "Maya Patel - Python developer")
    pdf.save()
    original = output.getvalue()
    version = client.post(
        "/api/resume/upload",
        files={"file": ("resume.pdf", original, "application/pdf")},
    ).json()
    assert version["source_format"] == "pdf"
    client.post("/api/resume/save", json={"content_text": "Updated text"})
    downloaded = client.get(f"/api/resume/download?fmt=pdf&version_id={version['id']}")
    assert downloaded.content == original


def test_ai_reads_latex_and_saves_inactive_draft(client, owner, monkeypatch):
    active = client.post(
        "/api/resume/upload",
        files={"file": ("resume.tex", LATEX.encode(), "text/plain")},
    ).json()
    captured = []

    async def chat(db, messages, schemas, *args):
        captured.append(json.loads(json.dumps(messages)))
        assert "get_resume" in {s["function"]["name"] for s in schemas}
        if len(captured) == 1:
            return {
                "role": "assistant",
                "tool_calls": [
                    {
                        "id": "resume",
                        "type": "function",
                        "function": {"name": "get_resume", "arguments": "{}"},
                    }
                ],
            }, SimpleNamespace(model="test")
        return {
            "role": "assistant",
            "content": f"Review this draft:\n```latex\n{LATEX}\n```",
        }, SimpleNamespace(model="test")

    monkeypatch.setattr(llm, "chat", chat)
    reply = client.post(
        "/api/agents/ask",
        json={
            "message": "Improve my resume",
            "agent": "resume_tailor",
            "mask_pii": False,
        },
    )
    assert reply.status_code == 200, reply.text
    tool_result = next(message for message in captured[1] if message["role"] == "tool")
    assert json.loads(tool_result["content"])["latex"] == LATEX
    draft_id = reply.json()["resume_draft_id"]
    assert draft_id and draft_id != active["id"]
    draft = client.get(f"/api/resume/versions/{draft_id}").json()
    assert draft["content_latex"] == LATEX and not draft["is_active"]
    assert client.get("/api/resume/active").json()["id"] == active["id"]
    assert client.post(f"/api/resume/versions/{draft_id}/activate").status_code == 200
    assert client.get("/api/resume/active").json()["id"] == draft_id


def test_capacity_protects_manual_upload_and_ai_saves(client, owner, monkeypatch):
    with SessionLocal() as db:
        db.add_all(
            [
                ResumeVersion(
                    user_id=owner["id"],
                    label=f"Version {i}",
                    content_text="Resume",
                    is_active=i == 0,
                )
                for i in range(30)
            ]
        )
        db.commit()
    assert (
        client.post("/api/resume/save", json={"content_text": "New resume"}).status_code
        == 409
    )
    assert (
        client.post(
            "/api/resume/upload",
            files={"file": ("resume.txt", b"New resume", "text/plain")},
        ).status_code
        == 409
    )
    assert (
        client.post(
            "/api/resume/agent-save", json={"content_text": "Draft"}
        ).status_code
        == 409
    )

    async def chat(*args):
        return {
            "role": "assistant",
            "content": "```resume\nMaya - revised resume\n```",
        }, SimpleNamespace(model="test")

    monkeypatch.setattr(llm, "chat", chat)
    reply = client.post(
        "/api/agents/ask",
        json={"message": "Rewrite", "agent": "resume_tailor", "mask_pii": False},
    )
    assert reply.status_code == 200, reply.text
    assert reply.json()["resume_draft_id"] is None
    assert "30 resume versions" in reply.json()["resume_draft_notice"]
    with SessionLocal() as db:
        assert db.query(ResumeVersion).filter_by(user_id=owner["id"]).count() == 30


def test_latex_save_derives_matching_text_and_empty_save_rejected(client, owner):
    assert (
        client.post("/api/resume/save", json={"content_text": "   "}).status_code == 422
    )
    saved = client.post(
        "/api/resume/save", json={"content_text": "Stale text", "content_latex": LATEX}
    )
    assert saved.status_code == 201
    active = client.get("/api/resume/active").json()
    assert (
        "Maya Patel" in active["content_text"]
        and "Stale text" not in active["content_text"]
    )


def test_resume_has_a_larger_bounded_output_budget_than_standard_chat(
    client, owner, monkeypatch
):
    from datetime import datetime, timezone
    from app.core.crypto import encrypt
    from app.workspace_models import LLMConfiguration

    with SessionLocal() as db:
        db.add(
            LLMConfiguration(
                name="Test model",
                provider="fireworks",
                model="fixture",
                encrypted_key=encrypt("test-only-key"),
                key_fingerprint="fixture",
                is_primary=True,
                tested_at=datetime.now(timezone.utc),
                tool_test_passed=True,
            )
        )
        db.commit()
    budgets = []

    async def send(provider, key, model, messages, tools, **kwargs):
        budgets.append(kwargs["max_tokens"])
        return {"role": "assistant", "content": "Which resume change would you like?"}

    monkeypatch.setattr(llm, "send", send)
    for agent in ("assistant", "resume_tailor"):
        response = client.post(
            "/api/agents/ask",
            json={"message": "Hello", "agent": agent, "mask_pii": False},
        )
        assert response.status_code == 200, response.text
    assert budgets == [1800, 6000]
