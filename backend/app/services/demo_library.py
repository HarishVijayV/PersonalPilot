"""Viewing copies never extend a live masking session or authorize a tool action."""

import json

from fastapi import HTTPException
from sqlalchemy.exc import IntegrityError

from app.core.crypto import decrypt, encrypt
from app.workspace_models import ActionProposal, AgentTrace, KeptDemo, PrivacyReplay

MAX_DEMOS = 30
MAX_DEMO_BYTES = 512_000


def owned_demo(db, user_id, demo_id):
    row = db.query(KeptDemo).filter_by(id=demo_id, user_id=user_id).first()
    if not row:
        raise HTTPException(404, "Saved demo not found")
    return row


def payload(row):
    return json.loads(decrypt(row.encrypted_payload))


def summary(row):
    return {"id": row.id, "workspace": row.workspace, "source_id": row.source_id,
            "title": payload(row)["title"], "created_at": row.created_at.isoformat(),
            "retention": "until_deleted", "read_only": True}


def snapshot(db, user_id, workspace, source_id):
    from app.routers.assistant import conversation_agent, conversation_payload, own_conversation

    if workspace == "privacy":
        from app.services.privacy_replays import own_replay, replay_payload

        replay = db.query(PrivacyReplay).filter_by(id=source_id, user_id=user_id).first()
        if replay:
            trace = replay_payload(own_replay(db, user_id, source_id))
        else:
            # A deliberate bookmark may retain a completed live flow even when
            # the user opted out of the separate 30-day recent-replay archive.
            data = conversation_payload(own_conversation(db, user_id, source_id))
            if not data.get("mask_pii") or conversation_agent(db, user_id, data) != "assistant" or not data.get("private_trace"):
                raise HTTPException(409, "This chat has no completed private flow to save")
            trace = data["private_trace"]
        if trace.get("stopped_early"):
            raise HTTPException(409, "This run stopped early. Keep a completed run instead.")
        trace_row = db.query(AgentTrace).filter_by(id=trace.get("trace_id"), user_id=user_id).first()
        if not trace_row or trace_row.status != "completed":
            raise HTTPException(409, "The completed run could not be verified")
        return {"trace": trace}, trace["input"][:100], [trace.get("tool_calls", [])]

    source = own_conversation(db, user_id, source_id)
    data = conversation_payload(source)
    expected = "resume_tailor" if workspace == "resume" else "assistant"
    if data.get("mask_pii", True) or conversation_agent(db, user_id, data) != expected:
        raise HTTPException(409, "Open this completed chat in its original workspace")
    exchanges, calls = [], []
    for item in data.get("exchanges", []):
        trace = db.query(AgentTrace).filter_by(id=item.get("trace_id"), user_id=user_id).first()
        if not trace or trace.status != "completed" or item.get("stopped_early"):
            raise HTTPException(409, "This chat includes an unfinished run; keep a completed chat instead")
        result = {
            "answer": item["answer"], "trace_id": trace.id, "model": item.get("model"),
            "mode": item.get("flow_mode", "single"), "delegations": item.get("delegations", []),
            "tool_calls": item.get("tool_calls", trace.tools), "sources": item.get("sources", trace.sources),
            "iterations": item.get("iterations"), "resume_draft_id": item.get("resume_draft_id"),
        }
        calls.append(result["tool_calls"])
        exchanges.append({"question": item["question"], "result": result})
    if not exchanges:
        raise HTTPException(409, "Finish a chat before keeping it")
    return {"exchanges": exchanges}, exchanges[0]["question"][:100], calls


def receipts(db, user_id, groups):
    identifiers = set()
    for group in groups:
        for call in group:
            identifier = call.get("proposal_id")
            result = call.get("masked_result")
            if isinstance(result, dict):
                identifier = identifier or result.get("proposal_id")
            if identifier:
                identifiers.add(identifier)
    from app.services.connectors import proposal_out

    return [proposal_out(row) for row in db.query(ActionProposal).filter(
        ActionProposal.user_id == user_id, ActionProposal.id.in_(identifiers),
    )] if identifiers else []


def keep(db, user_id, workspace, source_id, title):
    from app.models import User

    # Serialize per-account saves so concurrent requests cannot exceed the cap.
    db.query(User).filter_by(id=user_id).with_for_update().one()
    body, default_title, calls = snapshot(db, user_id, workspace, source_id)
    body.update({"title": title.strip() or default_title, "workspace": workspace,
                 "actions": receipts(db, user_id, calls), "read_only": True, "version": 1})
    encoded = json.dumps(body, ensure_ascii=False)
    if len(encoded.encode("utf-8")) > MAX_DEMO_BYTES:
        raise HTTPException(413, "This demo is too large to keep. Use a shorter chat.")
    row = db.query(KeptDemo).filter_by(user_id=user_id, workspace=workspace, source_id=source_id).first()
    if not row:
        if db.query(KeptDemo).filter_by(user_id=user_id).count() >= MAX_DEMOS:
            raise HTTPException(409, "Keep up to 30 demos. Remove an old demo to save another.")
        row = KeptDemo(user_id=user_id, workspace=workspace, source_id=source_id)
        db.add(row)
    row.encrypted_payload = encrypt(encoded)
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        row = db.query(KeptDemo).filter_by(user_id=user_id, workspace=workspace, source_id=source_id).first()
        if row is None:
            raise
        row.encrypted_payload = encrypt(encoded)
        db.commit()
    return summary(row)
