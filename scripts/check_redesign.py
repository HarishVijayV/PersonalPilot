"""Hosted release check using synthetic data; never sends mail or edits connected files."""

import json
import secrets
import sys
from pathlib import Path

import httpx
from dotenv import dotenv_values
from sqlalchemy import create_engine, delete
from sqlalchemy.orm import Session

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "backend"))
from app.db import Base
from app import models, workspace_models

URL = "https://personalpilot-hv.vercel.app"
email = "personalpilot-release-" + secrets.token_hex(5) + "@example.com"
password = secrets.token_urlsafe(32)
account_id = None
report = {}
stage = "signup"


def checked(response):
    if not response.is_success:
        raise RuntimeError(
            f"HTTP {response.status_code} at {response.request.url.path}"
        )
    return response.json()


try:
    with httpx.Client(base_url=URL, timeout=270, headers={"Origin": URL}) as client:
        user = checked(
            client.post("/api/auth/signup", json={"email": email, "password": password})
        )
        account_id = user["id"]
        stage = "account_model"
        config = checked(client.get("/api/settings/llm"))
        selected = next(
            row
            for row in config["configurations"]
            if row["is_primary"] and row["tool_test_passed"]
        )
        checked(
            client.put(
                "/api/settings/llm/preference", json={"config_id": selected["id"]}
            )
        )
        assert (
            checked(client.get("/api/settings/llm"))["selected_config_id"]
            == selected["id"]
        )
        report[stage] = {"saved_in_sql": True, "model": selected["model"]}
        print(json.dumps({stage: report[stage]}), flush=True)
        stage = "collections"
        collection = checked(
            client.post("/api/collections", json={"name": "Synthetic release policy"})
        )
        empty = checked(
            client.post("/api/collections", json={"name": "Empty release collection"})
        )
        source = "Maya Patel owns this policy. Contact maya@example.com. Customer event logs are retained for exactly 45 days. Deletion exceptions require written approval."
        checked(client.patch("/api/profile", json={"full_name": "Maya Patel"}))
        doc = checked(
            client.post(
                "/api/documents/text",
                json={
                    "title": "Synthetic release policy",
                    "text": source,
                    "collection_id": collection["id"],
                },
            )
        )
        detail = checked(client.get("/api/documents/" + doc["id"]))
        checked(
            client.post(
                f"/api/documents/{doc['id']}/approve",
                json={
                    "masked_text": detail["masked_text"],
                    "known_names": ["Maya Patel"],
                },
            )
        )
        checked(client.post(f"/api/documents/{doc['id']}/index"))
        matches = checked(
            client.post(
                "/api/documents/search",
                json={
                    "query": "How long are customer event logs retained?",
                    "collection_ids": [collection["id"]],
                },
            )
        )
        assert matches["results"] and "45 days" in matches["results"][0]["text"]
        assert not checked(
            client.post(
                "/api/documents/search",
                json={"query": "retention", "collection_ids": [empty["id"]]},
            )
        )["results"]
        report[stage] = {
            "indexed": True,
            "retrieved": True,
            "empty_scope_stays_empty": True,
        }
        print(json.dumps({stage: report[stage]}), flush=True)
        stage = "standard_assistant"
        question = "Use search_documents on my selected policy. How many days are customer event logs retained? Cite the document."
        answer = checked(
            client.post(
                "/api/agents/ask",
                json={
                    "message": question,
                    "mask_pii": False,
                    "collection_ids": [collection["id"]],
                },
            )
        )
        assert "45" in answer["answer"] and answer["sources"]
        assert answer["model"] == selected["model"]
        report[stage] = {
            "cited_answer": True,
            "account_model_used": True,
            "tools": [item["tool"] for item in answer["tool_calls"]],
        }
        print(json.dumps({stage: report[stage]}), flush=True)
        stage = "protected_assistant"
        private_question = "Maya Patel at maya@example.com asks: use search_documents to find how long customer event logs are retained. Cite the policy. Also use validate_contact to check this email format without sending mail."
        preview = checked(
            client.post(
                "/api/privacy/preview",
                json={"text": private_question, "known_names": ["Maya Patel"]},
            )
        )
        qwen_valid = preview["valid"]
        report["qwen_preview"] = {
            "valid": qwen_valid,
            "task_preserved": "search_documents" in preview.get("masked_text", ""),
        }
        print(json.dumps({"qwen_preview": report["qwen_preview"]}), flush=True)
        # This synthetic fixture has exactly two known private spans. Review the
        # exact expected proposal rather than accepting a valid-but-overmasked task.
        expected = private_question.replace("Maya Patel", "[PERSON_NAME_1]").replace(
            "maya@example.com", "[EMAIL_1]"
        )
        corrected = preview.get("masked_text") != expected
        if corrected:
            preview = checked(
                client.post(
                    "/api/privacy/review",
                    json={"preview_id": preview["preview_id"], "masked_text": expected},
                )
            )
        assert (
            preview["valid"]
            and "maya@example.com" not in preview["masked_text"]
            and "Maya Patel" not in preview["masked_text"]
        ), "Reviewed preview must hide known synthetic contacts"
        protected = checked(
            client.post(
                "/api/agents/ask",
                json={
                    "message": private_question,
                    "mask_pii": True,
                    "privacy_preview_id": preview["preview_id"],
                    "reviewed": True,
                    "collection_ids": [collection["id"]],
                },
            )
        )
        report["protected_diagnostics"] = {
            "answer_has_fact": "45" in protected["answer"],
            "sources": len(protected["sources"]),
            "private_calls": len(protected.get("private_tool_trace") or []),
        }
        print(
            json.dumps({"protected_diagnostics": report["protected_diagnostics"]}),
            flush=True,
        )
        assert (
            "45" in protected["answer"]
            and protected["sources"]
            and protected["private_tool_trace"]
        )
        assert (
            "maya@example.com" not in protected["masked_prompt"]
            and protected["mapping"]
        )
        assert protected["model"] == selected["model"]
        contact_call = next(
            item
            for item in protected["private_tool_trace"]
            if item["tool"] == "validate_contact"
        )
        assert contact_call["resolved_arguments"]["email"] == "maya@example.com"
        assert contact_call["arguments"]["email"].startswith("[EMAIL_")
        assert "maya@example.com" not in json.dumps(contact_call["masked_result"])
        report[stage] = {
            "qwen_masker": preview["provider"],
            "qwen_proposal_valid": qwen_valid,
            "review_corrected_synthetic_proposal": corrected,
            "cited_answer": True,
            "mapping_scoped": True,
            "real_alias_argument_resolution": True,
            "actual_trace": True,
            "tools": [item["tool"] for item in protected["tool_calls"]],
        }
        print(json.dumps({stage: report[stage]}), flush=True)
        stage = "integrations"
        statuses = checked(client.get("/api/connectors/status"))
        assert not any(value["connected"] for value in statuses.values())
        assert checked(client.get("/api/actions")) == []
        assert checked(client.get("/api/calendar/events"))["events"] == []
        report[stage] = {
            "account_isolation": True,
            "cards": list(statuses),
            "no_external_writes": True,
        }
        stage = "cleanup_collection"
        checked(client.delete("/api/collections/" + collection["id"]))
        assert client.get("/api/documents/" + doc["id"]).status_code == 200
        report[stage] = {"documents_preserved": True}
        report["success"] = True
except Exception as error:
    report["failure"] = {
        "stage": stage,
        "error_type": type(error).__name__,
        "message": str(error)[:180],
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
                and user.email.startswith("personalpilot-release-")
                and user.role == "user"
            )
            for table in reversed(Base.metadata.sorted_tables):
                if "user_id" in table.c:
                    db.execute(delete(table).where(table.c.user_id == account_id))
            db.execute(
                delete(workspace_models.AppSetting).where(
                    workspace_models.AppSetting.key == "llm:user:" + account_id
                )
            )
            db.execute(
                delete(workspace_models.UsageBucket).where(
                    workspace_models.UsageBucket.key.like(account_id + ":%")
                )
            )
            db.execute(delete(models.User).where(models.User.id == account_id))
            db.commit()
        engine.dispose()
        report["synthetic_account_removed"] = True
    (ROOT / "deployment/redesign-check.json").write_text(
        json.dumps(report, indent=2), encoding="utf-8"
    )
if "failure" in report:
    raise SystemExit(1)
print(json.dumps(report), flush=True)
