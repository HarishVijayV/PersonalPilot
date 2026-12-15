# Deployment and recovery

## Current layout

- Website: `https://personalpilot-hv.vercel.app`
- FastAPI: `https://careerlens-api-hv.vercel.app` (Vercel Python, PostgreSQL persistence)
- Masker: Modal app `private-masker`, private GGUF Volume; HTTP bridge requires a server-only bearer token.
- Embeddings: public BGE-small weights bundled into FastAPI; no HF inference API receives documents/questions.

Source repository: [HarishVijayV/PersonalPilot](https://github.com/HarishVijayV/PersonalPilot). Both services were initially deployed through the CLI. The PersonalPilot migration keeps the established production URLs and Google callback so existing login and connected-account configuration remains valid. For Git-based automatic deployment, connect that same repository to both existing projects:

| Vercel project | Root directory | Framework | Production branch |
|---|---|---|---|
| `personalpilot-hv` | `frontend` | Next.js | `main` |
| `careerlens-api-hv` | `backend` | FastAPI | `main` |

After Git connections are enabled, a push to `main` triggers production builds. GitHub Actions independently runs the source checks; Vercel does not wait for those checks unless a deployment gate is explicitly configured. Existing production credentials stay in Vercel environment settings, not GitHub or the README. Preview deployments need separately configured preview credentials and a separate test database before authenticated testing; do not reuse production secrets for untrusted branches.

The backend's `vercel.json` runs `python build_assets.py --bundle` after Python dependency installation. It downloads only public, checksum-verified BGE and PP-OCRv4 artifacts, creates lossless archives and removes duplicate generated originals before bundling. This lets a clean Git checkout deploy without uploading model assets from this laptop. Private Qwen weights remain on Modal and are never downloaded by the web build.

The PersonalPilot site is now branded `personalpilot-hv`. The old CareerLens website URL remains a legacy alias. Backend `FRONTEND_URL` is the branded website and `FRONTEND_ALIASES` keeps the explicitly allowed old website; no wildcard origin is used. Google OAuth state binds each flow to the website that started it. New Google Cloud redirect/origin entries are still required for the new domain.

## New service permissions

See [connector setup](docs/CONNECTOR_SETUP.md) for Google API/scopes, GitHub OAuth setup and the separate Vercel Git installation permission. Shared model keys remain owner-managed; personal model choice is now SQL-persisted. Vercel project settings disable commit and pull-request comments for both services. New tables are additive and created with existing schema-lock/RLS handling; no legacy data reset is required.

## Private configuration

`deployment/.env` holds database credentials, stable JWT/encryption/setup secrets, model credentials and scoped laptop pairing keys. `backend/.env` is the ignored local configuration. Examples contain no credentials. Keep the encryption key stable or existing encrypted connections/mappings will become unreadable.

The root website opens sign-in; public signup creates normal users. For the first owner, open `/setup` with `ADMIN_SETUP_TOKEN` from the private file. A new owner password needs 12+ characters. If you already signed up, supply that account’s current password to upgrade it. Existing workspace owners cannot be replaced through setup. Registration is enabled by default and the owner can close it in Settings.

## Repeat a web deployment

Use Node 22+ and Python 3.12. Normal deployment is a tested commit pushed to `main`, once the Git connections above are enabled. Changes to the private Modal masking deployment are separate; a web push does not redeploy Qwen.

For CLI recovery after project root directories are set, run commands from the repository root with the intended linked project. `VERCEL_ORG_ID` and `VERCEL_PROJECT_ID` must identify that Vercel project; `vercel link --project <name>` is another way to select it. Then run `npx vercel deploy --prod --yes`. Do not deploy from `frontend/` or `backend/` while Vercel also appends that configured root directory.

For a new account, connect the repository, set each root directory and branch, configure server-only production environment values from `deployment/.env.example`, and update the API/frontend URLs and Google callback. `deployment/set_vercel_env.py` is a helper for the original CLI-linked working copy; review its project paths and URLs before using it after a migration. Keep the existing database and encryption keys when retaining user data.

Local preparation remains available with `python scripts/prepare_embeddings.py` and `python scripts/prepare_ocr_assets.py` after installing `backend/requirements-dev.txt`.

`backend/embedding_assets` is generated, not committed. It contains only allowlisted public model artifacts. The cloud bundle includes it so requests do not depend on runtime model downloads. The Python backend rejects ephemeral SQLite in production.
`backend/ocr_assets` similarly contains three public PP-OCRv4 ONNX files (about 12.4 MiB), verified against RapidOCR's pinned checksum catalogue. They provide CPU image-to-text extraction without sending user images to an inference provider. Prepare them before a cloud deployment; a local Docker backend can download/cache the same public weights under its writable data directory on first use.
The Vercel upload uses lossless `.xz` archives and excludes duplicate uncompressed weights. BGE's 384-dimensional ONNX runtime loads its verified archive into memory to avoid Vercel's temporary-disk limit. OCR expands only its small weights into the instance cache. This packaging stays within the current function-size limit; it does not change model weights. The migration check compared 16 passage/query outputs with the previous FastEmbed adapter and found zero numerical difference.

## Local start and hosted model fallback

```powershell
.\start-personalpilot.bat
.\start-personalpilot.bat -Cpu
.\start-personalpilot.bat -NoTunnel
.\start-personalpilot.bat -Stop
```

The launcher starts Docker Desktop if needed, prepares private local configuration and builds the website, API and model bridge. A one-time container copies and verifies the existing GGUF into a Linux Docker volume; this avoids repeatedly reading a multi-GB Windows bind mount. It downloads the official Cloudflare client with its published SHA256 check, then signs registration of the current tunnel URL with a scoped HMAC key.

Only the token-protected model bridge is tunneled. Local ports bind to loopback. Registration can update only the approved HTTPS model-tunnel origin. Hosted requests use Modal first and the registered laptop only after failure. The owner can test the laptop connection from Privacy lab without changing the primary provider.

Keep the laptop awake, online and running Docker/tunnel for fallback. If the whole hosted API is unavailable, use the complete localhost website. Local SQLite and cloud PostgreSQL contain separate data; local changes are not automatically synchronized. Reasoning-provider and Google operations still require internet.

The current RTX 3060 laptop has driver 566.07; the tested CUDA image requires a newer driver. CPU mode was verified and is chosen automatically for that driver. Do not describe GPU mode as tested. Re-test after any driver/runtime change.

Stopping does not delete volumes. Old legacy application containers were stopped without deleting their saved data. Nothing invokes a Docker-wide prune.

## Google connections

In your own Google Cloud project enable Drive API, Gmail API and (for arbitrary file selection) Google Picker API. Use a Web OAuth client and add the exact callback shown in Settings: `https://personalpilot-hv.vercel.app/api/drive/callback`. Add the website as an allowed origin and restrict the Picker browser key to that origin/API.

Both Gmail and Drive reuse the existing OAuth client ID. Localhost callbacks do not automatically authorize the hosted callback. For `redirect_uri_mismatch`, open Google Cloud → APIs & Services → Credentials → that Web client → Authorized redirect URIs. Add the exact hosted URI above, retain the local URI, then retry Connect from the app because old OAuth state expires. Linking the second service suggests the already connected Google account while requesting a separate scoped consent.

Drive uses delegated `drive.file` access, not unrestricted access to every file. Users select existing files in Picker or access files created through the app. Gmail uses a separate read-only grant. Each user connects their own account. Testing-mode OAuth can require reconnection after seven days; public Gmail distribution can require additional Google verification. No paid Google plan was configured, and real user consent must still be tested.

## Free-tier expectations

As checked during this build, this no-card Modal account had $1 of monthly included compute credit; the T4 request was rejected without a payment method. CPU masking is metered while active, including cold start and the short idle window. A deployed, sleeping function is different from a continuously running container. Reaching the allowance can make it unavailable.

Vercel Hobby currently supports Python functions with size, memory, duration and usage limits, and is for permitted personal/non-commercial use. Supabase Free has small database/storage quotas and may pause inactive projects. Google/provider policies can change too. No service guarantees three years free.

Keep an encrypted/private PostgreSQL export, the GGUF, source, tested dependency versions and encryption keys. On a provider change: restore PostgreSQL elsewhere, redeploy the portable FastAPI/Docker app, update the frontend backend URL and re-test OAuth. Moving Modal accounts also requires transferring the weight volume/credentials and updating the masker URL/token; credits do not transfer.

## Checks

- Backend: `pytest backend/tests model-deployment-check/test_masking_runtime.py -q`.
- Frontend: `npm run lint`, `npm run typecheck`, `npm run build` from `frontend`.
- Live smoke: `python scripts/smoke_web.py` creates or resumes only its own disposable synthetic owner. Do not run it against an established owner workspace; it refuses that case. Remove synthetic test records with the guarded cleanup procedure after testing.
- Evidence: `deployment/web-smoke.json`, `deployment/hosted-laptop-result.json` and local model results record synthetic tests without credentials.
