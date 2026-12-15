"""Run the new hosted workflow with one disposable, synthetic normal-user account."""

import csv
import io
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
email = "codex-ui-check-" + secrets.token_hex(5) + "@example.com"
password = secrets.token_urlsafe(32)
account_id = None
report = {}
try:
    with httpx.Client(base_url=url, timeout=270) as client:
        response = client.post(
            "/api/auth/signup", json={"email": email, "password": password}
        )
        response.raise_for_status()
        user = response.json()
        assert user["role"] == "user"
        account_id = user["id"]
        response = client.get("/api/analytics/dashboard")
        response.raise_for_status()
        analytics = response.json()
        exported = client.get("/api/analytics/export?dataset=jobs")
        exported.raise_for_status()
        exported_rows = list(csv.DictReader(io.StringIO(exported.text)))
        assert len(exported_rows) == analytics["market"]["postings"]
        assert analytics["personal"]["total"] == 0
        report["analytics"] = {
            "postings": analytics["market"]["postings"],
            "companies": analytics["market"]["companies"],
            "skill_categories": analytics["market"]["distinct_skills"],
            "csv_rows": len(exported_rows),
        }
        print(json.dumps({"analytics": report["analytics"]}), flush=True)
        configurations = client.get("/api/settings/llm").json()["configurations"]
        selected = next(
            (row for row in configurations if row["is_primary"]),
            configurations[0] if configurations else None,
        )
        assert selected, "No tested configuration is available"
        began = time.monotonic()
        response = client.post(
            "/api/privacy/preview",
            json={"text": "Contact Maya Patel at maya@example.com."},
        )
        response.raise_for_status()
        preview = response.json()
        assert preview["valid"], "The model proposal failed source alignment"
        assert (
            "Maya Patel" not in preview["masked_text"]
            and "maya@example.com" not in preview["masked_text"]
        ), "Synthetic private fields were missed; do not forward"
        report["masking"] = {
            "provider": preview["provider"],
            "aliases": preview["aliases"],
            "seconds": round(time.monotonic() - began, 2),
        }
        print(json.dumps({"masking": report["masking"]}), flush=True)
        response = client.post(
            "/api/privacy/workflow",
            json={
                "preview_id": preview["preview_id"],
                "reviewed": True,
                "model_id": selected["id"],
            },
        )
        response.raise_for_status()
        result = response.json()
        logs = client.get("/api/logs")
        logs.raise_for_status()
        assert "Maya Patel" not in logs.text and "maya@example.com" not in logs.text
        report["workflow"] = {
            "model": result["model"],
            "tool_names": [call["tool"] for call in result["tool_calls"]],
            "has_answer": bool(result["answer"]),
            "trace_excludes_synthetic_originals": True,
        }
        assert result["tool_calls"], (
            "The selected model did not request the contact-check tool"
        )
        print(json.dumps({"workflow": report["workflow"]}), flush=True)
except Exception as error:
    report["error"] = type(error).__name__ + ": " + str(error)
    print(json.dumps({"error": report["error"]}), flush=True)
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
                and user.email.startswith("codex-ui-check-")
                and user.role == "user"
            )
            assert (
                db.query(models.Application)
                .filter(models.Application.user_id == account_id)
                .count()
                == 0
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
    (ROOT / "deployment/workspace-update-check.json").write_text(
        json.dumps(report, indent=2), encoding="utf-8"
    )
if "error" in report:
    raise SystemExit(1)
