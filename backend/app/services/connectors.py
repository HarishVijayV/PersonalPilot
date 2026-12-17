"""Per-user service tools and immutable, expiring write proposals."""

import asyncio
import base64
import difflib
import hashlib
import json
import re
from datetime import datetime, timedelta, timezone
from email.message import EmailMessage
from urllib.parse import quote

import httpx
from fastapi import HTTPException
from pydantic import BaseModel, ConfigDict, Field, EmailStr, model_validator
from sqlalchemy import update

from app.core.crypto import encrypt, decrypt
from app.models import Notification
from app.services.google import access_token, credential
from app.workspace_models import ActionProposal, ServiceCredential

GITHUB_MCP = "https://api.githubcopilot.com/mcp/"
GOOGLE_API_ROOTS = {
    "drive": "https://www.googleapis.com/drive/",
    "gmail": "https://www.googleapis.com/gmail/",
    "calendar": "https://www.googleapis.com/calendar/",
    "docs": "https://docs.googleapis.com/",
    "sheets": "https://sheets.googleapis.com/",
    "people": "https://people.googleapis.com/",
}
GOOGLE_API_NAMES = {
    "drive": "Google Drive API",
    "gmail": "Gmail API",
    "calendar": "Google Calendar API",
    "docs": "Google Docs API",
    "sheets": "Google Sheets API",
    "people": "People API",
}


class GoogleRejected(HTTPException):
    """The provider returned a rejection, distinct from an unknown delivery."""


def utc(value):
    return value.replace(tzinfo=timezone.utc) if value.tzinfo is None else value


def service_settings(row):
    return (
        json.loads(decrypt(row.encrypted_settings))
        if row and row.encrypted_settings
        else {}
    )


def save_service_settings(db, row, values):
    row.encrypted_settings = encrypt(json.dumps(values))
    db.commit()


async def google_request(db, user_id, purpose, method, path, **kwargs):
    api, separator, remainder = path.partition("/")
    if not separator or api not in GOOGLE_API_ROOTS:
        raise HTTPException(422, "Unsupported Google API")
    token = await access_token(db, user_id, purpose)
    async with httpx.AsyncClient(timeout=30) as client:
        try:
            response = await client.request(
                method,
                GOOGLE_API_ROOTS[api] + remainder,
                headers={
                    "Authorization": "Bearer " + token,
                    **kwargs.pop("headers", {}),
                },
                **kwargs,
            )
        except httpx.HTTPError:
            raise HTTPException(
                502,
                "Google could not be reached. The action may need checking before retrying",
            ) from None
    if response.status_code in {401, 403}:
        try:
            error = response.json().get("error", {})
            disabled = any(
                item.get("reason") == "accessNotConfigured"
                for item in error.get("errors", [])
            ) or any(
                item.get("reason") == "SERVICE_DISABLED"
                for item in error.get("details", [])
            )
        except (ValueError, TypeError, AttributeError):
            disabled = False
        if disabled:
            raise GoogleRejected(
                409,
                f"The app owner must enable {GOOGLE_API_NAMES[api]} in Google Cloud before this connection can be used.",
            )
        raise GoogleRejected(
            409,
            "Google access denied. Check the service API is enabled, file permission and connected account",
        )
    if not response.is_success:
        raise GoogleRejected(
            502, f"Google operation failed (HTTP {response.status_code})"
        )
    if len(response.content) > 1_500_000:
        raise HTTPException(413, "Result is too large. Choose a smaller file or range")
    return response.json() if response.content else {}


def github_credential(db, user_id):
    row = credential(db, user_id, "github")
    if not row:
        raise HTTPException(409, "Connect GitHub in Integrations first")
    return row


def github_token_values(data, require_refresh=False):
    token, refresh = data.get("access_token"), data.get("refresh_token") or ""
    if not isinstance(token, str) or not token or not isinstance(refresh, str):
        raise HTTPException(502, "GitHub returned an invalid token response")
    expires_at = None
    if data.get("expires_in") is not None:
        try:
            lifetime = int(data["expires_in"])
            if lifetime <= 0 or lifetime > 31_536_000:
                raise ValueError
            expires_at = datetime.now(timezone.utc) + timedelta(seconds=lifetime)
        except (ValueError, TypeError, OverflowError):
            raise HTTPException(
                502, "GitHub returned an invalid token expiry"
            ) from None
    if require_refresh and (not refresh or expires_at is None):
        raise HTTPException(502, "GitHub returned incomplete refresh credentials")
    return {
        "encrypted_access_token": encrypt(token),
        "encrypted_refresh_token": encrypt(refresh) if refresh else "",
        "access_token_expires_at": expires_at,
    }


async def github_access_token(db, user_id):
    row = github_credential(db, user_id)
    now = datetime.now(timezone.utc)
    if row.encrypted_access_token and (
        row.access_token_expires_at is None
        or utc(row.access_token_expires_at) > now + timedelta(minutes=2)
    ):
        return decrypt(row.encrypted_access_token)
    # PostgreSQL serializes refresh-token rotation per credential. Read it again
    # after acquiring the lock, since another request may already have refreshed.
    row = (
        db.query(ServiceCredential)
        .filter_by(user_id=user_id, service="github")
        .populate_existing()
        .with_for_update()
        .first()
    )
    if (
        row
        and row.encrypted_access_token
        and (
            row.access_token_expires_at is None
            or utc(row.access_token_expires_at)
            > datetime.now(timezone.utc) + timedelta(minutes=2)
        )
    ):
        token = decrypt(row.encrypted_access_token)
        db.commit()
        return token
    if row is None or not row.encrypted_refresh_token:
        db.rollback()
        raise HTTPException(
            409, "GitHub session expired. Reconnect GitHub in Integrations"
        )
    from app.routers.connectors import github_config

    config = github_config(db)
    if not config["client_id"] or not config["client_secret"]:
        db.rollback()
        raise HTTPException(503, "The owner must configure the GitHub OAuth app")
    previous = row.encrypted_refresh_token
    try:
        async with httpx.AsyncClient(timeout=25) as client:
            response = await client.post(
                "https://github.com/login/oauth/access_token",
                headers={"Accept": "application/json"},
                data={
                    "client_id": config["client_id"],
                    "client_secret": config["client_secret"],
                    "grant_type": "refresh_token",
                    "refresh_token": decrypt(previous),
                },
            )
        data = response.json()
        if not response.is_success or data.get("error"):
            raise HTTPException(
                409, "GitHub access expired or was revoked. Reconnect GitHub"
            )
        values = github_token_values(data, require_refresh=True)
    except (httpx.HTTPError, ValueError):
        db.rollback()
        raise HTTPException(
            502, "GitHub token refresh is temporarily unavailable. Try again"
        ) from None
    except HTTPException:
        db.rollback()
        raise
    changed = db.execute(
        update(ServiceCredential)
        .where(
            ServiceCredential.id == row.id,
            ServiceCredential.user_id == user_id,
            ServiceCredential.encrypted_refresh_token == previous,
        )
        .values(**values)
    )
    if changed.rowcount != 1:
        db.rollback()
        raise HTTPException(409, "The GitHub connection changed. Try the request again")
    db.commit()
    return data["access_token"]


async def github_request(db, user_id, method, path, **kwargs):
    token = await github_access_token(db, user_id)
    async with httpx.AsyncClient(timeout=30) as client:
        try:
            response = await client.request(
                method,
                "https://api.github.com/" + path,
                headers={
                    "Authorization": "Bearer " + token,
                    "Accept": "application/vnd.github+json",
                    "X-GitHub-Api-Version": "2022-11-28",
                },
                **kwargs,
            )
        except httpx.HTTPError:
            raise HTTPException(
                502,
                "GitHub could not be reached; check the repository before retrying a write",
            ) from None
    if response.status_code in {401, 403}:
        raise HTTPException(
            409,
            "GitHub access denied or rate limit reached. Reconnect or check repository access",
        )
    if not response.is_success:
        raise HTTPException(
            502, f"GitHub operation failed (HTTP {response.status_code})"
        )
    return response.json() if response.content else {}


def repository_access(db, user_id, repository):
    if not re.fullmatch(r"(?:[A-Za-z0-9_.-]+/)?[A-Za-z0-9_.-]+", repository):
        raise HTTPException(422, "Use a repository name, optionally with its owner")
    row = github_credential(db, user_id)
    enabled = service_settings(row).get("repositories", [])
    matches = [name for name in enabled if name.casefold() == repository.casefold() or name.split("/", 1)[-1].casefold() == repository.casefold()]
    if len(matches) > 1:
        raise HTTPException(409, "More than one enabled repository has that name. Choose its owner too.")
    if not matches:
        raise HTTPException(403, "Enable this repository in Integrations first")
    return matches[0].split("/", 1)


async def github_mcp(db, user_id, name, arguments):
    from mcp import ClientSession
    from mcp.client.streamable_http import streamable_http_client

    token = await github_access_token(db, user_id)
    try:
        async with asyncio.timeout(45):
            async with httpx.AsyncClient(
                headers={"Authorization": "Bearer " + token}, timeout=35
            ) as client:
                async with streamable_http_client(GITHUB_MCP, http_client=client) as (
                    read,
                    write,
                    _,
                ):
                    async with ClientSession(read, write) as session:
                        await session.initialize()
                        listing = await session.list_tools()
                        if name not in {tool.name for tool in listing.tools}:
                            raise HTTPException(
                                409,
                                "GitHub MCP does not expose this tool for your account",
                            )
                        result = await session.call_tool(name, arguments)
                        if result.isError:
                            raise HTTPException(
                                502,
                                "GitHub MCP could not complete this tool. Check repository access and branch state",
                            )
                        resources = [
                            item.resource.text
                            for item in result.content
                            if item.type == "resource"
                            and hasattr(item.resource, "text")
                        ]
                        # GitHub returns source text as an embedded MCP resource;
                        # the accompanying text block only describes the download.
                        content = "\n".join(
                            resources
                            or [
                                item.text
                                for item in result.content
                                if item.type == "text"
                            ]
                        )
                        if len(content) > 60000:
                            raise HTTPException(
                                413,
                                "Repository result is too large. Read a smaller file or path",
                            )
                        return content
    except HTTPException:
        raise
    except Exception:
        raise HTTPException(
            502, "GitHub MCP is unavailable. Reconnect or retry the read later"
        ) from None


class Strict(BaseModel):
    model_config = ConfigDict(extra="forbid")


class EmailDraft(Strict):
    recipients: list[EmailStr] = Field(min_length=1, max_length=5)
    subject: str = Field(min_length=1, max_length=200)
    body: str = Field(min_length=1, max_length=12000)


class FileTarget(Strict):
    file_id: str | None = Field(default=None, pattern=r"^[A-Za-z0-9_-]{8,200}$", description="Known file ID, or use file_name instead")
    file_name: str | None = Field(default=None, min_length=1, max_length=180, description="Human-readable file title; Python resolves it within this account's accessible files")

    @model_validator(mode="after")
    def one_target(self):
        if bool(self.file_id) == bool(self.file_name and self.file_name.strip()):
            raise ValueError("Choose one file by name or ID")
        return self


class DocumentEdit(FileTarget):
    text: str = Field(min_length=1, max_length=30000)
    replace: bool = False


class SheetEdit(FileTarget):
    range: str = Field(min_length=1, max_length=100)
    values: list[list[str | int | float | bool]] = Field(min_length=1, max_length=100)


class CalendarEvent(Strict):
    summary: str = Field(min_length=1, max_length=200)
    start: datetime
    end: datetime
    description: str = Field(default="", max_length=3000)
    reminder_minutes: int = Field(default=30, ge=0, le=40320)


class CalendarUpdate(CalendarEvent):
    event_id: str | None = Field(default=None, pattern=r"^[A-Za-z0-9_-]{5,200}$")
    event_name: str | None = Field(default=None, min_length=1, max_length=200, description="Existing event title; trusted Python resolves a unique upcoming match")

    @model_validator(mode="after")
    def one_event(self):
        if bool(self.event_id) == bool(self.event_name and self.event_name.strip()):
            raise ValueError("Choose one event by name or ID")
        return self


def resource_name(value):
    return " ".join(re.findall(r"[^\W_]+", value.casefold()))


async def resolve_file_target(db, user_id, arguments, mime_type):
    data = dict(arguments)
    target = FileTarget(file_id=data.get("file_id"), file_name=data.get("file_name"))
    name = target.file_name
    data.pop("file_name", None)
    if not name:
        data["file_id"] = target.file_id
        return data
    words = re.findall(r"[^\W_]+", name)[:40]
    if not words:
        raise HTTPException(422, "Use a readable file title")
    # Search only metadata accessible through this user's drive.file grant.
    # Name terms contain no quotes/backslashes, so cannot alter Drive's query.
    terms = list(dict.fromkeys((words[0], words[-1])))
    query = "trashed = false and mimeType = '" + mime_type + "'" + "".join(" and name contains '" + word + "'" for word in terms)
    result = await google_request(db, user_id, "drive", "GET", "drive/v3/files", params={"q": query, "pageSize": 100, "fields": "files(id,name,mimeType),nextPageToken"})
    matches = [item for item in result.get("files", []) if resource_name(item.get("name", "")) == resource_name(name)]
    if not matches:
        requested_words = set(resource_name(name).split())
        matches = [item for item in result.get("files", []) if requested_words <= set(resource_name(item.get("name", "")).split())]
    if result.get("nextPageToken") or len(matches) > 1:
        raise HTTPException(409, "More than one file may match. Choose the intended file with Google Picker or use a more specific title.")
    if not matches:
        raise HTTPException(409, "No accessible file matches that title. Choose it in Integrations first or check its name.")
    data["file_id"] = matches[0]["id"]
    return data


class GithubEdit(Strict):
    repository: str = Field(min_length=3, max_length=200)
    path: str = Field(min_length=1, max_length=240)
    content: str = Field(max_length=40000)
    message: str = Field(min_length=1, max_length=160)


class GithubRename(Strict):
    repository: str = Field(min_length=3, max_length=200)
    new_name: str = Field(pattern=r"^[A-Za-z0-9_.-]{1,100}$")


OPERATIONS = {
    "gmail_send": ("gmail_send", EmailDraft),
    "docs_edit": ("drive", DocumentEdit),
    "sheets_edit": ("drive", SheetEdit),
    "calendar_create": ("calendar", CalendarEvent),
    "calendar_update": ("calendar", CalendarUpdate),
    "github_edit": ("github", GithubEdit),
    "github_rename": ("github", GithubRename),
}


def proposal_out(row):
    return {
        "id": row.id,
        "service": row.service,
        "operation": row.operation,
        "status": row.status,
        "expires_at": row.expires_at.isoformat(),
        "preview": json.loads(decrypt(row.encrypted_payload)),
        "result": json.loads(decrypt(row.encrypted_result))
        if row.encrypted_result
        else None,
    }


async def propose(db, user_id, operation, arguments):
    if operation not in OPERATIONS:
        raise HTTPException(422, "Unsupported action")
    service, model = OPERATIONS[operation]
    data = model.model_validate(arguments).model_dump(mode="json", exclude_none=True)
    if not credential(db, user_id, service):
        raise HTTPException(409, "Connect the service in Integrations first")
    if operation in {"docs_edit", "sheets_edit"}:
        data = await resolve_file_target(db, user_id, data, "application/vnd.google-apps.document" if operation == "docs_edit" else "application/vnd.google-apps.spreadsheet")
    if operation in {"github_edit", "github_rename"}:
        owner, repo = repository_access(db, user_id, data["repository"])
        data["repository"] = owner + "/" + repo
    if (
        db.query(ActionProposal)
        .filter_by(user_id=user_id, status="pending")
        .filter(ActionProposal.expires_at > datetime.now(timezone.utc))
        .count()
        >= 30
    ):
        raise HTTPException(429, "Review or dismiss your pending actions first")
    if operation == "gmail_send":
        if any(char in data["subject"] for char in "\r\n"):
            raise HTTPException(422, "Email subject must be one line")
        data["recipients"] = list(dict.fromkeys(data["recipients"]))
        data["sender"] = credential(db, user_id, service).google_email
    elif operation == "docs_edit":
        doc = await google_request(
            db, user_id, "drive", "GET", "docs/v1/documents/" + data["file_id"]
        )
        if not doc.get("revisionId"):
            raise HTTPException(
                409, "Cannot safely edit this document without a revision ID"
            )
        data["revision_id"] = doc["revisionId"]
        data["title"] = doc.get("title", "Google document")
        data["end_index"] = max(
            (
                part.get("endIndex", 1)
                for part in doc.get("body", {}).get("content", [])
            ),
            default=1,
        )
    elif operation == "sheets_edit":
        if any(
            len(row) > 26 or any(len(str(value)) > 2000 for value in row)
            for row in data["values"]
        ):
            raise HTTPException(
                413, "Use up to 100 rows, 26 columns and 2,000 characters per cell"
            )
        if not re.fullmatch(
            r"(?:(?:'[^']+'|[^!':]+)!)?[A-Za-z]{1,3}[1-9][0-9]*(?::[A-Za-z]{1,3}[1-9][0-9]*)?",
            data["range"],
        ):
            raise HTTPException(422, "Use an A1 range such as Sheet1!A1:B4")
        old = await google_request(
            db,
            user_id,
            "drive",
            "GET",
            f"sheets/v4/spreadsheets/{data['file_id']}/values/{quote(data['range'], safe='')}",
        )
        data["previous_values"] = old.get("values", [])
    elif operation in {"calendar_create", "calendar_update"}:
        start, end = (
            datetime.fromisoformat(data["start"]),
            datetime.fromisoformat(data["end"]),
        )
        if start.tzinfo is None or end.tzinfo is None or end <= start:
            raise HTTPException(
                422, "Use start/end with a timezone, and end after start"
            )
        if (end - start).total_seconds() > 604800:
            raise HTTPException(422, "Use an event shorter than one week")
        if operation == "calendar_update":
            calendar_id = service_settings(credential(db, user_id, "calendar")).get(
                "calendar_id"
            )
            if not calendar_id:
                raise HTTPException(
                    409, "Create a PersonalPilot event before updating it"
                )
            if data.get("event_name"):
                target_name = data.pop("event_name")
                now = datetime.now(timezone.utc)
                candidates = await google_request(db, user_id, "calendar", "GET", f"calendar/v3/calendars/{quote(calendar_id, safe='')}/events", params={"q": target_name, "singleEvents": "true", "timeMin": now.isoformat(), "timeMax": (now + timedelta(days=14)).isoformat(), "maxResults": 50})
                matches = [item for item in candidates.get("items", []) if resource_name(item.get("summary", "")) == resource_name(target_name) and item.get("status") != "cancelled"]
                if candidates.get("nextPageToken") or len(matches) != 1:
                    raise HTTPException(409, "Choose one uniquely named upcoming PersonalPilot event. No matching event or multiple matches were found.")
                data["event_id"] = matches[0]["id"]
            existing = await google_request(
                db,
                user_id,
                "calendar",
                "GET",
                f"calendar/v3/calendars/{quote(calendar_id, safe='')}/events/{data['event_id']}",
            )
            if existing.get("attendees"):
                raise HTTPException(
                    409, "Events with guests must be edited in Google Calendar"
                )
            data["event_etag"] = existing.get("etag")
    elif operation == "github_rename":
        owner, repo = repository_access(db, user_id, data["repository"])
        current = await github_request(db, user_id, "GET", f"repos/{owner}/{repo}")
        if not current.get("permissions", {}).get("admin"):
            raise HTTPException(
                403, "Repository admin permission is required to rename"
            )
        if data["new_name"] in {".", ".."}:
            raise HTTPException(422, "Choose a repository name")
        data["repository_id"] = current["id"]
    elif operation == "github_edit":
        owner, repo = repository_access(db, user_id, data["repository"])
        path = data["path"]
        if (
            path.startswith("/")
            or ".." in path.split("/")
            or "\\" in path
            or path.startswith(".github/")
            or re.search(r"(^|/)(\.env[^/]*|.*\.(pem|key))$", path, re.I)
        ):
            raise HTTPException(
                422,
                "Choose a regular source/document file; workflow and credential edits are excluded",
            )
        info = await github_request(db, user_id, "GET", f"repos/{owner}/{repo}")
        data["base_branch"] = info["default_branch"]
        current = await github_request(
            db,
            user_id,
            "GET",
            f"repos/{owner}/{repo}/contents/{quote(path, safe='/')}",
            params={"ref": info["default_branch"]},
        )
        if (
            not isinstance(current, dict)
            or current.get("encoding") != "base64"
            or current.get("size", 0) > 40000
        ):
            raise HTTPException(422, "Edit an existing UTF-8 file up to 40 KB")
        try:
            original = base64.b64decode(current["content"]).decode("utf-8")
        except (ValueError, UnicodeError):
            raise HTTPException(422, "Only UTF-8 text edits are supported") from None
        data["source_sha"] = current["sha"]
        data["diff"] = "".join(
            difflib.unified_diff(
                original.splitlines(True),
                data["content"].splitlines(True),
                fromfile=path,
                tofile=path,
            )
        )
        if not data["diff"]:
            raise HTTPException(409, "The proposed file has no changes")
    data["account"] = credential(db, user_id, service).google_email
    now = datetime.now(timezone.utc)
    row = ActionProposal(
        user_id=user_id,
        service=service,
        operation=operation,
        encrypted_payload=encrypt(json.dumps(data)),
        expires_at=now + timedelta(minutes=20),
    )
    db.add(row)
    db.commit()
    return {
        "proposal_id": row.id,
        "operation": operation,
        "status": "awaiting_user_approval",
        "notice": "No external change made. The user must review this exact proposal.",
        **({"permission_checked": "Repository admin permission verified"} if operation == "github_rename" else {}),
    }


async def execute_proposal(db, user_id, proposal_id):
    row = db.query(ActionProposal).filter_by(id=proposal_id, user_id=user_id).first()
    if not row:
        raise HTTPException(404, "Action not found")
    if row.status != "pending":
        raise HTTPException(
            409,
            "This action was already handled. Check its result before creating another",
        )
    if utc(row.expires_at) <= datetime.now(timezone.utc):
        raise HTTPException(410, "Action expired. Prepare and review a new proposal")
    data = json.loads(decrypt(row.encrypted_payload))
    account = credential(db, user_id, row.service)
    if not account or account.google_email != data.get("account"):
        raise HTTPException(409, "Connected account changed. Prepare a new proposal")
    changed = db.execute(
        update(ActionProposal)
        .where(ActionProposal.id == row.id, ActionProposal.status == "pending")
        .values(status="executing")
    )
    if changed.rowcount != 1:
        db.rollback()
        raise HTTPException(409, "Action is already being handled")
    db.commit()
    result = {}
    try:
        if row.operation == "gmail_send":
            results = []
            for recipient in data["recipients"]:
                message = EmailMessage()
                message["To"], message["Subject"] = recipient, data["subject"]
                message["From"] = data["sender"]
                message["Message-ID"] = (
                    f"<{row.id}.{hashlib.sha256(recipient.encode()).hexdigest()[:12]}@personalpilot.local>"
                )
                message.set_content(data["body"])
                # Persist an in-flight marker before each send. Never automatically retry it.
                results.append({"recipient": recipient, "status": "uncertain"})
                row.encrypted_result = encrypt(json.dumps({"deliveries": results}))
                db.commit()
                try:
                    sent = await google_request(
                        db,
                        user_id,
                        "gmail_send",
                        "POST",
                        "gmail/v1/users/me/messages/send",
                        json={
                            "raw": base64.urlsafe_b64encode(message.as_bytes()).decode()
                        },
                    )
                    results[-1] = {
                        "recipient": recipient,
                        "status": "sent",
                        "message_id": sent.get("id"),
                    }
                except HTTPException as error:
                    # A timed-out send may have been accepted; do not resend blindly.
                    results[-1]["status"] = (
                        "failed" if isinstance(error, GoogleRejected) else "uncertain"
                    )
                    results.extend(
                        {"recipient": address, "status": "not_attempted"}
                        for address in data["recipients"][len(results) :]
                    )
                    break
                row.encrypted_result = encrypt(json.dumps({"deliveries": results}))
                db.commit()
            result = {
                "deliveries": results,
                "note": "Separate messages; uncertain deliveries are never automatically retried",
            }
            row.status = (
                "completed"
                if len(results) == len(data["recipients"])
                and all(item["status"] == "sent" for item in results)
                else "needs_review"
            )
        elif row.operation == "docs_edit":
            requests = []
            if data["replace"] and data["end_index"] > 2:
                requests.append(
                    {
                        "deleteContentRange": {
                            "range": {
                                "startIndex": 1,
                                "endIndex": data["end_index"] - 1,
                            }
                        }
                    }
                )
            requests.append(
                {"insertText": {"endOfSegmentLocation": {}, "text": data["text"]}}
            )
            await google_request(
                db,
                user_id,
                "drive",
                "POST",
                f"docs/v1/documents/{data['file_id']}:batchUpdate",
                json={
                    "writeControl": {"requiredRevisionId": data["revision_id"]},
                    "requests": requests,
                },
            )
            result = {
                "status": "saved",
                "url": f"https://docs.google.com/document/d/{data['file_id']}/edit",
            }
        elif row.operation == "sheets_edit":
            path = f"sheets/v4/spreadsheets/{data['file_id']}/values/{quote(data['range'], safe='')}"
            current = await google_request(db, user_id, "drive", "GET", path)
            if current.get("values", []) != data["previous_values"]:
                raise HTTPException(
                    409, "Cells changed since preview. Prepare a new proposal"
                )
            result = await google_request(
                db,
                user_id,
                "drive",
                "PUT",
                path,
                params={"valueInputOption": "RAW"},
                json={"values": data["values"]},
            )
            result["url"] = (
                f"https://docs.google.com/spreadsheets/d/{data['file_id']}/edit"
            )
        elif row.operation in {"calendar_create", "calendar_update"}:
            account = credential(db, user_id, "calendar")
            preferences = service_settings(account)
            calendar_id = preferences.get("calendar_id")
            if not calendar_id:
                calendar = await google_request(
                    db,
                    user_id,
                    "calendar",
                    "POST",
                    "calendar/v3/calendars",
                    json={"summary": "PersonalPilot"},
                )
                calendar_id = calendar["id"]
                save_service_settings(
                    db, account, {**preferences, "calendar_id": calendar_id}
                )
            updating = row.operation == "calendar_update"
            path = f"calendar/v3/calendars/{quote(calendar_id, safe='')}/events" + (
                "/" + data["event_id"] if updating else ""
            )
            extra = (
                {"headers": {"If-Match": data["event_etag"]}}
                if updating and data.get("event_etag")
                else {}
            )
            result = await google_request(
                db,
                user_id,
                "calendar",
                "PUT" if updating else "POST",
                path,
                **extra,
                params={"sendUpdates": "none"},
                json={
                    **({} if updating else {"id": row.id.replace("-", "")}),
                    "summary": data["summary"],
                    "description": data["description"],
                    "start": {"dateTime": data["start"]},
                    "end": {"dateTime": data["end"]},
                    "reminders": {
                        "useDefault": False,
                        "overrides": [
                            {"method": "popup", "minutes": data["reminder_minutes"]}
                        ],
                    },
                },
            )
            result = {
                "status": "updated" if updating else "created",
                "url": result.get("htmlLink"),
                "event_id": result.get("id"),
            }
        elif row.operation == "github_rename":
            owner, repo = repository_access(db, user_id, data["repository"])
            current = await github_request(db, user_id, "GET", f"repos/{owner}/{repo}")
            if current.get("id") != data["repository_id"]:
                raise HTTPException(409, "Repository changed since preview")
            renamed = await github_request(
                db,
                user_id,
                "PATCH",
                f"repos/{owner}/{repo}",
                json={"name": data["new_name"]},
            )
            account = github_credential(db, user_id)
            preferences = service_settings(account)
            preferences["repositories"] = [
                renamed["full_name"] if name == data["repository"] else name
                for name in preferences.get("repositories", [])
            ]
            save_service_settings(db, account, preferences)
            result = {
                "status": "renamed",
                "repository": renamed["full_name"],
                "url": renamed["html_url"],
                "note": "Update local Git remotes and any external deployment configuration that uses the old name",
            }
        elif row.operation == "github_edit":
            owner, repo = repository_access(db, user_id, data["repository"])
            current = await github_request(
                db,
                user_id,
                "GET",
                f"repos/{owner}/{repo}/contents/{quote(data['path'], safe='/')}",
                params={"ref": data["base_branch"]},
            )
            if current.get("sha") != data["source_sha"]:
                raise HTTPException(
                    409, "The source changed since preview. Prepare a new diff"
                )
            branch = "personalpilot/" + row.id[:12]
            await github_mcp(
                db,
                user_id,
                "create_branch",
                {
                    "owner": owner,
                    "repo": repo,
                    "branch": branch,
                    "from_branch": data["base_branch"],
                },
            )
            # The default branch can move between the first check and branch
            # creation. Recheck the actual new branch before replacing its file.
            branch_file = await github_request(
                db,
                user_id,
                "GET",
                f"repos/{owner}/{repo}/contents/{quote(data['path'], safe='/')}",
                params={"ref": branch},
            )
            if branch_file.get("sha") != data["source_sha"]:
                raise HTTPException(
                    409,
                    "Source changed while creating the branch. No file was pushed; prepare a new diff",
                )
            await github_mcp(
                db,
                user_id,
                "push_files",
                {
                    "owner": owner,
                    "repo": repo,
                    "branch": branch,
                    "message": data["message"],
                    "files": [{"path": data["path"], "content": data["content"]}],
                },
            )
            pr = await github_mcp(
                db,
                user_id,
                "create_pull_request",
                {
                    "owner": owner,
                    "repo": repo,
                    "head": branch,
                    "base": data["base_branch"],
                    "title": data["message"],
                    "body": "Reviewed change proposed through PersonalPilot.",
                    "draft": True,
                },
            )
            result = {
                "status": "draft_pr_created",
                "branch": branch,
                "pull_request": pr,
                "url": f"https://github.com/{owner}/{repo}/pulls",
                "note": "Builds and preview links depend on the repository's CI/deployment setup",
            }
            try:
                created = json.loads(pr) if isinstance(pr, str) else pr
                link = created.get("html_url") or created.get("url")
                if isinstance(link, str) and re.fullmatch(r"https://github\.com/" + re.escape(owner + "/" + repo) + r"/pull/\d+", link):
                    result["url"] = link
            except (ValueError, TypeError, AttributeError):
                pass
        if row.status == "executing":
            row.status = "completed"
        row.encrypted_result = encrypt(json.dumps(result))
        db.add(
            Notification(
                user_id=user_id,
                kind="action_result",
                title=f"{row.operation.replace('_', ' ').title()}: {row.status.replace('_', ' ')}",
                body="Open the action to review its result.",
                link="/notifications",
            )
        )
        db.commit()
        return proposal_out(row)
    except Exception as error:
        row.status = "needs_review"
        row.encrypted_result = encrypt(
            json.dumps(
                {
                    "notice": "The operation did not complete cleanly. Check the provider before retrying.",
                    "detail": str(error.detail)
                    if isinstance(error, HTTPException)
                    else "Provider connection interrupted",
                }
            )
        )
        db.commit()
        if isinstance(error, HTTPException):
            raise
        raise HTTPException(
            502, "Action interrupted; check its status and provider before retrying"
        ) from None
