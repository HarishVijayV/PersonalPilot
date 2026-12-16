"""Bounded llama.cpp adapter. Never log submitted text or return it on errors."""

import hashlib
import json
import secrets
import socket
import subprocess
import tempfile
import time
import urllib.error
import urllib.request
import os
from pathlib import Path


CONTEXT_TOKENS = 4096
MAX_INPUT_CHARACTERS = 6000
MAX_OUTPUT_TOKENS = 1024


def validate_request(text: str, max_tokens: int) -> None:
    if not isinstance(text, str) or not text.strip():
        raise ValueError("text must be a nonempty string")
    if len(text) > MAX_INPUT_CHARACTERS:
        raise ValueError("Text is too long; split it into smaller chunks")
    if type(max_tokens) is not int or not 1 <= max_tokens <= MAX_OUTPUT_TOKENS:
        raise ValueError("max_tokens must be an integer between 1 and 1024")


class MaskingRuntime:
    def __init__(self, cli: str, model: str, system_prompt: str, expected_sha256: str, gpu_layers: int = 0):
        self.cli = cli
        self.model = Path(model)
        self.system_prompt = Path(system_prompt)
        self.expected_sha256 = expected_sha256
        self.gpu_layers = gpu_layers
        self.process = None
        self.temporary = None

    def __enter__(self):
        if not Path(self.cli).is_file() or not self.model.is_file():
            raise RuntimeError("Model runtime or weights are unavailable")
        with self.model.open("rb") as artifact:
            actual_sha256 = hashlib.file_digest(artifact, "sha256").hexdigest()
        if actual_sha256 != self.expected_sha256:
            raise RuntimeError("Model integrity verification failed")
        self.system_text = self.system_prompt.read_text(encoding="utf-8").strip()

        with socket.socket() as reserved:
            reserved.bind(("127.0.0.1", 0))
            port = reserved.getsockname()[1]
        self.base_url = f"http://127.0.0.1:{port}"
        self.token = secrets.token_urlsafe(32)
        self.temporary = tempfile.TemporaryDirectory(prefix="private-masker-")
        token_path = Path(self.temporary.name) / "key"
        token_path.write_text(self.token, encoding="utf-8")
        token_path.chmod(0o600)
        command = [
            self.cli, "-m", str(self.model), "-ngl", str(self.gpu_layers),
            "--ctx-size", str(CONTEXT_TOKENS), "--parallel", "1",
            "--threads", "4", "--threads-batch", "4",
            "--host", "127.0.0.1", "--port", str(port),
            "--alias", "local-masker", "--api-key-file", str(token_path),
            "--jinja", "--reasoning", "off", "--no-context-shift", "--log-disable",
        ]
        try:
            self.process = subprocess.Popen(
                command, stdin=subprocess.DEVNULL,
                stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
                text=True, encoding="utf-8", errors="replace",
                creationflags=subprocess.CREATE_NO_WINDOW if os.name == "nt" else 0,
            )
            deadline = time.monotonic() + 90
            while True:
                if self.process.poll() is not None:
                    raise RuntimeError("Model runtime exited during startup")
                try:
                    self._request("/health", timeout=2)
                    break
                except RuntimeError:
                    if time.monotonic() >= deadline:
                        raise RuntimeError("Model startup exceeded its time limit") from None
                    time.sleep(0.25)
            return self
        except BaseException:
            self.close()
            raise

    def __exit__(self, exc_type, exc_value, traceback):
        self.close()

    def close(self):
        if self.process is not None and self.process.poll() is None:
            self.process.terminate()
            try:
                self.process.wait(timeout=5)
            except subprocess.TimeoutExpired:
                self.process.kill()
                self.process.wait(timeout=5)
        if self.temporary is not None:
            self.temporary.cleanup()
            self.temporary = None

    def _request(self, path: str, payload=None, timeout: int = 10):
        request = urllib.request.Request(
            self.base_url + path,
            data=None if payload is None else json.dumps(payload).encode("utf-8"),
            headers={
                "Authorization": f"Bearer {self.token}",
                "Content-Type": "application/json",
            },
        )
        try:
            with urllib.request.urlopen(request, timeout=timeout) as response:
                return json.load(response)
        except urllib.error.HTTPError as error:
            # Do not include the response body: a runtime error may echo input.
            raise RuntimeError(f"Model runtime returned HTTP {error.code}") from None
        except (OSError, ValueError):
            raise RuntimeError("Model runtime request failed") from None

    def mask(self, text: str, max_tokens: int = MAX_OUTPUT_TOKENS) -> str:
        validate_request(text, max_tokens)
        messages = [
            {"role": "system", "content": self.system_text},
            {"role": "user", "content": text},
        ]
        template = self._request(
            "/apply-template",
            {"messages": messages, "add_generation_prompt": True,
             "chat_template_kwargs": {"enable_thinking": False}},
        )
        prompt = template.get("prompt")
        if not isinstance(prompt, str) or not prompt:
            raise RuntimeError("Model chat-template validation failed")
        tokens = self._request(
            "/tokenize", {"content": prompt, "add_special": False, "parse_special": True},
        ).get("tokens")
        if not isinstance(tokens, list):
            raise RuntimeError("Model token-budget validation failed")
        if len(tokens) + max_tokens + 16 > CONTEXT_TOKENS:
            raise ValueError("Input and requested output exceed the model context; use smaller chunks")

        response = self._request(
            "/v1/chat/completions",
            {"model": "local-masker", "messages": messages,
             "temperature": 0, "top_p": 1, "seed": 42, "max_tokens": max_tokens,
             "stream": False, "chat_template_kwargs": {"enable_thinking": False}},
            timeout=180,
        )
        choices = response.get("choices")
        if not isinstance(choices, list) or len(choices) != 1:
            raise RuntimeError("Model returned an invalid response")
        choice = choices[0]
        if choice.get("finish_reason") != "stop":
            raise RuntimeError("Masking output was incomplete; use a smaller chunk or more output tokens")
        content = choice.get("message", {}).get("content")
        if not isinstance(content, str) or not content.strip():
            raise RuntimeError("Model returned an empty masking result")
        if "<think>" in content or "</think>" in content:
            raise RuntimeError("Model returned unexpected reasoning text")
        return content

    def compute_info(self):
        """Identify this live process on a GPU; installed hardware is not proof."""
        if self.gpu_layers == 0:
            return {"compute": "cpu", "gpu_verified": False}
        unknown = {"compute": "unverified", "gpu_verified": False}
        if self.process is None or self.process.poll() is not None:
            return unknown
        try:
            apps = subprocess.run(
                ["nvidia-smi", "--query-compute-apps=pid,gpu_uuid,used_gpu_memory", "--format=csv,noheader,nounits"],
                capture_output=True, text=True, timeout=3, check=True,
            ).stdout
            matched = None
            for line in apps.splitlines():
                fields = [part.strip() for part in line.split(",")]
                if len(fields) == 3 and fields[0] == str(self.process.pid):
                    try:
                        memory_mib = float(fields[2])
                    except ValueError:
                        memory_mib = self._windows_gpu_memory_mib()
                    if memory_mib > 256:
                        matched = fields[1]
                        break
            if matched:
                devices = subprocess.run(
                    ["nvidia-smi", "--query-gpu=uuid,name", "--format=csv,noheader"],
                    capture_output=True, text=True, timeout=3, check=True,
                ).stdout
                for line in devices.splitlines():
                    uuid, _, name = line.partition(",")
                    if uuid.strip() == matched and name.strip():
                        return {"compute": "gpu", "gpu_verified": True, "gpu_name": name.strip()[:100]}
        except (OSError, ValueError, subprocess.SubprocessError):
            pass
        return unknown

    def _windows_gpu_memory_mib(self):
        """WDDM reports N/A through NVML; verify this PID's dedicated GPU memory."""
        if os.name != "nt":
            return 0
        command = (
            "(Get-Counter '\\GPU Process Memory(*)\\Dedicated Usage' -ErrorAction SilentlyContinue).CounterSamples | "
            "Where-Object { $_.InstanceName -like 'pid_" + str(int(self.process.pid)) + "_*' } | "
            "Measure-Object CookedValue -Sum | Select-Object -ExpandProperty Sum"
        )
        try:
            result = subprocess.run(
                ["powershell.exe", "-NoProfile", "-Command", command],
                capture_output=True, text=True, timeout=5, check=True,
                creationflags=subprocess.CREATE_NO_WINDOW,
            )
            return float(result.stdout.strip()) / 1024**2
        except (OSError, ValueError, subprocess.SubprocessError):
            return 0
