"""Deploy with: python -X utf8 -m modal deploy model-deployment-check/modal_service.py"""

from pathlib import Path

import modal
from fastapi import Header, HTTPException


SERVICE_DIR = Path(__file__).resolve().parent
APP_NAME = "private-masker"
MODEL_SHA256 = "13f99dceb9939ca384c93b997fca9462baf2e4702dafae32fb424ea95edb626e"
MODEL_PATH = "/private-model/pii-masking-Q4_K_M.gguf"
RUNTIME_IMAGE = "ghcr.io/ggml-org/llama.cpp:server"

app = modal.App(APP_NAME)
weights = modal.Volume.from_name("private-masker-smoke-weights")
image = (
    modal.Image.from_registry(RUNTIME_IMAGE, add_python="3.11")
    .entrypoint([])
    .env({"MASKER_DEVICE": "cpu"})
    .pip_install("fastapi==0.168.0")
    .run_commands("test -x /app/llama-server")
    .add_local_file(SERVICE_DIR / "masking_runtime.py", "/root/masking_runtime.py")
    .add_local_file(
        SERVICE_DIR.parent / "personal-info-masker" / "system_prompt.txt",
        "/root/system_prompt.txt",
    )
)


@app.function(
    image=image,
    cpu=2,
    memory=8192,
    volumes={"/private-model": weights},
    min_containers=0,
    buffer_containers=0,
    max_containers=1,
    scaledown_window=2,
    timeout=300,
    retries=0,
    allow_pickle=False,
)
def mask_text(text: str, max_tokens: int = 1024) -> str:
    """Return the model's masked text; this is not a verified privacy guarantee."""
    import sys

    sys.path.insert(0, "/root")
    from masking_runtime import MaskingRuntime, validate_request

    validate_request(text, max_tokens)
    with MaskingRuntime(
        "/app/llama-server", MODEL_PATH, "/root/system_prompt.txt", MODEL_SHA256,
    ) as runtime:
        return runtime.mask(text, max_tokens)


@app.function(
    image=modal.Image.debian_slim(python_version="3.12").pip_install("fastapi==0.168.0"),
    secrets=[modal.Secret.from_name("private-masker-http-auth")],
    cpu=0.125, memory=512, min_containers=0, max_containers=1,
    scaledown_window=2, timeout=280,
)
@modal.fastapi_endpoint(method="POST", docs=False)
def mask_http(payload: dict, authorization: str = Header(default="")) -> dict:
    """Authenticated HTTP bridge for serverless backends without Modal SDK tokens."""
    import os
    import secrets
    token = os.environ.get("MASKING_API_TOKEN", "")
    if not token or not secrets.compare_digest(authorization, "Bearer " + token):
        raise HTTPException(401, "Masker authentication required")
    text, max_tokens = payload.get("text"), payload.get("max_tokens", 1024)
    if not isinstance(text, str) or not text.strip() or len(text) > 1800 or type(max_tokens) is not int or not 1 <= max_tokens <= 1024:
        raise HTTPException(400, "Use 1–1,800 characters and an output budget up to 1,024 tokens")
    try:
        return {"masked_text": mask_text.remote(text, max_tokens), "provider": "modal"}
    except Exception:
        raise HTTPException(503, "The masking worker is unavailable; start the local fallback if configured") from None
