from datetime import datetime, timedelta, timezone

import jwt
import pytest

from app.core.config import settings
from app.core.security import create_access_token, decode_access_token


def test_access_token_checks_signature_expiry_issuer_and_audience():
    token = create_access_token("user-id", "user")
    assert decode_access_token(token)["sub"] == "user-id"
    base = decode_access_token(token)
    invalid = [
        {**base, "aud": "another-app"},
        {**base, "iss": "another-issuer"},
        {**base, "exp": datetime.now(timezone.utc) - timedelta(seconds=1)},
        {key: value for key, value in base.items() if key != "exp"},
    ]
    for claims in invalid:
        with pytest.raises(jwt.PyJWTError):
            decode_access_token(
                jwt.encode(claims, settings.jwt_secret_key, algorithm="HS256")
            )
    with pytest.raises(jwt.PyJWTError):
        decode_access_token(
            jwt.encode(base, "different-test-secret-only-01234567890123456789", algorithm="HS256")
        )


def test_refresh_cookie_is_http_only_and_single_use(client, owner):
    old_refresh = client.cookies.get("refresh_token")
    first = client.post("/api/auth/refresh")
    assert first.status_code == 200
    cookies = first.headers.get_list("set-cookie")
    assert all("HttpOnly" in cookie and "SameSite=lax" in cookie for cookie in cookies)
    assert client.cookies.get("refresh_token") != old_refresh
    client.cookies.clear()
    client.cookies.set("refresh_token", old_refresh)
    assert client.post("/api/auth/refresh").status_code == 401


def test_login_attempt_budget_is_shared_in_sql(client, owner):
    payload = {"email": "owner@example.com", "password": "incorrect-password"}
    for _ in range(10):
        assert client.post("/api/auth/login", json=payload).status_code == 401
    assert client.post("/api/auth/login", json=payload).status_code == 429
