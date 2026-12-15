"""Read-only MCP transport over the same permission-checked Python tools."""

import hashlib
import secrets

from fastapi import APIRouter, Depends, HTTPException
from mcp.server.fastmcp import FastMCP, Context
from mcp.server.transport_security import TransportSecuritySettings
from starlette.responses import JSONResponse

from app.core.config import settings
from app.db import SessionLocal, get_db
from app.deps import get_current_claims
from app.models import User
from app.workspace_models import MCPAccessKey
from app.services.privacy import AliasRegistry
from app.services.tools import run_tool

mcp = FastMCP(
    "PersonalPilot reviewed knowledge",
    stateless_http=True,
    json_response=True,
    streamable_http_path="/",
    log_level="ERROR",
    transport_security=TransportSecuritySettings(enable_dns_rebinding_protection=False),
)
router = APIRouter(prefix="/mcp-keys", tags=["mcp"])


@router.get("")
def keys(claims=Depends(get_current_claims), db=Depends(get_db)):
    return [
        {"id": r.id, "label": r.label, "created_at": r.created_at.isoformat()}
        for r in db.query(MCPAccessKey)
        .filter(MCPAccessKey.user_id == claims["sub"])
        .all()
    ]


@router.post("")
def create_key(claims=Depends(get_current_claims), db=Depends(get_db)):
    if (
        db.query(MCPAccessKey).filter(MCPAccessKey.user_id == claims["sub"]).count()
        >= 3
    ):
        raise HTTPException(409, "Revoke an old key first; keep at most three MCP keys")
    token = "clmcp_" + secrets.token_urlsafe(36)
    row = MCPAccessKey(
        user_id=claims["sub"], token_hash=hashlib.sha256(token.encode()).hexdigest()
    )
    db.add(row)
    db.commit()
    return {
        "id": row.id,
        "token": token,
        "note": "Copy now; this read-only key is shown only once",
    }


@router.delete("/{key_id}")
def revoke_key(key_id: str, claims=Depends(get_current_claims), db=Depends(get_db)):
    row = (
        db.query(MCPAccessKey)
        .filter(MCPAccessKey.id == key_id, MCPAccessKey.user_id == claims["sub"])
        .first()
    )
    if not row:
        raise HTTPException(404, "Key not found")
    db.delete(row)
    db.commit()
    return {"revoked": True}


def tool_result(ctx, name, arguments):
    with SessionLocal() as db:
        user_id = ctx.request_context.request.state.mcp_user_id
        value, _ = run_tool(
            db, user_id, name, arguments, AliasRegistry(), retrieval_mode="vector"
        )
        # Alias maps never leave the backend through MCP.
        return value


@mcp.tool()
def search_documents(query: str, ctx: Context) -> dict:
    """Search only this user's approved documents. Returns masked excerpts and citations."""
    if len(query) > 1000:
        raise ValueError("Use a shorter query")
    return tool_result(ctx, "search_documents", {"query": query})


@mcp.tool()
def search_jobs(query: str, ctx: Context) -> dict:
    """Search cached real public job postings."""
    return tool_result(ctx, "search_jobs", {"query": query[:200]})


class MCPAuthentication:
    def __init__(self, app):
        self.app = app

    async def __call__(self, scope, receive, send):
        if scope["type"] != "http":
            return await self.app(scope, receive, send)
        headers = dict(scope.get("headers", []))
        origin = headers.get(b"origin", b"").decode()
        if origin and origin.rstrip("/") != settings.frontend_url.rstrip("/"):
            return await JSONResponse({"error": "Origin rejected"}, 403)(
                scope, receive, send
            )
        token = headers.get(b"authorization", b"").decode()
        token = token[7:] if token.startswith("Bearer ") else ""
        with SessionLocal() as db:
            row = (
                db.query(MCPAccessKey)
                .filter(
                    MCPAccessKey.token_hash
                    == hashlib.sha256(token.encode()).hexdigest()
                )
                .first()
                if token
                else None
            )
            user = db.get(User, row.user_id) if row else None
            if not user or not user.is_active:
                return await JSONResponse(
                    {"error": "Valid MCP bearer key required"}, 401
                )(scope, receive, send)
            scope.setdefault("state", {})["mcp_user_id"] = user.id
        return await self.app(scope, receive, send)


mcp_asgi = MCPAuthentication(mcp.streamable_http_app())
