"""Set production env vars through the authenticated Vercel CLI, using stdin."""

import os
import shutil
import subprocess
import sys
from pathlib import Path
from dotenv import dotenv_values, set_key

ROOT = Path(__file__).resolve().parents[1]
private = ROOT / "deployment/.env"
values = dotenv_values(private)
local = dotenv_values(ROOT / "backend/.env")
backend_url = "https://careerlens-api-hv.vercel.app"
frontend_url = "https://personalpilot-hv.vercel.app"
set_key(private, "DEPLOYED_BACKEND_URL", backend_url)
set_key(private, "DEPLOYED_FRONTEND_URL", frontend_url)
if sys.argv[1] == "backend":
    env = {
        key: values.get(key) or local.get(key) or ""
        for key in (
            "DATABASE_URL",
            "JWT_SECRET_KEY",
            "TOKEN_ENCRYPTION_KEY",
            "ADMIN_SETUP_TOKEN",
            "FIREWORKS_API_KEY",
            "GOOGLE_CLIENT_ID",
            "GOOGLE_CLIENT_SECRET",
            "GOOGLE_PICKER_API_KEY",
            "GOOGLE_PROJECT_NUMBER",
            "GITHUB_CLIENT_ID",
            "GITHUB_CLIENT_SECRET",
            "MASKING_API_TOKEN",
            "LOCAL_MASKER_TOKEN",
            "LOCAL_PAIRING_KEY",
        )
    }
    env.update(
        APP_ENV="production",
        COOKIE_SECURE="true",
        FRONTEND_URL=frontend_url,
        FRONTEND_ALIASES="https://careerlens-workspace-hv.vercel.app",
        REGISTRATION_OPEN="true",
        MAX_USERS="10",
        MASKING_PROVIDER="http",
        MASKING_API_URL=values["MASKING_API_URL"],
        EMBEDDING_CACHE_DIR="/tmp/careerlens-embeddings",
    )
    folder = ROOT / "backend"
else:
    env = {"API_BACKEND_URL": backend_url}
    folder = ROOT / "frontend"
npx = shutil.which("npx.cmd") or shutil.which("npx")
for key, value in env.items():
    if not value:
        continue
    result = subprocess.run(
        [
            npx,
            "--yes",
            "vercel@latest",
            "env",
            "add",
            key,
            "--environment",
            "production",
            "--sensitive",
            "--force",
            "--yes",
        ],
        cwd=folder,
        input=value,
        text=True,
        capture_output=True,
        encoding="utf-8",
    )
    if result.returncode:
        print(
            "Could not configure",
            key,
            "(CLI error; credential not displayed)",
            flush=True,
        )
        raise SystemExit(1)
    print("Configured", key, flush=True)
