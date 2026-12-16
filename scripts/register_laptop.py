"""Register only the model tunnel, using a scoped HMAC credential."""

import hashlib
import hmac
import json
import ssl
import sys
import time
import urllib.error
import urllib.request
from pathlib import Path
import certifi
from dotenv import dotenv_values

root = Path(__file__).resolve().parents[1]
values = dotenv_values(root / "deployment/.env")
if sys.argv[1:] == ["--health"]:
    try:
        request = urllib.request.Request(
            "http://127.0.0.1:8011/health",
            headers={"Authorization": "Bearer " + values["LOCAL_MASKER_TOKEN"]},
        )
        with urllib.request.urlopen(request, timeout=3) as response:
            data = json.load(response)
        if data.get("device") != "local-masker" or not data.get("weights_available"):
            raise ValueError("Bridge is not ready")
        print("200")
        raise SystemExit(0)
    except (urllib.error.URLError, ValueError, KeyError):
        raise SystemExit(1)
backend = values.get("DEPLOYED_BACKEND_URL", "")
if not backend:
    print("Hosted backend URL is not saved yet. Local app still works.")
    raise SystemExit(0)
url = sys.argv[1].rstrip("/")
for attempt in range(6):
    timestamp = int(time.time())
    signature = hmac.new(
        values["LOCAL_PAIRING_KEY"].encode(),
        f"{timestamp}\n{url}".encode(),
        hashlib.sha256,
    ).hexdigest()
    body = json.dumps(
        {"url": url, "timestamp": timestamp, "signature": signature}
    ).encode()
    request = urllib.request.Request(
        backend.rstrip("/") + "/api/model-bridge/register",
        data=body,
        headers={"Content-Type": "application/json"},
    )
    try:
        with urllib.request.urlopen(
            request,
            timeout=35,
            context=ssl.create_default_context(cafile=certifi.where()),
        ) as response:
            result = json.load(response)
        print(
            "Local model registered. Select Local in Privacy Lab; Auto tries Modal first on the hosted app."
        )
        raise SystemExit(0)
    except (urllib.error.URLError, ValueError) as error:
        print(
            "Registration retry:",
            type(error).__name__,
            getattr(error, "code", "connection unavailable"),
            flush=True,
        )
        if attempt == 5:
            print(
                "Automatic tunnel registration failed. Local app works; check hosted Settings or rerun this launcher."
            )
            raise SystemExit(1)
        time.sleep(3)
