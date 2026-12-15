"""Exercise the real deployed application using a disposable synthetic owner.

The script never prints credentials. Cloud cleanup removes only its own newly
created test account and records; saved tested model connections are retained.
"""

import argparse
import json
import secrets
import sys
from pathlib import Path

import httpx
from dotenv import dotenv_values

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "backend"))


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--url", default="https://careerlens-workspace-hv.vercel.app")
    parser.add_argument("--skip-llm", action="store_true")
    args = parser.parse_args()
    private = dotenv_values(ROOT / "deployment/.env")
    results = {}
    with httpx.Client(
        base_url=args.url, timeout=270, headers={"Origin": args.url}
    ) as client:

        def call(method, path, **kwargs):
            response = client.request(method, "/api" + path, **kwargs)
            if response.status_code >= 400:
                detail = (
                    response.json().get("detail", "Request failed")
                    if "application/json" in response.headers.get("content-type", "")
                    else "Non-JSON response"
                )
                raise RuntimeError(f"{path}: HTTP {response.status_code}: {detail}")
            return response.json()

        status = call("GET", "/auth/setup-status")
        state_path = (
            ROOT
            / "deployment"
            / (
                "smoke-local-state.private.json"
                if "localhost" in args.url
                else "smoke-state.private.json"
            )
        )
        if status["needs_setup"]:
            password = secrets.token_urlsafe(32)
            owner = call(
                "POST",
                "/auth/bootstrap",
                json={
                    "email": "codex.smoke@example.com",
                    "password": password,
                    "setup_token": private["ADMIN_SETUP_TOKEN"],
                },
            )
            state_path.write_text(
                json.dumps(
                    {"user_id": owner["id"], "url": args.url, "password": password}
                ),
                encoding="utf-8",
            )
        else:
            state = json.loads(state_path.read_text(encoding="utf-8"))
            if state["url"] != args.url or not state.get("password"):
                raise RuntimeError(
                    "An owner already exists. Refusing to change an existing account."
                )
            owner = call(
                "POST",
                "/auth/login",
                json={
                    "email": "codex.smoke@example.com",
                    "password": state["password"],
                },
            )
            assert owner["id"] == state["user_id"]
        print("Created disposable smoke-test owner.", flush=True)
        call(
            "PATCH",
            "/profile",
            json={"full_name": "Maya Patel", "skills": "Python, SQL"},
        )
        results["auth_profile"] = call("GET", "/auth/me")["role"] == "superadmin"
        document = call(
            "POST",
            "/documents/text",
            json={
                "title": "Synthetic retention policy",
                "text": "Maya Patel owns this policy. Contact maya@example.com. Reports must be deleted after 45 days. Exceptions need written approval.",
            },
        )
        detail = call("GET", "/documents/" + document["id"])
        assert (
            "maya@example.com" not in detail["masked_text"]
            and "Maya Patel" not in detail["masked_text"]
        )
        call(
            "POST",
            f"/documents/{document['id']}/approve",
            json={"masked_text": detail["masked_text"]},
        )
        try:
            call("POST", f"/documents/{document['id']}/index")
        except RuntimeError:
            print(
                "Embedding diagnostic:",
                call("POST", "/settings/embeddings/test"),
                flush=True,
            )
            raise
        retrieved = call(
            "POST",
            "/documents/search",
            json={"query": "When should reports be deleted?"},
        )
        results["live_vector_retrieval"] = (
            retrieved["results"][0]["document_id"] == document["id"]
        )
        print(
            "Document upload, privacy review and real vector retrieval passed.",
            flush=True,
        )
        resume = call(
            "POST",
            "/resume/save",
            json={
                "content_text": "Maya Patel\nmaya@example.com\nSkills: Python, SQL\nBuilt a SQL reporting dashboard.",
                "label": "Synthetic smoke resume",
            },
        )
        pdf = client.get("/api/resume/download?fmt=pdf")
        results["resume_pdf"] = pdf.status_code == 200 and pdf.content.startswith(
            b"%PDF"
        )
        previous_applications = len(call("GET", "/applications"))
        application = call(
            "POST",
            "/applications",
            json={
                "company": "Synthetic Example",
                "role": "Data Engineer",
                "resume_version": resume["id"],
            },
        )
        results["sql_funnel"] = (
            call("GET", "/applications/funnel")["total_applications"]
            == previous_applications + 1
        )
        call("POST", "/memory", json={"content": "Prefer Python and SQL roles."})
        key = call("POST", "/mcp-keys")
        mcp_headers = {
            "Authorization": "Bearer " + key["token"],
            "Accept": "application/json, text/event-stream",
        }
        rpc = client.post(
            "/api/mcp",
            headers=mcp_headers,
            json={
                "jsonrpc": "2.0",
                "id": 1,
                "method": "initialize",
                "params": {
                    "protocolVersion": "2025-03-26",
                    "capabilities": {},
                    "clientInfo": {"name": "smoke", "version": "1"},
                },
            },
        )
        assert rpc.status_code == 200, "MCP initialize failed"
        rpc = client.post(
            "/api/mcp",
            headers=mcp_headers,
            json={
                "jsonrpc": "2.0",
                "id": 2,
                "method": "tools/call",
                "params": {
                    "name": "search_documents",
                    "arguments": {"query": "report retention"},
                },
            },
        )
        results["mcp_masked_document_call"] = (
            rpc.status_code == 200
            and not rpc.json()["result"].get("isError")
            and "maya@example.com" not in rpc.text
        )
        print(
            "Resume/PDF, SQL tracking, memory and live MCP protocol passed.", flush=True
        )
        feed = call("POST", "/jobs/refresh")
        results["public_job_feed_count"] = feed["fetched"]
        if not args.skip_llm:
            configs = call("GET", "/settings/llm")["configurations"]
            active = next(
                (c for c in configs if c["is_primary"] and c["tool_test_passed"]), None
            )
            if not active:
                models = call(
                    "POST", "/settings/llm/catalogue", json={"provider": "fireworks"}
                )["models"]
                candidates = [
                    m for m in models if m["id"].endswith("/inkling-2-mini")
                ] + [m for m in models if m["id"].endswith("/deepseek-v4p1-flash")]
                for model in candidates[:2]:
                    row = call(
                        "POST",
                        "/settings/llm",
                        json={
                            "provider": "fireworks",
                            "name": model["label"],
                            "model": model["id"],
                        },
                    )
                    try:
                        call("POST", f"/settings/llm/{row['id']}/test")
                        call(
                            "POST",
                            f"/settings/llm/{row['id']}/activate",
                            json={"mode": "primary"},
                        )
                        active = row
                        break
                    except RuntimeError as error:
                        print("Model test did not pass:", str(error), flush=True)
            if active:
                answer = call(
                    "POST",
                    "/agents/ask",
                    json={
                        "message": "Search my documents: after how many days must reports be deleted? Cite the evidence.",
                        "document_ids": [document["id"]],
                    },
                )
                results["agent_answer_with_citation"] = "45" in answer[
                    "answer"
                ] and bool(answer["sources"])
                call(
                    "POST",
                    "/feedback",
                    json={
                        "trace_id": answer["trace_id"],
                        "rating": 1,
                        "comment": "Synthetic smoke test",
                    },
                )
                demo = call(
                    "POST",
                    "/privacy/contact-demo",
                    json={
                        "name": "Maya Patel",
                        "email": "maya@example.com",
                        "phone": "+1 202 555 0123",
                        "company": "Example",
                        "application_id": application["id"],
                        "question": "Prepare a follow-up draft using the approved contact and application references.",
                    },
                )
                results["alias_tool_demo"] = (
                    demo["tool_arguments"]["contact_ref"] == "[CONTACT_1]"
                    and demo["prepared_card"]["email"] == "maya@example.com"
                )
                if demo.get("proposal_id"):
                    saved = call(
                        "POST", "/privacy/proposals/" + demo["proposal_id"] + "/commit"
                    )
                    results["reviewed_followup_saved_not_sent"] = (
                        saved["saved"] and not saved["sent"]
                    )
            else:
                results["llm"] = "No model passed; owner configuration required"
        output = (
            ROOT
            / "deployment"
            / ("local-smoke.json" if "localhost" in args.url else "web-smoke.json")
        )
        output.write_text(json.dumps(results, indent=2), encoding="utf-8")
        print(json.dumps(results, indent=2), flush=True)


if __name__ == "__main__":
    main()
