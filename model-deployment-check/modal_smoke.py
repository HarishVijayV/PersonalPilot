"""Ephemeral Modal test: one CPU call by default, with no public HTTP endpoint."""

import json
import os
from pathlib import Path

import modal


CHECK_DIR = Path(__file__).resolve().parent
MODEL_NAME = "pii-masking-Q4_K_M.gguf"
MODEL_SOURCE = "workspace:personal-info-masker/pii-masking-Q4_K_M.gguf"
EXPECTED_MODEL_BYTES = 2783446240
EXPECTED_MODEL_SHA256 = "13f99dceb9939ca384c93b997fca9462baf2e4702dafae32fb424ea95edb626e"
MODEL_ROOT = "/private-model"
DEVICE = os.environ.get("MASKER_DEVICE", "cpu").lower()
if DEVICE not in {"cpu", "gpu"}:
    raise ValueError("MASKER_DEVICE must be cpu or gpu")
RUNTIME_IMAGE = "ghcr.io/ggml-org/llama.cpp:" + ("server-cuda" if DEVICE == "gpu" else "server")

app = modal.App("private-masker-smoke-check")
# Upload only the GGUF file to this private volume before running the test.
# Creation is explicit in the README, so a misspelled name cannot create it here.
weights = modal.Volume.from_name("private-masker-smoke-weights")
image = (
    modal.Image.from_registry(
        RUNTIME_IMAGE, add_python="3.11"
    )
    .entrypoint([])
    .env({"MASKER_DEVICE": DEVICE})
    .run_commands("test -x /app/llama-server")
    .add_local_file(CHECK_DIR / "smoke_check.py", "/root/smoke_check.py")
    .add_local_file(
        CHECK_DIR.parent / "personal-info-masker" / "system_prompt.txt",
        "/root/system_prompt.txt",
    )
)


@app.function(
    image=image,
    gpu="T4" if DEVICE == "gpu" else None,
    cpu=1 if DEVICE == "gpu" else 2,
    memory=8192,
    volumes={MODEL_ROOT: weights},
    timeout=360,
    retries=0,
    min_containers=0,
    max_containers=1,
    scaledown_window=2,
)
def check_model():
    import hashlib
    import sys
    import time

    started = time.monotonic()

    sys.path.insert(0, "/root")
    from smoke_check import run_check

    model_path = Path(MODEL_ROOT) / MODEL_NAME
    if not model_path.is_file() or model_path.stat().st_size != EXPECTED_MODEL_BYTES:
        raise RuntimeError("The volume must contain the verified 2.78 GB workspace artifact.")
    with model_path.open("rb") as artifact:
        actual_sha256 = hashlib.file_digest(artifact, "sha256").hexdigest()
    if actual_sha256 != EXPECTED_MODEL_SHA256:
        raise RuntimeError("Model SHA256 differs from the verified workspace artifact.")

    report = run_check(
        "/app/llama-server",
        str(model_path),
        "/root/system_prompt.txt",
        gpu_layers=99 if DEVICE == "gpu" else 0,
        cpu_threads=2 if DEVICE == "gpu" else 4,
        generation_timeout=90 if DEVICE == "gpu" else 180,
    )
    report["model_source"] = MODEL_SOURCE
    report["model_sha256"] = actual_sha256
    report["function_seconds_including_integrity_check"] = round(time.monotonic() - started, 3)
    return report


@app.local_entrypoint()
def main():
    # modal run is attached and ephemeral. Do not use --detach or modal deploy.
    report = check_model.remote()
    report["execution_location"] = "Modal T4" if DEVICE == "gpu" else "Modal CPU"
    report["runtime_image"] = RUNTIME_IMAGE
    report["modal_app_id"] = app.app_id
    formatted = json.dumps(report, indent=2, ensure_ascii=True)
    (CHECK_DIR / "modal_result.json").write_text(formatted + "\n", encoding="utf-8")
    print(formatted)
