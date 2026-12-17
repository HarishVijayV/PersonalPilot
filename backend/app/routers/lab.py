import json
import time
from datetime import datetime, timedelta, timezone
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from app.db import get_db
from app.deps import get_current_claims
from app.services import llm, masking
from app.services.privacy import (
    AliasRegistry,
    validate_masked_source,
    check_introduced_name,
)
from app.services.tools import known_names
from app.workspace_models import AgentTrace, AppSetting, KeptDemo, MaskingPreview, PrivacyReplay
from app.core.usage import feature_limit, reserve
from app.core.crypto import encrypt, decrypt
from app.models import Application, ApplicationEvent, Notification
from app.workspace_models import FollowupProposal
from sqlalchemy import update

router = APIRouter(prefix="/privacy", tags=["privacy-lab"])


@router.get("/replays")
def saved_replays(claims=Depends(get_current_claims), db: Session = Depends(get_db)):
    from app.services.privacy_replays import replay_payload

    now = datetime.now(timezone.utc)
    db.query(PrivacyReplay).filter(PrivacyReplay.expires_at <= now).delete(
        synchronize_session=False
    )
    db.commit()
    rows = (
        db.query(PrivacyReplay)
        .filter_by(user_id=claims["sub"])
        .filter(~PrivacyReplay.id.in_(db.query(KeptDemo.source_id).filter_by(user_id=claims["sub"], workspace="privacy")))
        .order_by(PrivacyReplay.created_at.desc())
        .limit(1000)
        .all()
    )
    return [
        {
            "id": row.id,
            "title": replay_payload(row).get("history_title") or replay_payload(row)["input"][:90],
            "updated_at": row.created_at.isoformat(),
            "expires_at": row.expires_at.isoformat(),
        }
        for row in rows
    ]


@router.get("/replays/{replay_id}")
def saved_replay(
    replay_id: str, claims=Depends(get_current_claims), db: Session = Depends(get_db)
):
    from app.services.privacy_replays import own_replay, replay_payload

    row = own_replay(db, claims["sub"], replay_id)
    from app.services.demo_library import private_context, display_exchanges
    trace = replay_payload(row)
    context = private_context(trace)
    return {
        "id": row.id,
        "read_only": False,
        "continuable": True,
        "created_at": row.created_at.isoformat(),
        "expires_at": row.expires_at.isoformat(),
        "trace": trace,
        "exchanges": display_exchanges(context),
        "actions": context.get("archived_actions", []),
        "scope": context.get("scope"), "collection_ids": context.get("collection_ids", []),
    }


@router.delete("/replays/{replay_id}")
def delete_saved_replay(
    replay_id: str, claims=Depends(get_current_claims), db: Session = Depends(get_db)
):
    from app.services.privacy_replays import own_replay

    row = own_replay(db, claims["sub"], replay_id, allow_expired=True)
    db.delete(row)
    db.commit()
    return {"deleted": True}


@router.get("/status")
def status(_=Depends(get_current_claims), db: Session = Depends(get_db)):
    row = db.get(AppSetting, "masker_status")
    return (
        row.payload
        if row
        else {
            "state": "untested",
            "message": "Run a short preview to test the deployed masker",
        }
    )


class Preview(BaseModel):
    text: str = Field(min_length=1, max_length=1800)
    known_names: list[str] = Field(default_factory=list, max_length=10)
    test_laptop: bool = False
    source: Literal["auto", "modal", "laptop"] = "auto"
    request_id: str | None = Field(default=None, pattern=r"^[a-f0-9-]{36}$")


@router.get("/sources")
async def sources(claims=Depends(get_current_claims), db: Session = Depends(get_db)):
    from app.core.config import settings

    reserve(claims["sub"], "masker connection checks", 120)
    return {
        "default_source": "laptop" if settings.masking_provider == "local" else "auto",
        "modal": {"state": "on_request", "label": "Modal"},
        "laptop": await masking.laptop_status(db),
    }


@router.post("/preview")
async def preview(
    payload: Preview, claims=Depends(get_current_claims), db: Session = Depends(get_db)
):
    if payload.test_laptop and claims["role"] != "superadmin":
        raise HTTPException(
            403, "Only the owner can test the laptop connection directly"
        )
    began = time.monotonic()
    runtime_info = {}

    def cloud_budget():
        try:
            reserve(claims["sub"], "masking previews", feature_limit(claims["role"]))
        except HTTPException as error:
            if error.status_code == 429:
                error.detail += " Start start-masker.bat and select Local to use the separate local budget."
            raise

    from app.services import chat_runs
    chat_runs.set_state(claims["sub"], payload.request_id, "running")
    async def masking_call():
        return await masking.mask_text(db, payload.text, force_local=payload.test_laptop, source=payload.source,
            before_cloud=cloud_budget,
            before_local=lambda: reserve(claims["sub"], "local masking previews", 100 if claims["role"] == "superadmin" else 50), runtime_info=runtime_info)
    try:
        candidate, provider = await chat_runs.wait_for_call(claims["sub"], payload.request_id, masking_call)
    except HTTPException as error:
        chat_runs.finish(claims["sub"], payload.request_id, "stopped" if error.status_code == 499 else "failed")
        raise
    chat_runs.finish(claims["sub"], payload.request_id, "completed")
    valid, message = (
        True,
        "Alignment checked. Review coverage: the model can miss sensitive fields.",
    )
    try:
        safe, mapping = validate_masked_source(
            payload.text,
            candidate,
            known_names(db, claims["sub"]) + payload.known_names,
        )
        check_introduced_name(payload.text, safe)
    except ValueError as error:
        safe, mapping, valid = "", {"values": {}}, False
        message = (
            "Proposal blocked. Correct the masked text or try a shorter passage. "
            + str(error)
        )
    elapsed = round(time.monotonic() - began, 2)
    now = datetime.now(timezone.utc)
    db.query(MaskingPreview).filter(MaskingPreview.expires_at < now).delete()
    row = MaskingPreview(
        user_id=claims["sub"],
        expires_at=now + timedelta(minutes=20),
        encrypted_payload=encrypt(
            json.dumps(
                {
                    "input": payload.text,
                    "candidate": candidate,
                    "masked_text": safe,
                    "mapping": mapping["values"],
                    "provider": provider,
                    "runtime": runtime_info,
                    "valid": valid,
                    "known_names": payload.known_names,
                    "elapsed_seconds": elapsed,
                }
            )
        ),
    )
    db.add(row)
    db.commit()
    return {
        "preview_id": row.id,
        "mapping": mapping["values"],
        "expires_at": row.expires_at.isoformat(),
        "provider": provider,
        "runtime": runtime_info,
        "candidate": candidate,
        "valid": valid,
        "masked_text": safe,
        "aliases": len(mapping["values"]),
        "message": message,
        "elapsed_seconds": elapsed,
    }


class ReviewCorrection(BaseModel):
    preview_id: str
    masked_text: str = Field(min_length=1, max_length=4000)


@router.post("/review")
def review_correction(
    payload: ReviewCorrection,
    claims=Depends(get_current_claims),
    db: Session = Depends(get_db),
):
    row = (
        db.query(MaskingPreview)
        .filter_by(id=payload.preview_id, user_id=claims["sub"])
        .first()
    )
    if not row:
        raise HTTPException(404, "Masking preview not found")
    expires = (
        row.expires_at.replace(tzinfo=timezone.utc)
        if row.expires_at.tzinfo is None
        else row.expires_at
    )
    if expires <= datetime.now(timezone.utc):
        raise HTTPException(410, "Private mapping expired. Mask the input again")
    data = json.loads(decrypt(row.encrypted_payload))
    try:
        safe, mapping = validate_masked_source(
            data["input"],
            payload.masked_text,
            known_names(db, claims["sub"]) + data.get("known_names", []),
        )
        check_introduced_name(data["input"], safe)
    except ValueError as error:
        raise HTTPException(422, str(error)) from None
    data.update(
        masked_text=safe, mapping=mapping["values"], valid=True, user_corrected=True
    )
    row.encrypted_payload = encrypt(json.dumps(data))
    db.commit()
    return {
        "preview_id": row.id,
        "provider": data["provider"],
        "runtime": data.get("runtime", {}),
        "candidate": data["candidate"],
        "valid": True,
        "masked_text": safe,
        "mapping": mapping["values"],
        "user_corrected": True,
        "message": "Correction aligned. Review coverage before sending.",
        "elapsed_seconds": data.get("elapsed_seconds"),
    }


class WorkflowRequest(BaseModel):
    preview_id: str
    reviewed: bool = False
    model_id: str | None = None


@router.post("/workflow")
async def workflow(
    payload: WorkflowRequest,
    claims=Depends(get_current_claims),
    db: Session = Depends(get_db),
):
    from app.services.privacy_workflow import run_reviewed_workflow

    if not payload.reviewed:
        raise HTTPException(
            400, "Review the masked text before sharing it with the LLM"
        )
    row = (
        db.query(MaskingPreview)
        .filter(
            MaskingPreview.id == payload.preview_id,
            MaskingPreview.user_id == claims["sub"],
        )
        .first()
    )
    if not row:
        raise HTTPException(404, "Masking preview not found")
    expires = (
        row.expires_at.replace(tzinfo=timezone.utc)
        if row.expires_at.tzinfo is None
        else row.expires_at
    )
    if expires <= datetime.now(timezone.utc):
        raise HTTPException(410, "This private mapping expired. Run masking again")
    reserve(
        claims["sub"],
        "protected lab requests",
        feature_limit(claims["role"]),
    )
    data = json.loads(decrypt(row.encrypted_payload))
    if not data.get("valid", True):
        raise HTTPException(409, "Correct and validate the masking proposal first")
    return await run_reviewed_workflow(
        db,
        claims["sub"],
        data,
        payload.model_id,
    )


class ContactDemo(BaseModel):
    name: str = Field(min_length=1, max_length=120)
    email: str = Field(min_length=1, max_length=200)
    phone: str = Field(default="", max_length=40)
    company: str = Field(default="", max_length=120)
    question: str = Field(
        default="Prepare a contact card for this person.", min_length=1, max_length=700
    )
    model_id: str | None = None
    application_id: str | None = None


@router.post("/contact-demo")
async def contact_demo(
    payload: ContactDemo,
    claims=Depends(get_current_claims),
    db: Session = Depends(get_db),
):
    reserve(claims["sub"], "contact demos", feature_limit(claims["role"]))
    began, registry = time.monotonic(), AliasRegistry()
    application = None
    if payload.application_id:
        application = (
            db.query(Application)
            .filter(
                Application.id == payload.application_id,
                Application.user_id == claims["sub"],
            )
            .first()
        )
        if not application:
            raise HTTPException(404, "Application not found")
    # Explicit fields define the complete demo record; no inferred entity mapping.
    record = {
        "name": payload.name,
        "email": payload.email,
        "phone": payload.phone,
        "company": application.company if application else payload.company,
    }
    masked = {
        key: registry.alias(
            {
                "name": "PERSON_NAME",
                "email": "EMAIL",
                "phone": "PHONE",
                "company": "COMPANY",
            }[key],
            value,
        )
        if value
        else ""
        for key, value in record.items()
    }
    question = registry.mask_known(payload.question, [payload.name])
    contact_ref = registry.alias("CONTACT", "current-demo-record")
    application_ref = registry.alias(
        "APPLICATION", application.id if application else "sample-application"
    )
    application_context = {
        "reference": application_ref,
        "company": masked["company"],
        "role": registry.mask_known(application.role or "", [payload.name])
        if application
        else "Data Analyst",
        "status": application.status if application else "applied",
    }
    tool = {
        "type": "function",
        "function": {
            "name": "prepare_application_followup",
            "description": "Prepare a follow-up draft for the approved application and contact; never send a message",
            "parameters": {
                "type": "object",
                "properties": {
                    "contact_ref": {"type": "string", "enum": [contact_ref]},
                    "application_ref": {"type": "string", "enum": [application_ref]},
                },
                "required": ["contact_ref", "application_ref"],
                "additionalProperties": False,
            },
        },
    }
    messages = [
        {
            "role": "system",
            "content": "Prepare a short, polite job-application follow-up email draft. First call the approved application tool. Keep every masked alias exactly unchanged. Never guess identities, dates, promises or outcomes. Nothing is sent or saved until the user approves. After the tool result, return only the email draft with a subject line.",
        },
        {
            "role": "user",
            "content": json.dumps(
                {
                    "question": question,
                    "contact_ref": contact_ref,
                    "record": masked,
                    "application": application_context,
                }
            ),
        },
    ]
    message, config = await llm.chat(
        db,
        messages,
        [tool],
        llm.selected_config_id(db, claims["sub"], payload.model_id),
        claims["role"],
    )
    calls = message.get("tool_calls", [])
    try:
        if (
            len(calls) != 1
            or calls[0]["function"]["name"] != "prepare_application_followup"
        ):
            raise ValueError()
        args = json.loads(calls[0]["function"]["arguments"])
        if (
            set(args) != {"contact_ref", "application_ref"}
            or registry.resolve(args["contact_ref"], "CONTACT") != "current-demo-record"
            or registry.resolve(args["application_ref"], "APPLICATION")
            != (application.id if application else "sample-application")
        ):
            raise ValueError()
    except (ValueError, KeyError, TypeError):
        raise HTTPException(
            422,
            "The model did not return the approved contact alias. No action was performed.",
        ) from None
    # Trusted Python resolves the contact, validates it belongs to this request, and
    # prepares a card. The external LLM sees only the re-masked tool result.
    prepared = dict(record)
    tool_result = {
        "status": "validated_for_draft",
        "contact": masked,
        "application": application_context,
        "action": "draft_only",
    }
    messages.extend(
        [
            message,
            {
                "role": "tool",
                "tool_call_id": calls[0]["id"],
                "content": json.dumps(tool_result),
            },
        ]
    )
    final, config = await llm.chat(db, messages, config_id=config.id, role="superadmin")
    try:
        restored = registry.restore(final.get("content") or "")
    except ValueError as error:
        raise HTTPException(422, str(error)) from None
    if not restored.strip():
        raise HTTPException(422, "The model did not return a usable draft")
    proposal = None
    if application:
        proposal = FollowupProposal(
            user_id=claims["sub"],
            application_id=application.id,
            encrypted_payload=encrypt(
                json.dumps({"recipient": payload.email, "text": restored})
            ),
        )
        db.add(proposal)
    trace = AgentTrace(
        user_id=claims["sub"],
        agent="privacy-demo",
        question=question,
        answer=final.get("content") or "",
        model=config.model,
        tools=[{"tool": "prepare_application_followup", "arguments": args}],
        sources=[],
        status="completed",
        elapsed_ms=int((time.monotonic() - began) * 1000),
    )
    db.add(trace)
    db.commit()
    return {
        "application_summary": {
            "company": record["company"],
            "role": (application.role or "") if application else "Data Analyst",
            "status": application.status if application else "applied",
            "is_sample": application is None,
        },
        "masked_record": masked,
        "masked_question": question,
        "tool_arguments": args,
        "tool_result": tool_result,
        "masked_answer": final.get("content"),
        "answer": restored,
        "prepared_card": prepared,
        "trace_id": trace.id,
        "proposal_id": proposal.id if proposal else None,
        "steps": [
            "Explicit fields masked by Python",
            "LLM selected an alias-only tool call",
            "Python resolved the contact and checked the application belongs to you",
            "Tool result re-masked",
            "Known aliases restored for you",
        ],
        "scope": "Reviewed follow-up draft for your own application. Explicit contact fields are deterministically aliased; free-text model masking is tested separately. No email is sent.",
    }


@router.get("/proposals")
def proposals(claims=Depends(get_current_claims), db: Session = Depends(get_db)):
    rows = (
        db.query(FollowupProposal, Application)
        .join(Application, Application.id == FollowupProposal.application_id)
        .filter(
            FollowupProposal.user_id == claims["sub"],
            Application.user_id == claims["sub"],
        )
        .order_by(FollowupProposal.created_at.desc())
        .limit(30)
        .all()
    )
    return [
        {
            "id": row.id,
            "company": app.company,
            "role": app.role,
            "committed": row.committed,
            **json.loads(decrypt(row.encrypted_payload)),
            "created_at": row.created_at.isoformat(),
        }
        for row, app in rows
    ]


@router.post("/proposals/{proposal_id}/commit")
def commit_proposal(
    proposal_id: str, claims=Depends(get_current_claims), db: Session = Depends(get_db)
):
    row = (
        db.query(FollowupProposal)
        .filter(
            FollowupProposal.id == proposal_id,
            FollowupProposal.user_id == claims["sub"],
        )
        .first()
    )
    if not row:
        raise HTTPException(404, "Draft not found")
    application = (
        db.query(Application)
        .filter(
            Application.id == row.application_id, Application.user_id == claims["sub"]
        )
        .first()
    )
    if not application:
        raise HTTPException(404, "Application not found")
    changed = db.execute(
        update(FollowupProposal)
        .where(FollowupProposal.id == row.id, FollowupProposal.committed.is_(False))
        .values(committed=True)
    )
    if changed.rowcount:
        value = json.loads(decrypt(row.encrypted_payload))
        db.add(
            ApplicationEvent(
                application_id=application.id,
                status=application.status,
                detail="Follow-up draft saved by user (not sent). Recipient: "
                + value["recipient"]
                + "\n"
                + value["text"],
            )
        )
        db.add(
            Notification(
                user_id=claims["sub"],
                kind="draft_saved",
                title="Follow-up draft saved",
                body="Your reviewed draft is in the tracker. No email was sent.",
                link="/applications",
            )
        )
    db.commit()
    return {"saved": True, "sent": False, "already_saved": not bool(changed.rowcount)}
