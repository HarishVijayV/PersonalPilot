from contextlib import asynccontextmanager
import logging
import secrets
from urllib.parse import urlsplit

from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse

from app.core.config import settings
from app.core.origins import allowed_frontends
from app.db import engine
from app.schema import initialize_schema
from app import models, workspace_models  # register all tables
from app.routers import (
    auth,
    profile,
    resume,
    applications,
    notifications,
    settings as settings_router,
)
from app.routers import (
    jobs,
    documents,
    assistant,
    drive,
    inbox,
    lab,
    bridge,
    analytics,
    workspace,
    google_login,
    connectors,
    desktop,
)
from app.mcp_server import mcp, mcp_asgi, router as mcp_keys_router


@asynccontextmanager
async def lifespan(app):
    if settings.app_env == "production":
        if settings.database_url.startswith("sqlite"):
            raise RuntimeError("Production requires a persistent PostgreSQL database")
        if (
            len(settings.jwt_secret_key) < 40
            or not settings.token_encryption_key
            or not settings.cookie_secure
        ):
            raise RuntimeError(
                "Configure production encryption, session secrets and secure cookies"
            )
    initialize_schema()
    async with mcp.session_manager.run():
        yield


app = FastAPI(title="PersonalPilot Workspace", version="2.0.0", lifespan=lifespan)
app.add_middleware(
    CORSMiddleware,
    allow_origins=sorted(allowed_frontends()),
    allow_credentials=True,
    allow_methods=["GET", "POST", "PUT", "PATCH", "DELETE"],
    allow_headers=["Content-Type", "Authorization"],
)


@app.middleware("http")
async def browser_boundaries(request: Request, call_next):
    if request.method in {
        "POST",
        "PUT",
        "PATCH",
        "DELETE",
    } and not request.url.path.startswith("/api/mcp"):
        origin = request.headers.get("origin")
        if origin and origin.rstrip("/") not in allowed_frontends():
            return JSONResponse(
                {"detail": "Request origin is not allowed"}, status_code=403
            )
        if request.headers.get("sec-fetch-site") == "cross-site":
            return JSONResponse(
                {"detail": "Cross-site requests are not allowed"}, status_code=403
            )
    response = await call_next(request)
    response.headers["Cache-Control"] = "no-store"
    response.headers["X-Content-Type-Options"] = "nosniff"
    response.headers["Referrer-Policy"] = "same-origin"
    return response


@app.exception_handler(Exception)
async def unexpected_error(request: Request, error: Exception):
    # No private exception bodies, credentials or user documents in responses/logs.
    reference = secrets.token_hex(6)
    logging.getLogger("workspace").error(
        "Request %s failed: %s %s (%s)",
        reference,
        request.method,
        request.url.path,
        type(error).__name__,
    )
    return JSONResponse(
        {
            "detail": f"This part of the workspace could not load. Retry in a moment. Reference: {reference}",
            "reference": reference,
        },
        status_code=500,
    )


@app.get("/api/health")
def health():
    return {"status": "ok", "version": "2.0.0", "database": engine.dialect.name}


for router in (
    auth.router,
    desktop.router,
    google_login.router,
    workspace.router,
    profile.router,
    resume.router,
    inbox.router,
    applications.router,
    notifications.router,
    settings_router.router,
    analytics.router,  # specific dashboard/export paths must precede /analytics/{metric}
    jobs.router,
    documents.router,
    assistant.router,
    drive.router,
    connectors.router,
    lab.router,
    bridge.router,
):
    app.include_router(router, prefix="/api")
app.include_router(mcp_keys_router, prefix="/api")
app.mount("/api/mcp", mcp_asgi)
