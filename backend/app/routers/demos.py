from typing import Literal

from fastapi import APIRouter, Depends
from pydantic import BaseModel, Field

from app.db import get_db
from app.deps import get_current_claims
from app.services import demo_library
from app.workspace_models import KeptDemo
from app.core.features import require_resume_workspace

router = APIRouter(prefix="/demos", tags=["saved-demos"])
Workspace = Literal["assistant", "privacy", "resume"]


class KeepDemo(BaseModel):
    workspace: Workspace
    source_id: str = Field(min_length=1, max_length=100)
    title: str = Field(default="", max_length=100)


@router.get("")
def list_demos(workspace: Workspace, claims=Depends(get_current_claims), db=Depends(get_db)):
    items = [demo_library.summary(row) for row in db.query(KeptDemo).filter_by(
        user_id=claims["sub"], workspace=workspace,
    ).order_by(KeptDemo.created_at.desc()).limit(30)]
    return sorted(items, key=lambda item: item["updated_at"], reverse=True)


@router.post("", status_code=201)
def keep_demo(body: KeepDemo, claims=Depends(get_current_claims), db=Depends(get_db)):
    if body.workspace == "resume":
        require_resume_workspace()
    return demo_library.keep(db, claims["sub"], body.workspace, body.source_id, body.title)


@router.get("/{demo_id}")
def read_demo(demo_id: str, claims=Depends(get_current_claims), db=Depends(get_db)):
    row = demo_library.owned_demo(db, claims["sub"], demo_id)
    context = demo_library.continuation_context(db, row)
    body = demo_library.payload(row)
    return {**demo_library.summary(row), "content": {**body, "exchanges": demo_library.display_exchanges(context),
            "scope": context.get("scope"), "collection_ids": context.get("collection_ids", []), "read_only": False}}


@router.delete("/{demo_id}")
def delete_demo(demo_id: str, claims=Depends(get_current_claims), db=Depends(get_db)):
    db.delete(demo_library.owned_demo(db, claims["sub"], demo_id))
    db.commit()
    return {"deleted": True}


@router.post("/{demo_id}/unsave")
def unsave_demo(demo_id: str, claims=Depends(get_current_claims), db=Depends(get_db)):
    return demo_library.unsave(db, claims["sub"], demo_id)
