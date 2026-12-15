"""Verify the hosted UI refresh using a disposable account and synthetic text only."""

import json
import secrets
import sys
import time
from pathlib import Path

import httpx
from dotenv import dotenv_values
from sqlalchemy import create_engine, delete
from sqlalchemy.orm import Session

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "backend"))
from app.db import Base
from app import models, workspace_models

url = "https://careerlens-workspace-hv.vercel.app"
email = "codex-refresh-" + secrets.token_hex(5) + "@example.com"
password = secrets.token_urlsafe(32)
account_id = None
report = {}
stage = "signup"


def checked(response):
    response.raise_for_status()
    return response.json()


try:
    with httpx.Client(base_url=url, timeout=270) as client:
        user = checked(
            client.post("/api/auth/signup", json={"email": email, "password": password})
        )
        account_id = user["id"]
        stage = "dashboard"
        summary = checked(client.get("/api/workspace/summary"))
        assert summary["applications"] == 0 and len(summary["activity"]) == 84
        report["dashboard"] = {"ready": True, "jobs": summary["jobs"]}
        print(json.dumps({stage: report[stage]}), flush=True)
        stage = "models"
        configs = checked(client.get("/api/settings/llm"))
        assert configs["can_manage"] is False
        selected = next(
            (row for row in configs["configurations"] if row["is_primary"]),
            configs["configurations"][0],
        )
        assert selected["tool_test_passed"] and selected["tested_at"]
        report["models"] = {
            "normal_user_can_choose": True,
            "tested_models": len(configs["configurations"]),
        }
        stage = "rag"
        checked(client.patch("/api/profile", json={"full_name": "Maya Patel"}))
        source = "Example retention policy. Contact Maya Patel at maya@example.com. Customer event logs are retained for exactly 45 days. Deletion requests need a review."
        document = checked(
            client.post(
                "/api/documents/text",
                json={"title": "Synthetic retention policy", "text": source},
            )
        )
        document_id = document["id"]
        detail = checked(client.get(f"/api/documents/{document_id}"))
        checked(
            client.post(
                f"/api/documents/{document_id}/approve",
                json={
                    "masked_text": detail["masked_text"],
                    "known_names": ["Maya Patel"],
                },
            )
        )
        checked(client.post(f"/api/documents/{document_id}/index"))
        evidence = checked(
            client.post(
                "/api/documents/search",
                json={
                    "query": "How long are customer logs retained?",
                    "document_ids": [document_id],
                },
            )
        )
        assert evidence["results"] and "45 days" in evidence["results"][0]["text"]
        answer = checked(
            client.post(
                "/api/agents/ask",
                json={
                    "message": "Use search_documents to find the retention period for customer event logs in my policy. Cite the evidence.",
                    "model_id": selected["id"],
                    "document_ids": [document_id],
                },
            )
        )
        assert answer["sources"] and "45" in answer["answer"]
        assert any(call["tool"] == "search_documents" for call in answer["tool_calls"])
        session_id = answer["conversation_id"]
        followup = checked(
            client.post(
                "/api/agents/ask",
                json={
                    "message": "What retention period did we just discuss? Reply with the number of days.",
                    "model_id": selected["id"],
                    "document_ids": [document_id],
                    "conversation_id": session_id,
                },
            )
        )
        assert "45" in followup["answer"] and followup["conversation_id"] == session_id
        history = checked(client.get(f"/api/conversations/{session_id}"))
        assert len(history["exchanges"]) == 2
        logs = client.get("/api/logs")
        logs.raise_for_status()
        assert "maya@example.com" not in logs.text and "Maya Patel" not in logs.text
        report["rag"] = {
            "retrieval_score": evidence["results"][0]["score"],
            "cited_answer": True,
            "tools": [call["tool"] for call in answer["tool_calls"]],
            "followup_context": True,
            "private_trace": True,
        }
        print(json.dumps({stage: report[stage]}), flush=True)
        stage = "mcp"
        key = checked(client.post("/api/mcp-keys"))
        headers = {
            "Authorization": "Bearer " + key["token"],
            "Accept": "application/json, text/event-stream",
        }
        initialized = checked(
            client.post(
                "/api/mcp",
                headers=headers,
                json={
                    "jsonrpc": "2.0",
                    "id": 1,
                    "method": "initialize",
                    "params": {
                        "protocolVersion": "2025-03-26",
                        "capabilities": {},
                        "clientInfo": {
                            "name": "synthetic-refresh-check",
                            "version": "1",
                        },
                    },
                },
            )
        )
        assert "result" in initialized
        listing = checked(
            client.post(
                "/api/mcp",
                headers=headers,
                json={"jsonrpc": "2.0", "id": 2, "method": "tools/list", "params": {}},
            )
        )
        names = sorted(tool["name"] for tool in listing["result"]["tools"])
        assert names == ["search_documents", "search_jobs"]
        called = checked(
            client.post(
                "/api/mcp",
                headers=headers,
                json={
                    "jsonrpc": "2.0",
                    "id": 3,
                    "method": "tools/call",
                    "params": {
                        "name": "search_documents",
                        "arguments": {"query": "customer logs retention"},
                    },
                },
            )
        )
        assert "45 days" in json.dumps(called) and "maya@example.com" not in json.dumps(
            called
        )
        checked(client.delete("/api/mcp-keys/" + key["id"]))
        report["mcp"] = {"tools": names, "masked_retrieval": True}
        print(json.dumps({stage: report[stage]}), flush=True)
        stage = "privacy"
        began = time.monotonic()
        preview = checked(
            client.post(
                "/api/privacy/preview",
                json={
                    "text": "Contact Maya Patel at maya@example.com.",
                    "known_names": ["Maya Patel"],
                },
            )
        )
        assert (
            preview["valid"]
            and "maya@example.com" not in preview["masked_text"]
            and "Maya Patel" not in preview["masked_text"]
        )
        result = checked(
            client.post(
                "/api/privacy/workflow",
                json={
                    "preview_id": preview["preview_id"],
                    "reviewed": True,
                    "model_id": selected["id"],
                },
            )
        )
        assert [call["tool"] for call in result["tool_calls"]] == ["validate_contact"]
        assert (
            result["tool_calls"][0]["resolved_arguments"]["email"] == "maya@example.com"
        )
        assert "maya@example.com" not in json.dumps(
            result["tool_calls"][0]["masked_result"]
        )
        assert "maya@example.com" in result["answer"]
        report["privacy"] = {
            "provider": preview["provider"],
            "aliases": len(preview["mapping"]),
            "tool": "validate_contact",
            "restored_answer": True,
            "seconds": round(time.monotonic() - began, 2),
        }
        print(json.dumps({stage: report[stage]}), flush=True)
except Exception as error:
    report["failure"] = {
        "stage": stage,
        "type": type(error).__name__,
        "http_status": (
            error.response.status_code
            if isinstance(error, httpx.HTTPStatusError)
            else None
        ),
    }
    print(json.dumps(report["failure"]), flush=True)
finally:
    if account_id:
        private = dotenv_values(ROOT / "deployment/.env")
        database_url = private["DATABASE_URL"].replace(
            "postgresql://", "postgresql+psycopg://", 1
        )
        assert "sslmode=verify-full" in database_url
        engine = create_engine(
            database_url,
            connect_args={
                "sslrootcert": str(ROOT / "backend/certs/supabase-ca.crt"),
                "prepare_threshold": None,
            },
        )
        with Session(engine) as db:
            user = db.get(models.User, account_id)
            assert (
                user
                and user.email == email
                and user.email.startswith("codex-refresh-")
                and user.role == "user"
            )
            for table in reversed(Base.metadata.sorted_tables):
                if "user_id" in table.c:
                    db.execute(delete(table).where(table.c.user_id == account_id))
            db.execute(
                delete(workspace_models.UsageBucket).where(
                    workspace_models.UsageBucket.key.like(account_id + ":%")
                )
            )
            db.execute(delete(models.User).where(models.User.id == account_id))
            db.commit()
        engine.dispose()
        report["synthetic_account_removed"] = True
    (ROOT / "deployment/ui-refresh-check.json").write_text(
        json.dumps(report, indent=2), encoding="utf-8"
    )
if "failure" in report:
    raise SystemExit(1)
