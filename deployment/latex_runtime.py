"""Compile untrusted LaTeX in a short-lived, offline Docker container."""
import os
import shutil
import subprocess
import tempfile
import threading
import uuid
from pathlib import Path
from fastapi import HTTPException

IMAGE = "personalpilot-latex:0.17.0"
LABEL = "com.personalpilot.latex-job=true"
compile_lock = threading.Lock()


def available():
    if not shutil.which("docker"):
        return False
    try:
        result = subprocess.run(["docker", "image", "inspect", IMAGE], capture_output=True, timeout=5,
            creationflags=subprocess.CREATE_NO_WINDOW if os.name == "nt" else 0)
        return result.returncode == 0
    except (OSError, subprocess.TimeoutExpired):
        return False


def compile_pdf(source):
    if not available():
        raise HTTPException(503, "Local LaTeX renderer is not ready. Start the masker launcher with Docker running.")
    if not compile_lock.acquire(blocking=False):
        raise HTTPException(429, "The local document renderer is busy. Try again shortly.")
    base = (Path(os.environ.get("LOCALAPPDATA", tempfile.gettempdir())) / "PersonalPilot" / "latex-jobs").resolve()
    base.mkdir(parents=True, exist_ok=True)
    try:
        with tempfile.TemporaryDirectory(prefix="render-", dir=base) as name:
            job = Path(name).resolve()
            if not job.is_relative_to(base):
                raise HTTPException(500, "Invalid render workspace")
            (job / "resume.tex").write_text(source, encoding="utf-8")
            container_name = "personalpilot-latex-" + uuid.uuid4().hex
            command = ["docker", "run", "--rm", "--name", container_name, "--label", LABEL, "--network", "none", "--read-only", "--cap-drop", "ALL",
                "--security-opt", "no-new-privileges", "--memory", "384m", "--cpus", "1", "--pids-limit", "64",
                "--tmpfs", "/tmp:rw,noexec,nosuid,size=64m,uid=10001,gid=10001", "--tmpfs", "/output:rw,noexec,nosuid,size=16m,uid=10001,gid=10001",
                "--mount", f"type=bind,source={job},target=/input,readonly", IMAGE]
            try:
                result = subprocess.run(command, capture_output=True, timeout=50,
                    creationflags=subprocess.CREATE_NO_WINDOW if os.name == "nt" else 0)
            except subprocess.TimeoutExpired:
                subprocess.run(["docker", "rm", "-f", container_name], capture_output=True, timeout=10,
                    creationflags=subprocess.CREATE_NO_WINDOW if os.name == "nt" else 0)
                raise HTTPException(504, "LaTeX rendering reached its time limit") from None
            if result.returncode or not result.stdout.startswith(b"%PDF-"):
                if b"not found" in result.stderr or b"not cached" in result.stderr:
                    raise HTTPException(503, "The offline renderer needs a package update. Run start-masker.bat to prepare the current renderer image.")
                raise HTTPException(422, "The LaTeX source could not compile with the cached resume packages. Check its syntax or use formatted text preview.")
            if len(result.stdout) > 3_000_000:
                raise HTTPException(413, "Rendered PDF exceeds 3 MB")
            return result.stdout
    finally:
        compile_lock.release()
