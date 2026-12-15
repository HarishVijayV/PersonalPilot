"""Small persistent daily budgets for a personal deployment."""

from datetime import datetime, timezone

from fastapi import HTTPException
from sqlalchemy import update
from app.db import SessionLocal
from app.workspace_models import UsageBucket


def reserve(user_id, category, limit):
    key = f"{user_id}:{category}:{datetime.now(timezone.utc).date().isoformat()}"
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
            raise HTTPException(
                429, f"Today's {category} budget is used. It resets at midnight UTC."
            )
