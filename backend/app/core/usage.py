"""Small persistent daily budgets for a personal deployment."""

from datetime import datetime, timezone

from fastapi import HTTPException
from sqlalchemy import update
from app.db import SessionLocal
from app.workspace_models import UsageBucket


def feature_limit(role):
    """Daily feature allowance; higher dedicated budgets remain independent."""
    return 30 if role == "superadmin" else 25


def reserve(user_id, category, limit):
    key = f"{user_id}:{category}:{datetime.now(timezone.utc).date().isoformat()}"
    _reserve_key(
        key, limit, f"Today's {category} budget is used. It resets at midnight UTC."
    )


def reserve_login(email):
    import hashlib
    import time

    # Hash identifiers in counters and use SQL so all serverless instances agree.
    identity = hashlib.sha256(email.strip().lower().encode()).hexdigest()
    key = f"login:{identity}:{int(time.time()) // 900}"
    _reserve_key(key, 10, "Too many sign-in attempts. Try again in 15 minutes.")


def _reserve_key(key, limit, message):
    with SessionLocal() as db:
        # Insert once, then use one conditional SQL increment; concurrent callers
        # cannot each independently claim the same final slot.
        from sqlalchemy.exc import IntegrityError

        if not db.get(UsageBucket, key):
            db.add(UsageBucket(key=key, count=0))
            try:
                db.commit()
            except IntegrityError:
                db.rollback()
        result = db.execute(
            update(UsageBucket)
            .where(UsageBucket.key == key, UsageBucket.count < limit)
            .values(count=UsageBucket.count + 1)
        )
        db.commit()
        if not result.rowcount:
            raise HTTPException(429, message)
