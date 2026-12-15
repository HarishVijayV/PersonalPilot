# PersonalPilot

A privacy-aware personal AI workspace for turning your documents, preferences and career information into grounded answers and reviewed drafts.

[Live application](https://personalpilot-hv.vercel.app) · [FastAPI API docs](https://careerlens-api-hv.vercel.app/docs) · [Demo and code map](docs/DEMO_AND_WIRING.md)

[Windows desktop preview](https://github.com/HarishVijayV/PersonalPilot/releases/tag/desktop-v1.0.0) uses the same hosted account and backend. The installer is unsigned; packaging and protocol tests passed, but native launch could not be verified because automatic approval review blocked it. See [desktop setup](desktop/README.md).

## What you can do

- **Ask your collections:** group PDF, DOCX, text or images of printed English text into named collections. Type `/collection` in Assistant, attach collection chips and get cited answers. OCR and embeddings run in Python.
- **Prepare a resume:** keep versions, compare your experience with a job, review AI proposals and export a PDF.
- **Find and track jobs:** search public job feeds, filter by location, track application stages and explore SQL-backed analytics and CSV exports.
- **Connect your accounts:** cards for Drive/Docs, Sheets, Gmail/Contacts, Calendar and GitHub. Read selected files, review edits, create reminders and prepare small email batches. Separate delegated grants and exact user approval protect outgoing actions; provider setup and consent are required.
- **Choose a tested AI model:** every signed-in user can browse live Fireworks/OpenAI catalogues, test chat and tool calling, and save one account-wide model choice in SQL. The workspace owner manages provider keys and shared primary/backup defaults.
- **Compare privacy modes:** Assistant and Resume use original context in Standard mode. Privacy Lab shares the task runner, adds reviewed Qwen masking, encrypted per-run alias storage, validated tool calls and a replay of the actual restored result. Fresh external reads require separate privacy review.
- **Use tools and MCP:** one bounded planner calls schema-checked tools. Our MCP server exposes reviewed document/job search. An outbound client uses GitHub’s hosted MCP for repository reading and approved branch/draft-PR changes. Repository rename uses a validated GitHub API action.
- **Review progress:** Dashboard expands to SQL-backed insights and CSV exports; Notifications shows reminders and pending actions. Profile holds explicit memory notes. Feedback is saved for review, not automatic retraining.
- **Explore the implementation:** Account menu → Technology map shows 40 components with logos, their purpose, hosting and code location. Assistant and Privacy Lab have separate collapsible histories; pending work survives in-app navigation, not a full reload.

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
| Windows Electron client | GitHub Releases installer | Uses the hosted website/backend; no extra cloud service |

The GitHub repository contains both web services. Vercel projects use `frontend/` and `backend/` as their respective root directories, with `main` as the production branch. Once their Git connections are enabled, pushing `main` starts automatic builds. The backend build downloads checksum-verified public embedding/OCR artifacts and bundles lossless archives; model weights and credentials do not belong in Git.

Free tiers have usage, storage and execution limits and can change or pause. Three years of free hosting is not guaranteed. See [deployment and recovery](DEPLOYMENT.md) for account setup, limits and migration options.

## Run locally

On Windows, install Python 3.12 and Docker Desktop. The full local launcher also requires the private masking artifacts in `personal-info-masker/`; these are intentionally excluded from this repository.

```powershell
.\start-personalpilot.bat -NoTunnel
```

Open `http://localhost:3000`. The first run prepares ignored configuration, builds containers and stores the owner setup instructions in `deployment/OWNER_SETUP.private.txt`. Use `/setup` once to create or upgrade the owner account; public signup always creates a normal user. Configure and test your reasoning provider in **Integrations**.

Run the launcher without `-NoTunnel` to register the authenticated laptop masking fallback for the hosted app. The laptop must stay online and awake. Use `-Cpu` to force CPU or `-Stop` to stop containers while keeping saved data.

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
| `desktop/` | New PersonalPilot Electron shell, proof-bound browser sign-in and installer configuration |

Kafka, Airflow, Celery/Redis and Spark/Hadoop are absent from the active source. The old desktop/data-engineering application is preserved separately in `electron-careerlens` and earlier Git history; obsolete guides and unused starter assets were removed from this working copy. The new `desktop/` is a small PersonalPilot client, not the old Electron application.

## Checks and documentation

```powershell
python -m pip install -r backend/requirements-dev.txt
python -m pytest backend/tests model-deployment-check/test_masking_runtime.py -q
```

From `frontend/`, install dependencies with `npm ci`, then run `npm run lint`, `npm run typecheck`, `npm run test:session`, `npm run test:workspace` and `npm run build`. From `desktop/`, `npm test` checks its URL, callback and cookie boundaries. GitHub Actions runs these checks for pushes and pull requests targeting `main`.

- [Demo flow, endpoints and privacy mapping](docs/DEMO_AND_WIRING.md)
- [Remaining provider authorizations](docs/CONNECTOR_SETUP.md)
- [Release verification and current limits](docs/RELEASE_STATUS.md)
- [Architecture and interview guide](docs/BUILD_AND_INTERVIEW_GUIDE.md)
- [50 interview questions with answers](docs/INTERVIEW_50.md)
- [Security controls and remaining limits](docs/SECURITY.md)
- [Deployment, local startup and recovery](DEPLOYMENT.md)

Known limits: new Google write/Contacts/Calendar grants and per-user GitHub OAuth need provider setup and real consent verification; the supplied masker has missed entities; OCR covers printed English text rather than general image understanding; PDF export uses a simple template. Use synthetic data for a public demo and review sensitive fields before AI use.

## Repository separation

- This application: [PersonalPilot](https://github.com/HarishVijayV/PersonalPilot), local folder `3)PersonalPilot`.
- Preserved desktop application: [electron-careerlens](https://github.com/HarishVijayV/electron-careerlens), local folder `electron-careerlens`.
- The original data-engineering version is retained on `codex/original-careerlens`; the original desktop snapshot is retained on `codex/original-electron`. Migration preserves existing Git histories.

The established Vercel URLs, Google callback, database, encryption keys, session cookies and local Docker volume identifiers remain compatible. The displayed application name is PersonalPilot. `start-careerlens.bat` remains a compatibility launcher; use `start-personalpilot.bat` for new instructions.
