"""One synthetic masking smoke test, usable locally and in a short Modal run."""

import argparse
import json
import re
import secrets
import socket
import subprocess
import tempfile
import time
import urllib.error
import urllib.request
from pathlib import Path


SAMPLE = (
    "Maya Patel (maya.patel@example.com) uses internal host "
    "ops-db-01.internal at 10.20.30.40. Contact Maya Patel about the handover. "
    "Use HTTPS and follow the public OWASP guidance."
)
SENSITIVE_VALUES = {
    "person": "Maya Patel",
    "email": "maya.patel@example.com",
    "hostname": "ops-db-01.internal",
    "internal_ip": "10.20.30.40",
}
PUBLIC_SENTENCE = "Use HTTPS and follow the public OWASP guidance."


def run_check(
    cli: str, model: str, system_prompt: str, gpu_layers: int = 99,
    cpu_threads: int = 2, generation_timeout: int = 90,
) -> dict:
    for name, value in {"runtime": cli, "model": model, "system prompt": system_prompt}.items():
        if not Path(value).is_file():
            raise FileNotFoundError(f"Missing {name}: {value}")

    system_text = Path(system_prompt).read_text(encoding="utf-8").strip()
    version = subprocess.run(
        [cli, "--version"], capture_output=True, text=True,
        encoding="utf-8", errors="replace", timeout=15,
    )
    runtime_version = (version.stdout + version.stderr).strip()
    # Ask the runtime to use the model's own chat template. Read JSON, not CLI
    # banners, which can echo raw input even with --no-display-prompt.
    with socket.socket() as reserved:
        reserved.bind(("127.0.0.1", 0))
        port = reserved.getsockname()[1]
    token = secrets.token_urlsafe(32)
    base_url = f"http://127.0.0.1:{port}"

    def request_json(path, payload=None, timeout=3):
        body = None if payload is None else json.dumps(payload).encode("utf-8")
        request = urllib.request.Request(
            base_url + path, data=body,
            headers={"Authorization": f"Bearer {token}", "Content-Type": "application/json"},
        )
        with urllib.request.urlopen(request, timeout=timeout) as response:
            return json.load(response)

    with tempfile.TemporaryDirectory(prefix="masker-smoke-") as temporary:
        token_file = Path(temporary) / "local_key.txt"
        token_file.write_text(token, encoding="utf-8")
        log_path = Path(temporary) / "runtime.log"
        command = [
            cli, "-m", model, "-ngl", str(gpu_layers), "-c", "4096",
            "--host", "127.0.0.1", "--port", str(port), "--parallel", "1",
            "--alias", "local-masker",
            "--threads", str(cpu_threads), "--threads-batch", str(cpu_threads),
            "--api-key-file", str(token_file), "--reasoning", "off",
            "--jinja", "--log-colors", "off",
        ]
        started = time.perf_counter()
        failure = None
        with log_path.open("w", encoding="utf-8") as log:
            process = subprocess.Popen(
                command, stdin=subprocess.DEVNULL, stdout=log, stderr=log,
            )
            try:
                deadline = time.perf_counter() + 90
                while True:
                    if process.poll() is not None:
                        raise RuntimeError(f"Runtime exited during startup: {process.returncode}")
                    try:
                        request_json("/health")
                        break
                    except (urllib.error.URLError, TimeoutError, OSError):
                        if time.perf_counter() >= deadline:
                            raise TimeoutError("Model startup exceeded 90 seconds")
                        time.sleep(0.25)
                ready_seconds = time.perf_counter() - started
                generation_started = time.perf_counter()
                result = request_json(
                    "/v1/chat/completions",
                    {
                        "model": "local-masker",
                        "messages": [
                            {"role": "system", "content": system_text},
                            {"role": "user", "content": SAMPLE},
                        ],
                        "max_tokens": 256, "temperature": 0, "seed": 42,
                        "stream": False,
                        "chat_template_kwargs": {"enable_thinking": False},
                    },
                    timeout=generation_timeout,
                )
                generation_seconds = time.perf_counter() - generation_started
                try:
                    gpu_status = subprocess.run(
                        ["nvidia-smi", "--query-gpu=name,memory.total,memory.used",
                         "--format=csv,noheader"],
                        capture_output=True, text=True, timeout=5,
                    ).stdout.strip()
                except (OSError, subprocess.SubprocessError):
                    gpu_status = "unavailable"
            except Exception as error:
                failure = error
            finally:
                if process.poll() is None:
                    process.terminate()
                    try:
                        process.wait(timeout=5)
                    except subprocess.TimeoutExpired:
                        process.kill()
                        process.wait(timeout=5)
        seconds = time.perf_counter() - started
        runtime_log = log_path.read_text(encoding="utf-8", errors="replace")

    if failure is not None:
        safe_log = runtime_log[-6000:].replace(token, "[TEMP_KEY_REDACTED]")
        raise RuntimeError(f"{failure}\nRuntime output:\n{safe_log}") from failure

    try:
        import resource
        peak_child_memory_mib = round(resource.getrusage(resource.RUSAGE_CHILDREN).ru_maxrss / 1024, 1)
    except ImportError:
        peak_child_memory_mib = None

    choice = result["choices"][0]
    output = choice["message"].get("content") or ""
    leaks = [
        category for category, value in SENSITIVE_VALUES.items()
        if value.casefold() in output.casefold()
    ]
    name_aliases = re.findall(r"\[PERSON_NAME_\d+\]", output)
    checks = {
        "nonempty_output": bool(output),
        "generation_completed": choice.get("finish_reason") == "stop",
        "no_known_sensitive_values": not leaks,
        "public_sentence_preserved": PUBLIC_SENTENCE in output,
        "repeated_person_uses_one_alias": (
            len(name_aliases) == 2 and len(set(name_aliases)) == 1
        ),
    }
    return {
        "scope": "one synthetic execution check; not an accuracy benchmark",
        "model_bytes": Path(model).stat().st_size,
        "gpu_layers_requested": gpu_layers,
        "cpu_threads": cpu_threads,
        "peak_child_memory_mib_linux": peak_child_memory_mib,
        "runtime_version": runtime_version,
        "gpu_status_while_model_loaded": gpu_status,
        "gpu_runtime_messages": [
            line for line in runtime_log.splitlines()
            if "offloaded" in line.lower() or "cuda0" in line.lower()
        ][:12],
        "model_ready_seconds": round(ready_seconds, 3),
        "generation_seconds": round(generation_seconds, 3),
        "wall_seconds_including_model_load": round(seconds, 3),
        "runtime_stopped": process.poll() is not None,
        "input": SAMPLE,
        "output": output,
        "known_sensitive_categories_left_visible": leaks,
        "checks": checks,
        "all_checks_passed": all(checks.values()),
    }


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--cli", required=True, help="Path to llama-server")
    parser.add_argument("--model", required=True)
    parser.add_argument("--system-prompt", required=True)
    parser.add_argument("--gpu-layers", type=int, default=99)
    parser.add_argument("--report", type=Path)
    arguments = parser.parse_args()
    report = run_check(
        arguments.cli, arguments.model, arguments.system_prompt,
        arguments.gpu_layers,
    )
    formatted = json.dumps(report, indent=2, ensure_ascii=True)
    if arguments.report:
        arguments.report.write_text(formatted + "\n", encoding="utf-8")
    print(formatted)
    raise SystemExit(0 if report["all_checks_passed"] else 1)
