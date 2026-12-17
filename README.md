# PersonalPilot

A privacy-aware personal AI workspace for turning your documents, preferences and career information into grounded answers and reviewed drafts.

[Live application](https://personalpilot-hv.vercel.app) · [FastAPI API docs](https://careerlens-api-hv.vercel.app/docs) · [Complete application guide](docs/BUILD_AND_INTERVIEW_GUIDE.md)


## What you can do

- **Ask your collections:** group PDF, DOCX, text or images of printed English text into named collections. Type `/collection` in Assistant, attach collection chips and get cited answers. OCR and embeddings run in Python.
- **Prepare a resume:** view/download your original PDF, or upload Word (.docx) to edit manually or with AI. Review inactive AI drafts and download edited Word files. Small edits preserve Word formatting where possible; the browser previews formatted pages with zoom and an expanded two-page view. Resume needs no local renderer or masker BAT.
- **Find and track jobs:** search public job feeds, filter by location, track application stages and explore SQL-backed analytics and CSV exports.
- **Connect your accounts:** cards for Drive/Docs/Sheets together, Gmail/Contacts, Calendar and GitHub. Read selected files, review edits, create reminders and prepare small email batches. Separate delegated grants and exact user approval protect outgoing actions; provider setup and consent are required.
- **Choose a tested AI model:** every signed-in user can browse live Fireworks/OpenAI catalogues, test chat and tool calling, and save one account-wide model choice in SQL. The workspace owner manages provider keys and shared primary/backup defaults.
- **Compare privacy modes:** Assistant and Resume use original context in Standard mode. Privacy Lab shares the task runner, adds reviewed Qwen masking, encrypted per-run alias storage, validated tool calls and a replay of the actual restored result. Fresh external reads require separate privacy review. Save full encrypted demo replays for 30 days, or watch the inline animated example / Example flow page while a live task runs; replay viewing uses no inference calls.
- **Use tools and MCP:** Technology Map offers Single flow or Agentic flow. The latter delegates to scoped GitHub, Google files, Gmail/Contacts and Calendar specialists, sharing one request budget. Assistant and Privacy Lab use the account choice; Lab keeps masking, and Resume stays single. Our MCP server exposes reviewed document/job search. GitHub’s hosted MCP supports repository reading and approved branch/draft-PR changes; rename uses a validated GitHub API action.
- **Review progress:** Dashboard expands to SQL-backed insights and CSV exports; Notifications shows reminders and pending actions. Profile holds explicit memory notes. Feedback is saved for review, not automatic retraining.
- **Explore the implementation:** Account menu → Technology map shows component cards, a workspace/tool matrix, the account flow button and nine expandable architecture flows. Answers and new Privacy replays retain actual tools and specialist handoffs. The three chat workspaces have separate histories; pending work survives in-app navigation, not a full reload.

## How it fits together

```mermaid
flowchart LR
    UI[Next.js website] --> Proxy[Same-origin API proxy]
    Proxy --> API[FastAPI / Python]
    API --> DB[(PostgreSQL)]
    API --> RAG[Chunking / BGE embeddings / retrieval]
    RAG --> DB
    API --> Agent[Bounded LLM planner]
    Agent --> Tools[Validated Python tools]
    Tools --> RAG
    Tools --> DB
    API --> Masker[Authenticated Qwen masking service]
    API --> Google[Google Drive / Gmail APIs]
    MCP[External MCP client] --> API
```

Embeddings and OCR run inside the trusted Python backend, without sending document text or pixels to a hosted embedding/vision API. Standard mode sends original context to the chosen reasoning provider. Privacy Lab sends reviewed, masked context; unreviewed external read tools are withheld from protected runs. Trusted Python checks source spans, retains encrypted alias mappings, validates tool arguments and restores permitted values. Model output still needs review; complete sensitive-data detection is not guaranteed.

## Deployment

| Component | Current host | Local alternative |
|---|---|---|
| Next.js website and API proxy | Vercel | Docker, port 3000 |
| FastAPI, embeddings, OCR, tools and MCP | Vercel | Docker, port 8000 |
| Persistent application data | Supabase PostgreSQL | SQLite in a Docker volume |
| Fine-tuned GGUF masking model | Authenticated Modal service and private volume | Authenticated CPU/GPU bridge, port 8011 |

The GitHub repository contains both web services. Vercel projects use `frontend/` and `backend/` as their respective root directories. Current production deployments use the Vercel CLI; automatic Git deployment is not linked yet. Once those Git connections are enabled with `main` as the production branch, pushing `main` starts automatic builds. The backend build downloads checksum-verified public embedding/OCR artifacts and bundles lossless archives; model weights and credentials do not belong in Git.

Free tiers have usage, storage and execution limits and can change or pause. Three years of free hosting is not guaranteed. See [deployment and recovery](docs/BUILD_AND_INTERVIEW_GUIDE.md#14-deployment-local-startup-and-recovery) for account setup, limits and migration options.

## Run locally

On Windows, install Python 3.12 and Docker Desktop. The full local launcher also requires the private masking artifacts in `personal-info-masker/`; these are intentionally excluded from this repository.

```powershell
.\start-personalpilot.bat -NoTunnel
```

Open `http://localhost:3000`. The first run prepares ignored configuration, builds containers and stores the owner setup instructions in `deployment/OWNER_SETUP.private.txt`. Use `/setup` once to create or upgrade the owner account; public signup always creates a normal user. Configure and test your reasoning provider in **Integrations**.

Use `start-personalpilot.bat` for the complete localhost application, or **`start-masker.bat`** for only the model bridge and Cloudflare tunnel while continuing to use the deployed website. Both accept `-Cpu`, `-Gpu`, `-NoTunnel` and `-Stop`. Stopping the masker-only launcher stops the shared model/tunnel, but leaves any local website/backend running; saved volumes are kept.

In **Privacy Lab → Masking model**, choose **Auto** (Modal then paired local model on failure), **Modal** (cloud only), or **Local** (no Modal request). Start the BAT manually; a browser cannot launch it. **Check connection** probes authenticated health without running inference. The source tag shows Local CPU or a verified GPU name; requesting GPU offload alone does not establish RTX use. Cloud limits remain 3/10 previews per day (normal/owner); local limits are separately 30/100.

On compatible Windows NVIDIA systems, GPU mode uses verified official CUDA 12.4 llama.cpp binaries through a loopback-only Python bridge; the web/API still run in Docker. `-Cpu` uses the Docker CPU model instead. The tested RTX 3060 request returned two aligned aliases in 9.09 seconds; timings depend on the passage and startup.

The tunnel is Cloudflare Quick Tunnel, not SSH. Its HTTPS URL changes when the tunnel is recreated; the launcher signs and registers the new origin automatically. Keep the laptop awake, online and Docker/tunnel running. No permanent hostname or uninterrupted availability is promised. See the guide for the exact commands, pairing keys and trust boundary.

## Source map

| Directory | Purpose |
|---|---|
| `backend/app/routers/` | FastAPI endpoints, authentication and request validation |
| `backend/app/services/` | RAG, embeddings, OCR, privacy, LLM calls and shared tools |
| `backend/app/mcp_server.py` | MCP transport for reviewed document and public job search |
| `frontend/src/app/` | Pages and the same-origin API proxy |
| `frontend/src/components/` | Shared navigation, chat controls and privacy animation |
| `deployment/`, `scripts/` | Docker startup, deployment preparation and synthetic checks |
| `model-deployment-check/` | Masking runtime, Modal deployment and synthetic model tests |

Kafka, Airflow, Celery/Redis and Spark/Hadoop are absent from the active source. The old desktop/data-engineering application is preserved separately in `electron-careerlens` and earlier Git history; obsolete guides and desktop assets are excluded from the maintained source. Some ignored retired local copies still await physical cleanup, as recorded in the test report.

## Checks and documentation

```powershell
python -m pip install -r backend/requirements-dev.txt
python -m pytest backend/tests model-deployment-check/test_masking_runtime.py -q
```

From `frontend/`, install dependencies with `npm ci`, then run `npm run lint`, `npm run typecheck`, `npm run test:session`, `npm run test:workspace`, `npm run test:catalogue` and `npm run build`. GitHub Actions runs these checks for pushes and pull requests targeting `main`.

The three maintained Markdown files in `docs/` are:

- [Complete application guide](docs/BUILD_AND_INTERVIEW_GUIDE.md): product, code/files, pages, button → endpoint → Python/SQL flow, tools/MCP, RAG/OCR, masking, auth/security, caches, setup, deployment, limits, testing and glossary.
- [50 interview questions and answers](docs/INTERVIEW_50.md).
- [Demo cases and tool test report](docs/TEST_CASES_AND_TOOL_REPORT.md): copy/paste cases for every tool and main page, a short interview order, then verified results and remaining limits.

Live retests passed Drive listing/upload/import, Docs and Sheets approved edits/readback, Contacts lookup and Calendar create/update/readback after owner API activation. Gmail read/send and selected GitHub read/write paths also passed. Picker uses a separately restricted browser key; its interactive check is recorded in the test report. The supplied masker has missed entities; OCR covers printed English text rather than general image understanding; Word previews may differ from Microsoft Word pagination; PDF resumes remain view-only. Use synthetic data for a public demo and review sensitive fields before AI use.

## Repository separation

- This application: [PersonalPilot](https://github.com/HarishVijayV/PersonalPilot), local folder `3)PersonalPilot`.
- Preserved desktop application: [electron-careerlens](https://github.com/HarishVijayV/electron-careerlens), local folder `electron-careerlens`.
- The original data-engineering version is retained on `codex/original-careerlens`; the original desktop snapshot is retained on `codex/original-electron`. Migration preserves existing Git histories.

The established Vercel URLs, Google callback, database, encryption keys, session cookies and local Docker volume identifiers remain compatible. The displayed application name is PersonalPilot. Use `start-personalpilot.bat`; the duplicate CareerLens-named shortcut was retired.
