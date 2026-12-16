"""Prepare ignored local configuration without displaying credentials."""

from pathlib import Path
import secrets
from dotenv import dotenv_values, set_key

ROOT = Path(__file__).resolve().parents[1]
private = ROOT / "deployment/.env"
private.parent.mkdir(exist_ok=True)
private.touch(exist_ok=True)
values = dotenv_values(private)
for name in (
    "JWT_SECRET_KEY",
    "TOKEN_ENCRYPTION_KEY",
    "ADMIN_SETUP_TOKEN",
    "LOCAL_MASKER_TOKEN",
    "LOCAL_PAIRING_KEY",
):
    if not values.get(name):
        set_key(private, name, secrets.token_urlsafe(48))
values = dotenv_values(private)
instructions = ROOT / "deployment/OWNER_SETUP.private.txt"
instructions.write_text(
    "Open "
    + (values.get("DEPLOYED_FRONTEND_URL") or "http://localhost:3000")
    + "/setup\nChoose your own email and password. Paste the setup token below only into that page.\n\nADMIN_SETUP_TOKEN="
    + values["ADMIN_SETUP_TOKEN"]
    + "\n",
    encoding="utf-8",
)
local = ROOT / "backend/.env"
current = dotenv_values(local) if local.exists() else {}
local.touch(exist_ok=True)
for name in (
    "JWT_SECRET_KEY",
    "TOKEN_ENCRYPTION_KEY",
    "ADMIN_SETUP_TOKEN",
    "LOCAL_MASKER_TOKEN",
    "LOCAL_PAIRING_KEY",
):
    if not current.get(name):
        set_key(local, name, values[name])
for name in (
    "FIREWORKS_API_KEY",
    "GOOGLE_CLIENT_ID",
    "GOOGLE_CLIENT_SECRET",
    "GOOGLE_PICKER_API_KEY",
    "GOOGLE_PROJECT_NUMBER",
    "GITHUB_CLIENT_ID",
    "GITHUB_CLIENT_SECRET",
):
    value = values.get(name)
    if value and not current.get(name):
        set_key(local, name, value)
if not current.get("DATABASE_URL"):
    target = ROOT / "backend/data/workspace.db"
    target.parent.mkdir(exist_ok=True)
    set_key(local, "DATABASE_URL", "sqlite:///" + target.as_posix())
for name, value in {
    "FRONTEND_URL": "http://localhost:3000",
    "APP_ENV": "development",
    "COOKIE_SECURE": "false",
    "EMBEDDING_CACHE_DIR": str(ROOT / "backend/data/embeddings"),
}.items():
    if not current.get(name):
        set_key(local, name, value)
frontend = ROOT / "frontend/.env.local"
frontend.touch(exist_ok=True)
set_key(frontend, "NEXT_PUBLIC_API_BASE_URL", "/api")
set_key(frontend, "API_BACKEND_URL", "http://127.0.0.1:8000")
print("Local server configuration ready. Secrets stay in ignored .env files.")
