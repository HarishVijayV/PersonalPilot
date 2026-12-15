# Model deployment check

This folder tests the existing GGUF model without changing the application.
The input is synthetic. No customer documents, LLM API keys, or alias vaults
are uploaded. This test does not implement reversible alias mapping.

## Callable CPU service

`modal_service.py` defines the authenticated Modal function
`private-masker / mask_text(text, max_tokens=1024) -> str`.
It uses the verified local model already in the private volume. Deploy it with:

```powershell
model-deployment-check/.venv/Scripts/python.exe -X utf8 -m modal deploy model-deployment-check/modal_service.py
```

Deployment version 1 is live at
<https://modal.com/apps/harishvijay20042004/main/deployed/private-masker>.
An authenticated async SDK call succeeded in 42.795 seconds including its
cold start. Control-plane statistics then confirmed zero containers, zero
running inputs, and zero backlog while the app remained deployed. The
workspace billing snapshot showed $0.01 metered usage covered by $0.01 credit,
with $0 billed. That is month-to-date usage including earlier tests, not the
price of a single call. See `deployment_status.json` and
`deployed_worker_state.json` for the verified state.

The service has zero minimum containers, no spare containers, at most one
container, and a 2-second idle scale-down window. CPU allocation is 2 physical
cores with 8 GiB RAM. It creates no public HTTP endpoint. Modal authenticates
SDK requests using the caller's backend credentials.

FastAPI can use the async SDK directly:

```python
import modal

masker = modal.Function.from_name("private-masker", "mask_text")
# Inside an async FastAPI handler:
masked_text = await masker.remote.aio(text, max_tokens=1024)
```

Set `MODAL_TOKEN_ID` and `MODAL_TOKEN_SECRET` only in the backend environment,
or use the authenticated local Modal profile during development. The current
test token has a 12-hour lifetime; deployed-app lifetime is separate from the
caller's token lifetime. Do not place credentials in frontend code or Git.

The adapter limits input to 6,000 characters and checks the rendered chat
template against the 4,096-token context budget. It rejects empty, truncated,
or failed output without falling back to the original input. The runtime's
prompt logs are disabled. These checks do not prove all sensitive values were
masked: the known missed-name example remains a model-quality limitation.
Reversible alias mapping is not part of this function yet.

Local error-contract tests:

```powershell
model-deployment-check/.venv/Scripts/python.exe -X utf8 -m unittest discover -s model-deployment-check -p test_masking_runtime.py -v
```

The actual deployed SDK call is checked using `test_deployed_service.py`,
which uses synthetic input and saves `deployed_service_result.json`.
`verify_service_state.py` checks idle worker counts without invoking inference.

## Current cloud-test artifact

The first hosting test uses the file already in this workspace:
`personal-info-masker/pii-masking-Q4_K_M.gguf`, exactly 2,783,446,240 bytes.
Its locally verified SHA256 is
`13f99dceb9939ca384c93b997fca9462baf2e4702dafae32fb424ea95edb626e`.
No model download or extra copy is required. The cloud test uses the official
prebuilt `ghcr.io/ggml-org/llama.cpp:server` CPU image by default. Setting
`MASKER_DEVICE=gpu` selects `server-cuda` and a T4, but requires a payment
method in the Modal account. Its actual runtime version is saved in the result. This mutable
upstream image tag must be pinned to a verified digest for a repeatable release.
The local executable previously reported commit `a130532ae`.

This is a different artifact from `paramountassure/pii-mate-gguf` on Hugging
Face: that card reports 2,708,804,640 bytes and SHA256
`9b3f380a4e2d724b45f0eab399596402d262381e9f9733c8d68bca10cad2556d`.
Results from this first hosting test do not evaluate that Hugging Face build.
The remote check refuses weights that differ from the selected local file.

## Current verified result

Local inference completed and the temporary model process stopped. The
synthetic example masked its email, hostname, IP address, and second person
mention, but left the first person mention visible. The public sentence was
preserved. See `local_result.json`. This sample fails the privacy and alias
consistency checks. This result concerns only the older local 2.78 GB file.
It is not an evaluation of the 2.71 GB Hugging Face artifact.
The model file is uploaded in private Modal storage. The first T4 attempt was
blocked because Modal requires a payment method for GPU functions. Its app
was verified stopped with zero tasks; see `modal_gpu_attempt.json`.

CPU inference succeeded using 2 physical CPU cores and 8 GiB RAM. The remote
SHA256 matched the local file. Model startup took 2.555 seconds, generation
took 29.170 seconds, and the complete function including integrity checking
took 36.049 seconds. Peak child-process resident memory was approximately
4,711.6 MiB (4.60 GiB). Runtime: llama.cpp build 13258, commit `0f8f3d7b9`.
See `modal_result.json` for the output and checks.

The CPU output reproduced the first-name leak, so hosting execution passes
while this synthetic privacy/alias-consistency check fails. This remains one
sample, not an overall accuracy benchmark.

The model subprocess stopped. A later app-list check confirmed the temporary
CPU app was `stopped` with zero tasks. The reusable service was then deployed
and independently verified at zero workers, as described above. Billing can
update after a delay; the latest snapshot is in `deployment_status.json`.

## Local execution

From the repository root in PowerShell:

```powershell
python model-deployment-check/smoke_check.py --cli "$env:USERPROFILE/llama_bin/llama-server.exe" --model personal-info-masker/pii-masking-Q4_K_M.gguf --system-prompt personal-info-masker/system_prompt.txt --report model-deployment-check/local_result.json
```

The report checks four known sensitive strings, preservation of a public
sentence, and reuse of one person alias. A failed check exits with code 1.
Passing one sample is not a privacy guarantee or an accuracy benchmark.
The requested GPU-layer count does not itself prove actual GPU offload.
The report also includes GPU offload messages from the runtime. A temporary
server binds to loopback only, uses a temporary random API key, and is stopped
in a finally block after the request. It does not expose a public model API.

## Modal prerequisites

1. Sign in to an existing Modal account, or create one yourself.
2. Verify Starter credits in Usage & Billing. Set the workspace usage budget
   below available credits and the net out-of-pocket spend limit to $0.
   The tested account had no payment method and a provider-set $1 usage cap
   matching its $1 monthly allowance. Keep that cap; if a payment method is
   added later, verify a $0 net spend limit before further tests.
   The account screenshot shows only $1 unlocked without a payment method;
   do not assume the full advertised $30 allowance is available.
3. Install the SDK in this folder's isolated virtual environment and complete
   the browser authentication flow. Keep tokens out of this repository/chat.

```powershell
python -m venv model-deployment-check/.venv
model-deployment-check/.venv/Scripts/python.exe -m pip install modal==1.7.0
model-deployment-check/.venv/Scripts/python.exe -X utf8 -m modal token new --expires-in 12h
```

## Upload and run once

After checking account credits and spending controls:

```powershell
model-deployment-check/.venv/Scripts/python.exe -X utf8 -m modal volume create private-masker-smoke-weights
model-deployment-check/.venv/Scripts/python.exe -X utf8 -m modal volume put private-masker-smoke-weights personal-info-masker/pii-masking-Q4_K_M.gguf /pii-masking-Q4_K_M.gguf
```

The upload above is already complete in this workspace. For subsequent CPU
smoke tests, only the following command is needed while the client token is
valid and sufficient account credit remains:

```powershell
model-deployment-check/.venv/Scripts/python.exe -X utf8 -m modal run model-deployment-check/modal_smoke.py
```

The initial upload is approximately 2.78 GB. Pulling the prebuilt runtime image
and adding Python also take time. The CPU test uses 2 physical CPU cores and
8 GiB RAM, with four inference threads. The optional GPU configuration uses
a T4, 1 physical CPU core, and 8 GiB RAM. Runtime
memory and latency must be measured; file size alone cannot predict them.
The cloud report records the actual runtime version and GPU memory snapshot.
The `-X utf8` flag prevents Windows console encoding errors in Modal's output.

This is an attached, ephemeral run, without an HTTP endpoint, schedule, or
minimum warm workers. When it exits, verify the app has stopped and no
containers remain in the Modal dashboard. The private model volume persists;
storage is governed by Modal's current allowances, separately from execution.

`modal_smoke.py` is the temporary CPU inference check. `modal_service.py` is
the deployed, reusable SDK function. Check current worker counts and Usage &
Billing before relying on old snapshots for ongoing availability or cost.

Reference: <https://modal.com/pricing> and <https://modal.com/docs/guide/budgets>.
