"""Hosted OCR → review → retrieval → cited answer using a disposable account."""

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

email = "codex-image-" + secrets.token_hex(5) + "@example.com"
account_id = None
report = {}
stage = "signup"


def checked(response):
    response.raise_for_status()
    return response.json()


try:
    with httpx.Client(
        base_url="https://careerlens-workspace-hv.vercel.app", timeout=270
    ) as client:
        user = checked(
            client.post(
                "/api/auth/signup",
                json={"email": email, "password": secrets.token_urlsafe(32)},
            )
        )
        account_id = user["id"]
        stage = "image_ocr"
        began = time.monotonic()
        with (ROOT / "deployment/image-upload-check.png").open("rb") as image:
            document = checked(
                client.post(
                    "/api/documents/upload",
                    files={"file": ("Synthetic policy.png", image, "image/png")},
                )
            )
        assert document["source"] == "image_ocr" and not document["approved"]
        document_id = document["id"]
        detail = checked(client.get(f"/api/documents/{document_id}"))
        assert "45 days" in detail["text"] and "maya@example.com" in detail["text"]
        assert "maya@example.com" not in detail["masked_text"]
        report["image_ocr"] = {
            "extracted_period": 45,
            "source": "image_ocr",
            "requires_review": True,
            "seconds": round(time.monotonic() - began, 2),
        }
        print(json.dumps(report), flush=True)
        stage = "image_rag"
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
        retrieval = checked(
            client.post(
                "/api/documents/search",
                json={
                    "query": "How long should customer logs be kept?",
                    "document_ids": [document_id],
                },
            )
        )
        assert retrieval["results"] and "45 days" in retrieval["results"][0]["text"]
        answer = checked(
            client.post(
                "/api/agents/ask",
                json={
                    "message": "Search my uploaded policy image text and tell me the customer log retention period. Cite its evidence.",
                    "document_ids": [document_id],
                },
            )
        )
        assert "45" in answer["answer"] and answer["sources"]
        report["image_rag"] = {
            "retrieval_score": retrieval["results"][0]["score"],
            "cited_answer": True,
            "tool_names": [call["tool"] for call in answer["tool_calls"]],
        }
        stage = "google"
        status = checked(client.get("/api/auth/google/signin-status"))
        signin = client.get("/api/auth/google/signin", follow_redirects=False)
        assert (
            signin.status_code == 307
            and "accounts.google.com" in signin.headers["location"]
            and "gmail.readonly" not in signin.headers["location"]
        )
        report["google"] = {
            "configured": status["configured"],
            "identity_only_redirect": True,
            "actual_user_consent": "pending",
        }
        print(json.dumps(report), flush=True)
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
                and user.email.startswith("codex-image-")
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
    (ROOT / "deployment/image-upload-result.json").write_text(
        json.dumps(report, indent=2), encoding="utf-8"
    )
if "failure" in report:
    raise SystemExit(1)
