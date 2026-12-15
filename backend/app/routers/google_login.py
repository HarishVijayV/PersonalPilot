"""Google identity login, separate from delegated Drive/Gmail permissions."""

import base64
import hashlib
import json
import secrets
from datetime import datetime, timedelta, timezone
from urllib.parse import urlencode

import httpx
import jwt
from fastapi import APIRouter, Depends, HTTPException, Request
from fastapi.responses import RedirectResponse
from sqlalchemy.orm import Session
from sqlalchemy.exc import IntegrityError

from app.core.config import settings
from app.core.origins import trusted_frontend
from app.core.crypto import decrypt, encrypt
from app.core.security import hash_password
from app.db import get_db
from app.deps import get_current_claims
from app.models import User, UserProfile
from app.routers.auth import _issue_tokens, registration_enabled
from app.services.google import google_config
from app.workspace_models import GoogleLoginState

router = APIRouter(prefix="/auth/google", tags=["google-login"])
LOGIN_COOKIE = "google_login_state"


@router.get("/signin-status")
def signin_status(db: Session = Depends(get_db)):
    config = google_config(db)
    return {"configured": bool(config["client_id"] and config["client_secret"])}


def start_login(db, link_user_id=None, frontend=None, desktop_ticket=""):
    if desktop_ticket:
        from app.routers.desktop import pending_request

        pending_request(db, desktop_ticket)
    config = dict(google_config(db))
    frontend = trusted_frontend(saved=frontend)
    config["redirect_uri"] = frontend + "/api/drive/callback"
    if not config["client_id"] or not config["client_secret"]:
        raise HTTPException(503, "Google sign-in is not configured yet")
    now = datetime.now(timezone.utc)
    db.query(GoogleLoginState).filter(GoogleLoginState.expires_at < now).delete()
    if db.query(GoogleLoginState).count() >= 300:
        raise HTTPException(429, "Too many pending sign-ins. Please try again shortly")
    state, verifier, nonce = (secrets.token_urlsafe(32) for _ in range(3))
    db.add(
        GoogleLoginState(
            state_hash=hashlib.sha256(state.encode()).hexdigest(),
            encrypted_payload=encrypt(
                json.dumps(
                    {
                        "verifier": verifier,
                        "nonce": nonce,
                        "link_user_id": link_user_id,
                        "frontend_url": frontend,
                        "desktop_ticket": desktop_ticket,
                    }
                )
            ),
            expires_at=now + timedelta(minutes=10),
        )
    )
    db.commit()
    params = {
        "client_id": config["client_id"],
        "redirect_uri": config["redirect_uri"],
        "response_type": "code",
        "scope": "openid email profile",
        "state": state,
        "nonce": nonce,
        "code_challenge_method": "S256",
        "prompt": "select_account",
        "code_challenge": base64.urlsafe_b64encode(
            hashlib.sha256(verifier.encode()).digest()
        )
        .decode()
        .rstrip("="),
    }
    response = RedirectResponse(
        "https://accounts.google.com/o/oauth2/v2/auth?" + urlencode(params)
    )
    response.set_cookie(
        LOGIN_COOKIE,
        state,
        httponly=True,
        secure=settings.cookie_secure,
        samesite="lax",
        max_age=600,
    )
    return response


@router.get("/signin")
def signin(request: Request, desktop_ticket: str = "", db: Session = Depends(get_db)):
    # A verified existing session can link directly, avoiding a second trip to
    # Settings. Logged-out accounts still require their password once.
    link_user_id = None
    try:
        claims = get_current_claims(request, db)
        user = db.get(User, claims["sub"])
        if not user.google_sub:
            link_user_id = user.id
    except HTTPException:
        pass
    return start_login(db, link_user_id, trusted_frontend(request), desktop_ticket)


@router.post("/link")
def link(
    request: Request,
    desktop_ticket: str = "",
    claims=Depends(get_current_claims),
    db: Session = Depends(get_db),
):
    response = start_login(db, claims["sub"], trusted_frontend(request), desktop_ticket)
    # JSON lets the signed-in UI initiate with a same-origin POST before navigating.
    from fastapi.responses import JSONResponse

    result = JSONResponse({"authorization_url": response.headers["location"]})
    result.headers.append("set-cookie", response.headers["set-cookie"])
    return result


@router.get("/identity")
def identity_status(claims=Depends(get_current_claims), db: Session = Depends(get_db)):
    user = db.get(User, claims["sub"])
    return {"linked": bool(user.google_sub)}


async def verify_identity(encoded, audience, nonce):
    try:
        header = jwt.get_unverified_header(encoded)
        if header.get("alg") != "RS256":
            raise ValueError("Unexpected algorithm")
        async with httpx.AsyncClient(timeout=20) as client:
            keys = await client.get("https://www.googleapis.com/oauth2/v3/certs")
            keys.raise_for_status()
        key = next(
            key for key in keys.json()["keys"] if key["kid"] == header.get("kid")
        )
        claims = jwt.decode(
            encoded,
            jwt.PyJWK.from_dict(key).key,
            algorithms=["RS256"],
            audience=audience,
            issuer=["https://accounts.google.com", "accounts.google.com"],
            options={"require": ["exp", "iat", "sub", "email", "nonce"]},
        )
        if (
            not secrets.compare_digest(str(claims["nonce"]), nonce)
            or claims.get("email_verified") is not True
        ):
            raise ValueError("Unverified identity")
        if (
            not claims["sub"]
            or not claims["email"]
            or claims.get("azp", audience) != audience
        ):
            raise ValueError("Incomplete identity")
        return claims
    except (ValueError, KeyError, StopIteration, jwt.PyJWTError, httpx.HTTPError):
        raise HTTPException(
            401, "Google identity could not be verified. Sign in again"
        ) from None


async def finish_login(db, row, request, code, error):
    frontend = trusted_frontend(request)
    desktop_ticket = ""

    def failed(reason):
        response = RedirectResponse(
            frontend
            + "/login?"
            + urlencode(
                {
                    "google": reason,
                    **({"desktop_ticket": desktop_ticket} if desktop_ticket else {}),
                }
            ),
            status_code=303,
        )
        response.delete_cookie(LOGIN_COOKIE)
        return response

    cookie_state = request.cookies.get(LOGIN_COOKIE, "")
    if not cookie_state or not secrets.compare_digest(
        hashlib.sha256(cookie_state.encode()).hexdigest(), row.state_hash
    ):
        return failed("state")
    expires = (
        row.expires_at.replace(tzinfo=timezone.utc)
        if row.expires_at.tzinfo is None
        else row.expires_at
    )
    payload = json.loads(decrypt(row.encrypted_payload))
    desktop_ticket = payload.get("desktop_ticket", "")
    frontend = trusted_frontend(request, payload.get("frontend_url"))
    db.delete(row)
    db.commit()
    if expires <= datetime.now(timezone.utc):
        return failed("expired")
    if error or not code:
        return failed("cancelled")
    config = dict(google_config(db))
    config["redirect_uri"] = frontend + "/api/drive/callback"
    async with httpx.AsyncClient(timeout=25) as client:
        result = await client.post(
            "https://oauth2.googleapis.com/token",
            data={
                "client_id": config["client_id"],
                "client_secret": config["client_secret"],
                "redirect_uri": config["redirect_uri"],
                "code": code,
                "code_verifier": payload["verifier"],
                "grant_type": "authorization_code",
            },
        )
    if result.status_code != 200:
        return failed("exchange")
    try:
        identity = await verify_identity(
            result.json().get("id_token", ""), config["client_id"], payload["nonce"]
        )
    except HTTPException:
        return failed("identity")
    subject, email = identity["sub"], identity["email"].lower()
    user = db.query(User).filter(User.google_sub == subject).first()
    link_id = payload.get("link_user_id")
    if link_id:
        linked_user = db.get(User, link_id)
        if (
            not linked_user
            or not linked_user.is_active
            or (user and user.id != link_id)
        ):
            return failed("link_conflict")
        if linked_user.google_sub and linked_user.google_sub != subject:
            return failed("link_conflict")
        if linked_user.email.lower() != email:
            return failed("email_mismatch")
        user = linked_user
        user.google_sub = subject
    elif not user:
        # Existing password accounts require an authenticated link. Never merge by email alone.
        if db.query(User).filter(User.email == email).first():
            return failed("link_required")
        if not registration_enabled(db) or db.query(User).count() >= settings.max_users:
            return failed("closed")
        user = User(
            email=email,
            google_sub=subject,
            hashed_password=hash_password(secrets.token_urlsafe(48)),
        )
        db.add(user)
        try:
            db.flush()
        except IntegrityError:
            db.rollback()
            return failed("link_conflict")
        db.add(
            UserProfile(
                user_id=user.id, full_name=str(identity.get("name", ""))[:120] or None
            )
        )
    if not user.is_active:
        return failed("disabled")
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        return failed("link_conflict")
    response = RedirectResponse(
        frontend
        + (
            "/desktop/connect?ticket=" + desktop_ticket
            if desktop_ticket
            else "/settings?google=linked"
            if link_id
            else "/dashboard"
        ),
        status_code=303,
    )
    _issue_tokens(db, user, response)
    response.delete_cookie(LOGIN_COOKIE)
    return response
