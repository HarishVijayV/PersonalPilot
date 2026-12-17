"""Viewing copies never extend a live masking session or authorize a tool action."""

import json
from datetime import datetime, timedelta, timezone

from fastapi import HTTPException
from sqlalchemy.exc import IntegrityError

from app.core.crypto import decrypt, encrypt
from app.workspace_models import ActionProposal, AgentTrace, AssistantConversation, KeptDemo, PrivacyReplay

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
    data = payload(row)
    return {"id": row.id, "workspace": row.workspace, "source_id": row.source_id,
            "title": data["title"], "created_at": row.created_at.isoformat(),
            "updated_at": data.get("last_activity_at", row.created_at.isoformat()),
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
        if (not trace_row and not trace.get("restored_from_saved")) or (trace_row and trace_row.status != "completed"):
            raise HTTPException(409, "The completed run could not be verified")
        trace = dict(trace)
        archived_actions = trace.pop("archived_actions", [])
        return {"trace": trace, "archived_actions": archived_actions,
                "last_activity_at": trace_row.created_at.isoformat() if trace_row else trace["last_activity_at"]}, trace["input"][:100], [trace.get("tool_calls", [])]

    source = own_conversation(db, user_id, source_id)
    data = conversation_payload(source)
    expected = "resume_tailor" if workspace == "resume" else "assistant"
    if data.get("mask_pii", True) or conversation_agent(db, user_id, data) != expected:
        raise HTTPException(409, "Open this completed chat in its original workspace")
    exchanges, calls = [], []
    for item in data.get("exchanges", []):
        trace = db.query(AgentTrace).filter_by(id=item.get("trace_id"), user_id=user_id).first()
        if (not trace and not data.get("restored_from_saved")) or (trace and trace.status != "completed") or item.get("stopped_early"):
            raise HTTPException(409, "This chat includes an unfinished run; keep a completed chat instead")
        result = {
            "answer": item["answer"], "trace_id": item.get("trace_id"), "model": item.get("model"),
            "mode": item.get("flow_mode", "single"), "delegations": item.get("delegations", []),
            "tool_calls": item.get("tool_calls", trace.tools if trace else []), "sources": item.get("sources", trace.sources if trace else []),
            "iterations": item.get("iterations"), "resume_draft_id": item.get("resume_draft_id"),
        }
        calls.append(result["tool_calls"])
        exchanges.append({"question": item["question"], "result": result})
    if not exchanges:
        raise HTTPException(409, "Finish a chat before keeping it")
    return {"exchanges": exchanges, "scope": data.get("scope"), "collection_ids": data.get("collection_ids", []),
            "archived_actions": data.get("archived_actions", []),
            "last_activity_at": source.updated_at.isoformat()}, exchanges[0]["question"][:100], calls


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
    actions = {item["id"]: item for item in body.pop("archived_actions", [])}
    actions.update({item["id"]: item for item in receipts(db, user_id, calls)})
    body.update({"title": title.strip() or default_title, "workspace": workspace,
                 "actions": list(actions.values()), "read_only": True, "version": 1})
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


def unsave(db, user_id, demo_id):
    from sqlalchemy import update
    from app.models import User

    db.query(User).filter_by(id=user_id).with_for_update().one()
    row = owned_demo(db, user_id, demo_id)
    body = payload(row)
    now = datetime.now(timezone.utc)
    activity = datetime.fromisoformat(body.get("last_activity_at", row.created_at.isoformat()))
    if activity.tzinfo is None:
        activity = activity.replace(tzinfo=timezone.utc)
    expiry = now + timedelta(days=30)
    if row.workspace == "privacy":
        # A recent replay is viewing data only. Never revive a private execution
        # conversation, masking preview, proposal or its twenty-minute authority.
        replay = db.query(PrivacyReplay).filter_by(id=row.source_id, user_id=user_id).first()
        if not replay:
            if db.get(PrivacyReplay, row.source_id):
                raise HTTPException(409, "This chat cannot be restored")
            replay = PrivacyReplay(id=row.source_id, user_id=user_id)
            db.add(replay)
        trace = {**body["trace"], "archived_actions": body.get("actions", []), "history_title": body["title"],
                 "restored_from_saved": True, "last_activity_at": activity.isoformat()}
        replay.encrypted_payload = encrypt(json.dumps(trace))
        replay.created_at, replay.expires_at = activity, expiry
    else:
        expected = "resume_tailor" if row.workspace == "resume" else "assistant"
        source = db.query(AssistantConversation).filter_by(id=row.source_id, user_id=user_id).first()
        if source:
            data = json.loads(decrypt(source.encrypted_payload))
            if data.get("mask_pii", True) or data.get("agent", "assistant") != expected:
                raise HTTPException(409, "Open this chat in its original workspace")
            source_activity = source.updated_at
            if source_activity.tzinfo is None:
                source_activity = source_activity.replace(tzinfo=timezone.utc)
            activity = max(activity, source_activity)
        else:
            if db.get(AssistantConversation, row.source_id):
                raise HTTPException(409, "This chat cannot be restored")
            data = {"mask_pii": False, "agent": expected, "values": {},
                    "scope": body.get("scope"), "collection_ids": body.get("collection_ids", []),
                    "exchanges": [{"question": item["question"], **item["result"],
                                   "flow_mode": item["result"].get("mode", "single"), "stopped_early": False}
                                  for item in body["exchanges"]]}
        data.update({"restored_from_saved": True, "archived_actions": body.get("actions", []), "history_title": body["title"]})
        encoded = encrypt(json.dumps(data))
        if source:
            # Explicit timestamp prevents SQLAlchemy's onupdate from putting an
            # old conversation at the top merely because it was unsaved today.
            db.execute(update(AssistantConversation).where(
                AssistantConversation.id == row.source_id, AssistantConversation.user_id == user_id,
            ).values(encrypted_payload=encoded, expires_at=expiry, updated_at=activity,
                     revision=AssistantConversation.revision + 1), execution_options={"synchronize_session": False})
        else:
            db.add(AssistantConversation(id=row.source_id, user_id=user_id, encrypted_payload=encoded,
                                         updated_at=activity, expires_at=expiry))
    result = {"id": row.source_id, "workspace": row.workspace, "title": body["title"],
              "updated_at": activity.isoformat(), "expires_at": expiry.isoformat()}
    db.delete(row)
    db.commit()
    return result
