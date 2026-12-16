"""Probe and register only the authenticated model bridge; never run inference."""

import hashlib
import hmac
import json
import ssl
import sys
import time
import urllib.error
import urllib.request
from pathlib import Path
import re
from urllib.parse import urlsplit
import certifi
from dotenv import dotenv_values

ROOT = Path(__file__).resolve().parents[1]


class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        # Never forward the private bridge token to a redirected destination.
        return None


def tunnel_origin(url):
    parsed = urlsplit(url)
    if (
        len(url) > 300
        or parsed.scheme != "https"
        or not re.fullmatch(r"[a-z0-9-]+\.(?:trycloudflare\.com|ngrok-free\.app|ngrok-free\.dev)", parsed.hostname or "")
        or parsed.username
        or parsed.password
        or parsed.port not in {None, 443}
        or parsed.query
        or parsed.fragment
        or parsed.path not in {"", "/"}
    ):
        raise ValueError("Only a supported HTTPS ngrok or Cloudflare model-tunnel origin is allowed")
    return url.rstrip("/")


def request_json(request, timeout):
    opener = urllib.request.build_opener(
        NoRedirect(),
        urllib.request.HTTPSHandler(context=ssl.create_default_context(cafile=certifi.where())),
    )
    with opener.open(request, timeout=timeout) as response:
        data = json.load(response)
    if not isinstance(data, dict):
        raise ValueError("Unexpected response")
    return data


def check_bridge(origin, values):
    request = urllib.request.Request(
        origin + "/health",
        headers={"Authorization": "Bearer " + values["LOCAL_MASKER_TOKEN"], "ngrok-skip-browser-warning": "true"},
    )
    data = request_json(request, timeout=6)
    if data.get("device") != "local-masker" or data.get("weights_available") is not True:
        raise ValueError("Bridge or model file is not ready")


def registration_request(url, values):
    timestamp = int(time.time())
    signature = hmac.new(
        values["LOCAL_PAIRING_KEY"].encode(),
        f"{timestamp}\n{url}".encode(),
        hashlib.sha256,
    ).hexdigest()
    return urllib.request.Request(
        values["DEPLOYED_BACKEND_URL"].rstrip("/") + "/api/model-bridge/register",
        data=json.dumps({"url": url, "timestamp": timestamp, "signature": signature}).encode(),
        headers={"Content-Type": "application/json"},
    )


def register(url, values, attempts=8):
    if not values.get("DEPLOYED_BACKEND_URL"):
        print("Hosted backend URL is not saved yet. Local inference is available, but hosted pairing is not configured.")
        return 3
    for attempt in range(attempts):
        try:
            result = request_json(registration_request(url, values), timeout=35)
            if result.get("registered") is not True:
                raise ValueError("Registration was not confirmed")
            print("Local model registered. Select Local in Privacy Lab, then Check connection.")
            return 0
        except (urllib.error.URLError, ValueError) as error:
            code = getattr(error, "code", None)
            if code in {400, 401, 403, 404}:
                print(f"Hosted pairing refused (HTTP {code}). Check the saved backend URL and pairing credentials; the local GPU bridge is still running.")
                return 3
            reason = f"HTTP {code}" if code else type(error).__name__
            print(f"Registration check {attempt + 1}/{attempts}: {reason}. Waiting for the hosted backend to verify the tunnel...", flush=True)
            if attempt < attempts - 1:
                time.sleep(3 * (attempt + 1))
    print("The hosted backend could not verify this tunnel. The launcher can replace it and retry.")
    return 2


def main(args=None):
    args = sys.argv[1:] if args is None else args
    values = dotenv_values(ROOT / "deployment/.env")
    try:
        if args == ["--health"]:
            check_bridge("http://127.0.0.1:8011", values)
            print("200")
            return 0
        if len(args) == 2 and args[0] == "--tunnel-health":
            check_bridge(tunnel_origin(args[1]), values)
            print("200")
            return 0
        if len(args) == 2 and args[0] == "--register-once":
            return register(tunnel_origin(args[1]), values, attempts=1)
        if len(args) != 1:
            print("Use --health, --tunnel-health URL, or URL to register.")
            return 3
        return register(tunnel_origin(args[0]), values)
    except (urllib.error.URLError, ValueError, KeyError) as error:
        code = getattr(error, "code", None)
        reason = f"HTTP {code}" if code else type(error).__name__
        print(f"Model connection is not ready ({reason}).", file=sys.stderr)
        return 2


if __name__ == "__main__":
    raise SystemExit(main())
