"""Bounded saved-contact lookup without depending on Google's typeahead index."""

import hashlib
import json
from datetime import datetime, timedelta, timezone

from fastapi import HTTPException

from app.core.crypto import try_decrypt, encrypt
from app.services.google import credential
from app.services.connectors import google_request
from app.workspace_models import AppSetting
from sqlalchemy.exc import IntegrityError

CACHE_SECONDS = 120


def credential_scope(account):
    return hashlib.sha256(
        f"{account.id}|{account.google_email}|{account.scopes}|{account.encrypted_refresh_token}".encode()
    ).hexdigest()


async def search_contacts(db, user_id, query):
    account = credential(db, user_id, "contacts")
    if not account:
        raise HTTPException(409, "Connect Gmail & Contacts in Integrations first")
    # Reconnect/account/token changes invalidate this user's cached entries.
    scope = credential_scope(account)
    key = "contacts-cache:user:" + user_id
    row = db.get(AppSetting, key)
    now = datetime.now(timezone.utc)
    entries, truncated = None, False
    if row and row.payload.get("scope") == scope:
        try:
            if datetime.fromisoformat(row.payload["expires_at"]) > now:
                entries = json.loads(try_decrypt(row.payload["encrypted_contacts"]))
                truncated = row.payload.get("truncated", False)
        except (ValueError, KeyError, TypeError):
            entries = None
    if entries is None:
        body = await google_request(
            db, user_id, "contacts", "GET", "people/v1/people/me/connections",
            params={"personFields": "names,emailAddresses", "pageSize": 1000},
        )
        unique = {}
        for person in body.get("connections", [])[:1000]:
            name = next((item.get("displayName", "") for item in person.get("names", [])), "")[:200]
            for item in person.get("emailAddresses", [])[:2]:
                address = str(item.get("value", "")).strip()[:320]
                if address:
                    unique.setdefault(address.casefold(), {"name": name, "email": address})
        entries = list(unique.values())
        truncated = bool(body.get("nextPageToken"))
        current = db.get(type(account), account.id, populate_existing=True)
        if current is None or credential_scope(current) != scope:
            raise HTTPException(409, "Contacts connection changed. Try the search again.")
        payload = {
            "scope": scope,
            "expires_at": (now + timedelta(seconds=CACHE_SECONDS)).isoformat(),
            "encrypted_contacts": encrypt(json.dumps(entries)),
            "truncated": truncated,
        }
        if row:
            row.payload = payload
        else:
            db.add(AppSetting(key=key, payload=payload))
        try:
            db.commit()
        except IntegrityError:
            # Simultaneous first queries may create the same cache key.
            db.rollback()
            cached = db.get(AppSetting, key)
            if cached is None:
                raise
            cached.payload = payload
            db.commit()
    terms = query.casefold().split()
    matches = [item for item in entries if all(
        term in (item["name"] + " " + item["email"]).casefold() for term in terms
    )]
    return {
        "contacts": matches[:10], "scope": "saved_google_contacts",
        "truncated": truncated,
        "note": "Saved contacts with email addresses only; Gmail's recent correspondents are not included.",
    }
