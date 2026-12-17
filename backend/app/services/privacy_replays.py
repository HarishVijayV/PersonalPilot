"""Encrypted owner-scoped history; follow-ups require a new reviewed preview."""

import json
from datetime import datetime, timedelta, timezone

from fastapi import HTTPException

from app.core.crypto import decrypt, encrypt
from app.workspace_models import PrivacyReplay

MAX_REPLAY_BYTES = 256_000


def save_replay(db, user_id, conversation_id, trace):
    encoded = json.dumps(trace, ensure_ascii=False)
    if len(encoded.encode("utf-8")) > MAX_REPLAY_BYTES:
        return False
    now = datetime.now(timezone.utc)
    db.query(PrivacyReplay).filter(PrivacyReplay.expires_at <= now).delete(
        synchronize_session=False
    )
    # Only a new reviewed task writes/extends history; merely viewing never does.
    existing = db.get(PrivacyReplay, conversation_id)
    if existing:
        if existing.user_id != user_id:
            return False
        existing.encrypted_payload = encrypt(encoded)
        existing.created_at, existing.expires_at = now, now + timedelta(days=30)
    else:
        db.add(PrivacyReplay(
            id=conversation_id,
            user_id=user_id,
            encrypted_payload=encrypt(encoded),
            created_at=now,
            expires_at=now + timedelta(days=30),
        ))
    return True


def own_replay(db, user_id, replay_id, *, allow_expired=False):
    row = db.query(PrivacyReplay).filter_by(id=replay_id, user_id=user_id).first()
    if not row:
        raise HTTPException(404, "Saved replay not found")
    expires = row.expires_at
    if expires.tzinfo is None:
        expires = expires.replace(tzinfo=timezone.utc)
    if not allow_expired and expires <= datetime.now(timezone.utc):
        raise HTTPException(410, "This saved replay expired after 30 days")
    return row


def replay_payload(row):
    return json.loads(decrypt(row.encrypted_payload))
