"""Verified official Windows CUDA 12.4 runtime and loopback-only model bridge."""

import argparse
import hashlib
import io
import json
import os
from pathlib import Path
import re
import subprocess
import sys
import zipfile

import httpx
from dotenv import dotenv_values

ROOT = Path(__file__).resolve().parents[1]
CACHE = ROOT / "deployment/local-tools/llama-cuda12.4"


def runtime_exe():
    values = list(CACHE.rglob("llama-server.exe")) if CACHE.exists() else []
    return values[0] if len(values) == 1 else None


def prepare():
    executable = runtime_exe()
    if executable and (CACHE / "verified-runtime.json").is_file():
        return executable
    CACHE.mkdir(parents=True, exist_ok=True)
    with httpx.Client(timeout=90, follow_redirects=True, headers={"User-Agent": "PersonalPilot-local-setup"}) as client:
        response = client.get("https://api.github.com/repos/ggml-org/llama.cpp/releases/latest")
        response.raise_for_status()
        release = response.json()
        marker = next((a for a in release["assets"] if a["name"] == "nightly-tag.txt"), None)
        if marker:
            response = client.get(marker["browser_download_url"])
            response.raise_for_status()
            tag = response.text.strip()
            if not re.fullmatch(r"[A-Za-z0-9._-]{1,60}", tag):
                raise RuntimeError("Invalid official release tag")
            response = client.get("https://api.github.com/repos/ggml-org/llama.cpp/releases/tags/" + tag)
            response.raise_for_status()
            release = response.json()
        assets = [a for a in release["assets"] if a["name"].endswith("bin-win-cuda-12.4-x64.zip")]
        if len(assets) != 2 or not any(a["name"].startswith("cudart-") for a in assets):
            raise RuntimeError("The official release has no complete Windows CUDA 12.4 build")
        manifest = {"tag": release["tag_name"], "assets": []}
        for asset in assets:
            digest = asset.get("digest", "")
            if not re.fullmatch(r"sha256:[a-fA-F0-9]{64}", digest):
                raise RuntimeError("Official runtime checksum is missing")
            print("Downloading verified GPU runtime:", asset["name"], flush=True)
            archive = io.BytesIO()
            checksum = hashlib.sha256()
            with client.stream("GET", asset["browser_download_url"]) as response:
                response.raise_for_status()
                for chunk in response.iter_bytes():
                    checksum.update(chunk)
                    archive.write(chunk)
            if checksum.hexdigest() != digest[7:].lower():
                raise RuntimeError("GPU runtime checksum mismatch; nothing from this archive was executed")
            archive.seek(0)
            with zipfile.ZipFile(archive) as bundle:
                for member in bundle.infolist():
                    target = (CACHE / member.filename).resolve()
                    if not target.is_relative_to(CACHE.resolve()) or ((member.external_attr >> 16) & 0o170000) == 0o120000:
                        raise RuntimeError("Unsafe runtime archive path")
                bundle.extractall(CACHE)
            archive.close()
            manifest["assets"].append({"name": asset["name"], "sha256": digest[7:]})
        (CACHE / "verified-runtime.json").write_text(json.dumps(manifest, indent=2), encoding="utf-8")
    executable = runtime_exe()
    if not executable:
        raise RuntimeError("Verified archive did not contain one model server")
    return executable


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--prepare", action="store_true")
    args = parser.parse_args()
    executable = prepare()
    dll_paths = {str(executable.parent), str(CACHE), *(str(p.parent) for p in CACHE.rglob("*.dll"))}
    os.environ["PATH"] = os.pathsep.join(sorted(dll_paths)) + os.pathsep + os.environ["PATH"]
    if args.prepare:
        result = subprocess.run([str(executable), "--list-devices"], capture_output=True, text=True, timeout=30, creationflags=subprocess.CREATE_NO_WINDOW)
        devices = result.stdout + result.stderr
        if result.returncode or "CUDA0" not in devices:
            raise RuntimeError("CUDA GPU initialization failed. Check the NVIDIA driver; use -Cpu for the CPU option")
        print("CUDA runtime detected your NVIDIA GPU. Inference will verify actual offload.", flush=True)
        return
    values = dotenv_values(ROOT / "deployment/.env")
    if not values.get("LOCAL_MASKER_TOKEN"):
        raise RuntimeError("Prepare local configuration before starting the model bridge")
    os.environ.update(
        LOCAL_MASKER_TOKEN=values["LOCAL_MASKER_TOKEN"],
        MASKER_RUNTIME_EXE=str(executable),
        MASKER_MODEL_PATH=str(ROOT / "personal-info-masker/pii-masking-Q4_K_M.gguf"),
        MASKER_PROMPT_PATH=str(ROOT / "personal-info-masker/system_prompt.txt"),
        MASKER_GPU_LAYERS="999",
    )
    sys.path[:0] = [str(ROOT / "deployment"), str(ROOT / "model-deployment-check")]
    import uvicorn

    uvicorn.run("local_bridge:app", host="127.0.0.1", port=8011, access_log=False)


if __name__ == "__main__":
    main()
