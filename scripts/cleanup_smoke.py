"""Remove only the cloud smoke account recorded by our synthetic test script."""

import json
import sys
from pathlib import Path
from dotenv import dotenv_values
from sqlalchemy import create_engine, delete
from sqlalchemy.orm import Session

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "backend"))
from app.db import Base
from app import models, workspace_models

state_path = ROOT / "deployment/smoke-state.private.json"
state = json.loads(state_path.read_text(encoding="utf-8"))
if state["url"] != "https://careerlens-workspace-hv.vercel.app":
    raise SystemExit("Refusing cleanup of a different deployment")
private = dotenv_values(ROOT / "deployment/.env")
engine = create_engine(
    private["DATABASE_URL"].replace("postgresql://", "postgresql+psycopg://", 1),
    connect_args={
        "sslrootcert": str(ROOT / "backend/certs/supabase-ca.crt"),
        "prepare_threshold": None,
    },
)
with Session(engine) as db:
    user = db.get(models.User, state["user_id"])
    if user is None:
        print("Synthetic account is already absent.")
        raise SystemExit(0)
    if user.email != "codex.smoke@example.com":
        raise SystemExit("Refusing to modify a different account")
    application_ids = [
        r[0]
        for r in db.query(models.Application.id)
        .filter(models.Application.user_id == user.id)
        .all()
    ]
    if application_ids:
        db.execute(
            delete(models.ApplicationEvent).where(
                models.ApplicationEvent.application_id.in_(application_ids)
            )
        )
    for table in reversed(Base.metadata.sorted_tables):
        if "user_id" in table.c:
            db.execute(delete(table).where(table.c.user_id == user.id))
    db.execute(
        delete(workspace_models.UsageBucket).where(
            workspace_models.UsageBucket.key.like(user.id + ":%")
        )
    )
    db.delete(user)
    db.flush()
    if not db.query(models.User).filter(models.User.role == "superadmin").first():
        marker = db.get(workspace_models.AppSetting, "owner_bootstrapped")
        if marker:
            db.delete(marker)
    db.commit()
state_path.write_text(
    json.dumps({"user_id": state["user_id"], "url": state["url"], "cleaned": True}),
    encoding="utf-8",
)
print(
    "Removed only the synthetic smoke account and its records. Tested shared model settings and real public job cache were kept."
)
