"""Durable saved threads; continuation always checks current grants and review."""

import json
from datetime import datetime, timedelta, timezone

from fastapi import HTTPException
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import load_only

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
            "retention": "until_deleted", "read_only": False, "continuable": True}


def private_context(trace):
    if trace.get("conversation"):
        return {**trace["conversation"], **{key: trace[key] for key in ("archived_actions", "history_title", "restored_from_saved") if key in trace}}
    return {"mask_pii": True, "agent": "assistant", "values": trace.get("mapping", {}),
            "scope": None, "collection_ids": [], "archived_actions": trace.get("archived_actions", []),
            "exchanges": [{"question": trace["masked_input"], "answer": trace["masked_answer"],
                           "trace_id": trace.get("trace_id"), "model": trace.get("model"),
                           "flow_mode": trace.get("flow_mode", "single"), "delegations": trace.get("delegations", []),
                           "tool_calls": trace.get("tool_calls", []), "sources": trace.get("sources", []),
                           "private_trace": {key: value for key, value in trace.items() if key != "conversation"}}]}


def continuation_context(db, row):
    body = payload(row)
    if row.workspace == "privacy":
        context = dict(body.get("conversation") or private_context(body["trace"]))
    else:
        context = {"mask_pii": False, "agent": "resume_tailor" if row.workspace == "resume" else "assistant", "values": {},
                   "exchanges": [{"question": item["question"], **item["result"],
                                  "flow_mode": item["result"].get("mode", "single")} for item in body["exchanges"]]}
    context.update({"scope": body.get("scope", context.get("scope")), "collection_ids": body.get("collection_ids", []),
                    "archived_actions": body.get("actions", []), "history_title": body["title"], "restored_from_saved": True})
    context["resume_version_id"] = body.get("resume_version_id", context.get("resume_version_id"))
    # Missing old files must not broaden retrieval to unrelated owned documents.
    if context.get("scope") is not None:
        from app.workspace_models import Document, Collection
        context["scope"] = sorted(value for value, in db.query(Document.id).filter(Document.user_id == row.user_id, Document.id.in_(context["scope"])).all())
        context["collection_ids"] = [value for value, in db.query(Collection.id).filter(Collection.user_id == row.user_id, Collection.id.in_(context["collection_ids"])).all()]
    return context


def display_exchanges(context):
    from app.services.privacy import AliasRegistry

    registry = AliasRegistry()
    registry.load_values(context.get("values", {}))
    protected = context.get("mask_pii", False)
    result = []
    for item in context.get("exchanges", [])[-12:]:
        answer = registry.restore(item["answer"]) if protected else item["answer"]
        calls = []
        for call in item.get("tool_calls", []):
            tool_result = call.get("masked_result", call.get("result", {}))
            calls.append({**call, "result_preview": call.get("result_preview", json.dumps(tool_result, ensure_ascii=False)[:700]),
                          "proposal_id": call.get("proposal_id") or (tool_result.get("proposal_id") if isinstance(tool_result, dict) else None)})
        result.append({"question": registry.restore(item["question"]) if protected else item["question"],
                       "result": {"answer": answer, "trace_id": item.get("trace_id"), "model": item.get("model"),
                                  "mode": item.get("flow_mode", "single"), "delegations": item.get("delegations", []),
                                  "tool_calls": calls, "sources": item.get("sources", []),
                                  "iterations": item.get("iterations"), "stopped_early": item.get("stopped_early", False),
                                  "resume_draft_id": item.get("resume_draft_id"),
                                  "clarification_pending": item.get("clarification_pending", False)},
                       "journey": item.get("private_trace")})
    return result


def thread_body(db, user_id, workspace, context, title, activity):
    groups = [item.get("tool_calls", []) for item in context.get("exchanges", [])]
    groups += [item.get("private_trace", {}).get("tool_calls", []) for item in context.get("exchanges", []) if item.get("private_trace")]
    actions = {item["id"]: item for item in context.get("archived_actions", [])}
    actions.update({item["id"]: item for item in receipts(db, user_id, groups)})
    body = {"title": title, "workspace": workspace, "exchanges": display_exchanges(context),
            "scope": context.get("scope"), "collection_ids": context.get("collection_ids", []),
            "actions": list(actions.values()), "last_activity_at": activity.isoformat(),
            "read_only": False, "continuable": True, "version": 2}
    body["resume_version_id"] = context.get("resume_version_id")
    if workspace == "privacy":
        body["conversation"] = context
        body["trace"] = context.get("private_trace") or context["exchanges"][-1].get("private_trace")
    return body


def update_thread(db, row, expected_payload, context, source_id, activity):
    from sqlalchemy import update

    encoded = json.dumps(thread_body(db, row.user_id, row.workspace, context, payload(row)["title"], activity), ensure_ascii=False)
    if len(encoded.encode("utf-8")) > MAX_DEMO_BYTES:
        raise HTTPException(413, "This saved chat reached its storage limit. Start another chat; your saved messages remain safe.")
    changed = db.execute(update(KeptDemo).where(KeptDemo.id == row.id, KeptDemo.user_id == row.user_id,
                                              KeptDemo.encrypted_payload == expected_payload).values(source_id=source_id, encrypted_payload=encrypt(encoded)),
                         execution_options={"synchronize_session": False})
    if changed.rowcount != 1:
        raise HTTPException(409, "This saved chat changed in another tab. Reopen it before continuing")
    db.expire(row)


def sync_action(db, user_id, proposal_id):
    from sqlalchemy import update
    from app.services.connectors import proposal_out

    proposal = db.query(ActionProposal).filter_by(id=proposal_id, user_id=user_id).first()
    if not proposal:
        return
    latest = proposal_out(proposal)
    for row in db.query(KeptDemo).filter_by(user_id=user_id).all():
        body = payload(row)
        actions = body.get("actions", [])
        if any(item["id"] == proposal_id for item in actions):
            body["actions"] = [latest if item["id"] == proposal_id else item for item in actions]
            db.execute(update(KeptDemo).where(KeptDemo.id == row.id, KeptDemo.encrypted_payload == row.encrypted_payload)
                       .values(encrypted_payload=encrypt(json.dumps(body, ensure_ascii=False))), execution_options={"synchronize_session": False})
    db.commit()


def snapshot(db, user_id, workspace, source_id):
    from app.routers.assistant import conversation_agent, conversation_payload, own_conversation

    if workspace == "privacy":
        from app.services.privacy_replays import replay_payload

        live = db.query(AssistantConversation).filter_by(id=source_id, user_id=user_id).first()
        expires = live.expires_at.replace(tzinfo=timezone.utc) if live and live.expires_at.tzinfo is None else live.expires_at if live else None
        context = conversation_payload(live) if live and expires > datetime.now(timezone.utc) else None
        if context and context.get("private_trace"):
            trace = context["private_trace"]
        else:
            replay = db.query(PrivacyReplay).filter_by(id=source_id, user_id=user_id).first()
            if replay:
                replay_expiry = replay.expires_at.replace(tzinfo=timezone.utc) if replay.expires_at.tzinfo is None else replay.expires_at
                if replay_expiry <= datetime.now(timezone.utc):
                    raise HTTPException(410, "This saved replay expired after 30 days")
                trace = replay_payload(replay)
                context = private_context(trace)
            else:
                # A bookmark may retain a valid completed live flow even when
                # the separate 30-day archive was not requested.
                data = context if context is not None else conversation_payload(own_conversation(db, user_id, source_id))
                if not data.get("mask_pii") or conversation_agent(db, user_id, data) != "assistant" or not data.get("private_trace"):
                    raise HTTPException(409, "This chat has no completed private flow to save")
                trace = data["private_trace"]
                context = data
        if trace.get("stopped_early"):
            raise HTTPException(409, "This run stopped early. Keep a completed run instead.")
        trace_row = db.query(AgentTrace.status, AgentTrace.created_at).filter_by(id=trace.get("trace_id"), user_id=user_id).first()
        if (not trace_row and not trace.get("restored_from_saved")) or (trace_row and trace_row.status != "completed"):
            raise HTTPException(409, "The completed run could not be verified")
        trace = dict(trace)
        archived_actions = trace.pop("archived_actions", [])
        return {"trace": trace, "conversation": context, "exchanges": display_exchanges(context),
                "scope": context.get("scope"), "collection_ids": context.get("collection_ids", []),
                "archived_actions": context.get("archived_actions", archived_actions),
                "last_activity_at": trace_row.created_at.isoformat() if trace_row else trace["last_activity_at"]}, trace["input"][:100], [trace.get("tool_calls", [])]

    source = own_conversation(db, user_id, source_id)
    data = conversation_payload(source)
    expected = "resume_tailor" if workspace == "resume" else "assistant"
    if data.get("mask_pii", True) or conversation_agent(db, user_id, data) != expected:
        raise HTTPException(409, "Open this completed chat in its original workspace")
    exchanges, calls = [], []
    trace_ids = {item.get("trace_id") for item in data.get("exchanges", [])}
    traces = {row.id: row for row in db.query(AgentTrace).options(load_only(
        AgentTrace.id, AgentTrace.status, AgentTrace.tools, AgentTrace.sources,
    )).filter(AgentTrace.user_id == user_id, AgentTrace.id.in_(trace_ids)).all()}
    for item in data.get("exchanges", []):
        trace = traces.get(item.get("trace_id"))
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
            "resume_version_id": data.get("resume_version_id"),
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

    body, default_title, calls = snapshot(db, user_id, workspace, source_id)
    actions = {item["id"]: item for item in body.pop("archived_actions", [])}
    actions.update({item["id"]: item for item in receipts(db, user_id, calls)})
    body.update({"title": title.strip() or default_title, "workspace": workspace,
                 "actions": list(actions.values()), "read_only": False, "continuable": True, "version": 2})
    encoded = json.dumps(body, ensure_ascii=False)
    if len(encoded.encode("utf-8")) > MAX_DEMO_BYTES:
        raise HTTPException(413, "This demo is too large to keep. Use a shorter chat.")
    # Keep the account lock only for the bounded capacity check and write.
    db.query(User.id).filter_by(id=user_id).with_for_update().one()
    saved = db.query(KeptDemo).options(load_only(
        KeptDemo.id, KeptDemo.user_id, KeptDemo.workspace, KeptDemo.source_id, KeptDemo.created_at,
    )).filter_by(user_id=user_id).all()
    row = next((item for item in saved if item.workspace == workspace and item.source_id == source_id), None)
    if not row:
        if len(saved) >= MAX_DEMOS:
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
        trace = {**body["trace"], "conversation": body.get("conversation") or private_context(body["trace"]),
                 "archived_actions": body.get("actions", []), "history_title": body["title"],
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
