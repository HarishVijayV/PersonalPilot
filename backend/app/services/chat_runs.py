"""Owner-scoped cooperative cancellation, including an in-flight provider await."""
import asyncio
import logging
from datetime import datetime, timedelta, timezone
from fastapi import HTTPException
from app.db import SessionLocal
from app.workspace_models import AppSetting


def key(user_id, run_id):
    return f"chat-run:{user_id}:{run_id}"


def stopped(user_id, run_id):
    if not run_id:
        return False
    with SessionLocal() as db:
        row = db.get(AppSetting, key(user_id, run_id))
        return bool(row and row.payload.get("state") in {"stop_requested", "stopped"})


def set_state(user_id, run_id, state):
    if not run_id:
        return
    with SessionLocal() as db:
        row = db.get(AppSetting, key(user_id, run_id))
        now = datetime.now(timezone.utc)
        if state == "running" and row:
            if row.payload.get("state") == "stop_requested":
                raise HTTPException(499, "Stopped. Your previous messages are unchanged.")
            raise HTTPException(409, "This request was already started or stopped. Send a new message.")
        data = {"state": state, "expires_at": (now + timedelta(hours=1)).isoformat()}
        if row:
            if state == "stop_requested" and row.payload.get("state") in {"completed", "stopped"}:
                return
            row.payload = data
        else:
            db.add(AppSetting(key=key(user_id, run_id), payload=data))
        # Small request-driven cleanup; keys contain no prompts or private data.
        if state == "running":
            for old in db.query(AppSetting).filter(AppSetting.key.like("chat-run:" + user_id + ":%")).limit(100):
                if old.payload.get("expires_at", "") < now.isoformat():
                    db.delete(old)
        db.commit()


def check(user_id, run_id):
    if stopped(user_id, run_id):
        raise HTTPException(499, "Stopped. Your previous messages are unchanged.")


def finish(user_id, run_id, state):
    try:
        set_state(user_id, run_id, state)
    except Exception:
        logging.getLogger(__name__).warning("Request status could not be updated")


async def wait_for_call(user_id, run_id, call):
    if not run_id:
        return await call()
    check(user_id, run_id)
    task = asyncio.create_task(call())
    try:
        while True:
            done, _ = await asyncio.wait({task}, timeout=2)
            check(user_id, run_id)
            if done:
                return task.result()
    finally:
        if not task.done():
            task.cancel()
            try:
                await task
            except asyncio.CancelledError:
                pass
