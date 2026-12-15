import jwt
from fastapi import Depends, HTTPException, Request
from sqlalchemy.orm import Session

from app.core.security import decode_access_token
from app.db import get_db
from app.models import User


def get_current_claims(request: Request, db: Session = Depends(get_db)):
    token = request.cookies.get("access_token")
    authorization = request.headers.get("authorization", "")
    if authorization.startswith("Bearer "):
        token = authorization[7:]
    if not token:
        raise HTTPException(401, "Not authenticated")
    try:
        claims = decode_access_token(token)
        if claims.get("type") != "access":
            raise ValueError("Incorrect token type")
        user = db.get(User, claims["sub"])
    except (jwt.PyJWTError, KeyError, ValueError):
        raise HTTPException(401, "Invalid or expired session") from None
    if not user or not user.is_active:
        raise HTTPException(401, "Account unavailable")
    return {"sub": user.id, "role": user.role}


def require_role(required_role: str):
    def check(claims=Depends(get_current_claims)):
        if claims["role"] != required_role:
            raise HTTPException(403, "Superadmin access required")
        return claims

    return check


require_owner = require_role("superadmin")
