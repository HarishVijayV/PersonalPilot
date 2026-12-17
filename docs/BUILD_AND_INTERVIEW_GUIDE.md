# PersonalPilot — complete application guide

Updated: 17 December 2026. This is the main guide for understanding, running, explaining and maintaining the current **web application**. Its companions are [50 interview questions and answers](INTERVIEW_50.md) and the [demo cases and tool test report](TEST_CASES_AND_TOOL_REPORT.md). The root README is a short entry point, not another handbook.

[Live website](https://personalpilot-hv.vercel.app) · [Interactive FastAPI endpoints](https://careerlens-api-hv.vercel.app/docs) · [Source](https://github.com/HarishVijayV/PersonalPilot)

## Start here if you are new

A user clicks a button in the browser. React calls a URL such as `/api/agents/ask`. Next.js forwards that request to FastAPI. Python validates the account and input, reads SQL or calls an allowed provider, then returns JSON for React to display. A model's requested function is only a proposal: Python decides whether and how it runs.

Read sections 1–4 for the product and files, 5–9 for tools/RAG/privacy, 10–13 for SQL/security/request flow, then 14–18 for operation and terminology. Section 19 is a short demo. Use the interview file for practice after understanding the flow.

For each feature, open its UI and follow **button → `api.ts` → router → service → SQL/provider → response**. Start with Resume upload, then a document collection, Assistant retrieval, Privacy Lab, and finally Integrations. Section 12 is the lookup table; you do not need to memorize every filename before trying the page. Assistant/Lab can use a single planner or a coordinator with scoped service specialists; Resume keeps its focused single planner. These are roles in one backend, not separately hosted autonomous services.

| Find an answer | Section |
|---|---|
| Problem, use cases and hosting | [1](#1-the-problem-and-the-honest-pitch), [2](#2-what-runs-where) |
| Files, pages and buttons | [3](#3-read-the-project-in-this-order), [4](#4-pages-and-what-happens-when-clicked), [12](#12-button-to-endpoint-and-function-map) |
| Which tools each chat receives | [5](#5-the-planner-and-all-tools) |
| Internal tools versus hosted MCP | [6](#6-mcp-three-clearly-different-cases) |
| Why Google needs several grants | [7](#7-google-sign-in-service-consent-and-the-gmail-connection), [15](#15-connect-your-own-google-and-github-accounts) |
| Chunking, embeddings, retrieval and OCR | [8](#8-rag-ingestion-to-cited-answer) |
| Masking, maps, remapping and limits | [9](#9-privacy-lab-exact-order-and-map-location) |
| SQL, cache, history, jobs and analytics | [10](#10-sql-memory-caching-and-analytics), [13](#13-login-refresh-tokens-and-browser-state) |
| Signing, encryption and security | [11](#11-security-controls-and-trust-boundaries) |
| Deploy, local BAT, fallback and free quotas | [14](#14-deployment-local-startup-and-recovery) |
| Verification, failures and technical words | [16](#16-tested-behaviour-and-known-limits), [17](#17-troubleshooting), [18](#18-technical-terms-in-plain-english) |
| Interview demonstration and attribution | [19](#19-a-five-minute-demonstration), [20](#20-technology-and-asset-references) |



## 1. The problem and the honest pitch

**Problem:** personal documents and connected accounts contain useful information, but a hosted reasoning model should not automatically receive every private field or be allowed to act without review.

**Pitch:** “PersonalPilot retrieves evidence from document collections and uses tools from accounts I connect. It separates normal work from a protected demonstration. In Privacy Lab, my fine-tuned Qwen model proposes aliases, Python validates and stores their mapping, and the reasoning model works with those aliases. Python restores permitted tool arguments and the final answer. Changes to external services need explicit approval.”

A useful example is answering a policy question and preparing a contact/email draft without giving the reasoning provider the person's original name/email. This is a real privacy boundary, but detection is not perfect: human coverage review is required. It is a personal deployment, not a certified enterprise privacy product.

## 2. What runs where

| Part | Host | What it does |
|---|---|---|
| Next.js / React / TypeScript | Frontend Vercel project | Pages, chat, collection selection, review controls; same-origin API proxy |
| FastAPI / Python | Separate backend Vercel project | Authentication, SQL, parsing/OCR, embeddings, retrieval, planner and tools |
| PostgreSQL | Supabase | Persistent users, documents/chunks/vectors, versions, settings, traces, grants and encrypted maps/proposals |
| Fine-tuned Qwen3.5-4B GGUF | Authenticated Modal service | Masking inference; approximately 2.71 GB Q4_K_M weights |
| Private model repository | Hugging Face | Stores weights; storing a model is not running an inference endpoint |
| Reasoning model | Fireworks or configured OpenAI | Chooses tools and produces responses; one tested model choice per user |
| Google / GitHub | Their services | APIs/MCP operate with that user's delegated permissions |

This is **one modular FastAPI application**, plus a separate masking inference service. Routers are Python modules, not separate microservices. There is no LangChain, LangGraph, Kafka, Airflow, Redis, Celery or always-running worker in the active web application. CPU-heavy synchronous helpers use Starlette's thread pool; this is not a durable background job queue.

```mermaid
flowchart LR
  U[Browser / React page] -->|/api request + HttpOnly cookies| N[Next.js API proxy]
  N -->|API_BACKEND_URL| F[FastAPI]
  F --> P[(Supabase PostgreSQL)]
  F --> C[Local CPU OCR / BGE / retrieval]
  C --> P
  F --> M[Modal Qwen masker]
  F --> T[Authenticated fixed ngrok tunnel]
  T --> R[Local RTX 3060 masking bridge]
  F --> L[Fireworks / OpenAI reasoning]
  F --> G[Google REST APIs]
  F --> H[GitHub hosted MCP + selected REST adapters]
  E[External MCP client] --> S[Our authenticated read-only MCP endpoint]
  S --> F
```

The frontend URL is `https://personalpilot-hv.vercel.app`; the backend URL is `https://careerlens-api-hv.vercel.app`. The browser normally sees only `/api/...`. Next forwards it to FastAPI. Backend `FRONTEND_URL`/approved aliases govern CORS and OAuth callbacks. GitHub-to-Vercel only deploys source; Python code opens the database connection and calls Modal/providers.

## 3. Read the project in this order

```text
frontend/src/app/                 page.tsx per UI route
frontend/src/app/api/[...path]/route.ts  same-origin proxy
frontend/src/components/         AppShell, AssistantWorkspace, ActionReview, PrivacyJourney
frontend/src/lib/api.ts          typed HTTP requests and silent refresh
frontend/src/lib/session.ts      in-memory verified identity cache
frontend/src/lib/useWorkspaceState.ts account/mode-scoped in-flight UI state
frontend/src/lib/technology.ts   Technology Map content
frontend/src/lib/catalogueCache.ts + browserCatalogues.ts  account-scoped 60-second metadata cache
backend/main.py                 Vercel entry point
backend/app/main.py             FastAPI instance, middleware and router registration
backend/app/routers/             HTTP endpoints
backend/app/services/            RAG, model clients, tool execution and connectors
backend/app/services/agent_runtime.py single planner or bounded coordinator/specialist execution
backend/app/core/                settings, JWT/passwords, encryption, usage budgets, parsers
backend/app/models.py           account/resume/application ORM classes
backend/app/workspace_models.py document/collection/model/trace/map/connector ORM classes
backend/app/db.py               engine, SQLAlchemy sessions and get_db dependency
backend/app/mcp_server.py       our two read-only MCP tools
model-deployment-check/modal_service.py  Modal masking deployment / llama.cpp runtime
scripts/                        local/hosted verification helpers
deployment/                     Docker/local fallback/configuration examples
```

The endpoint map in section 12 names the specific helpers used by UI actions. `deployment/local_bridge.py` and the BAT launchers support the laptop fallback.

**FastAPI terms:** `FastAPI` is the application; `APIRouter` groups routes; Pydantic models validate bodies; `Depends(get_current_claims)` supplies verified identity; `Depends(get_db)` supplies a SQLAlchemy `Session`. `async def` awaits network I/O. A service function contains reusable behavior. ORM classes map Python fields to SQL columns.

## 4. Pages and what happens when clicked

| Route / page | Main behavior | Backend files |
|---|---|---|
| `/login`, `/signup`, `/setup` | Password/Google identity login; one-time owner bootstrap | `routers/auth.py`, `google_login.py`, `core/security.py` |
| `/dashboard` | Workspace counts and activity; More insights loads analytics and filters | `routers/workspace.py`, `analytics.py`, `jobs.py` |
| `/copilot` Assistant | Ordinary chat, collapsible history, new/open/delete chat; `/collection`, `@contact`, connected tools and approval cards | `routers/assistant.py`, `services/tools.py`, `connector_tools.py` |
| `/documents` | Create/open collection, then upload/import/paste; review text/private fields | `routers/documents.py`, `drive.py`, `services/collections.py` |
| `/resume` | PDF/text/LaTeX upload; Document/Text/LaTeX editors, version review/activation and exports; focused AI draft workflow | `routers/resume.py`, `assistant.py`, `services/resume_editor.py`, `core/resume_parser.py` |
| `/jobs` | Search cached feed by role/location/remote; refresh public feeds | `routers/jobs.py`, `services/roles.py` |
| `/applications` | Tracker, inbox sync and review of proposed stage changes | `routers/applications.py`, `inbox.py` |
| `/privacy` | Qwen preview → review → masked reasoning → Python tools/restored reply; optional full encrypted 30-day replay history | `routers/lab.py`, `assistant.py`, `services/privacy.py`, `masking.py` |
| `/settings` Integrations | Service cards; Manage opens only that connection; model dropdown/test; owner-only key setup | `routers/settings.py`, `connectors.py`, `drive.py` |
| `/profile` | Profile/preferences and explicitly saved memory notes | `routers/profile.py`, `documents.py` |
| `/notifications`, `/logs` | Notifications, action status, traces and feedback | `routers/notifications.py`, `assistant.py`, `connectors.py` |
| `/analytics` | Compatibility route for analytics; main experience is Dashboard → More insights | Redirects to `/dashboard?insights=1#insights`; `DashboardInsights.tsx` |
| `/privacy/example` | Enlarged synthetic flow or selected completed-run replay; live chats continue in account-scoped memory during this visit | `PrivacyJourney.tsx`; animation stays outside chat; no inference/tool calls |
| `/technology` | Logo explorer, tool/workspace matrix, account Single/Agentic flow button, then nine expandable architecture flows | `lib/technology.ts`, `ArchitectureFlows.tsx`, `AgentFlowControl.tsx`; flow setting uses SQL, diagrams make no model calls |

Files are uploaded inside a collection in the UI. Earlier unfiled files are preserved and can be assigned from their menu. The API still accepts an omitted collection for older clients; this is compatibility, not an ownership bypass. Collections may contain the same file. Removing a collection keeps files.

Assistant and Resume have different tool lists. Privacy Lab uses the Assistant configuration with additional restrictions; it is not a third independent autonomous agent. The compact Tools menu beside the model badge lists all supported functions for that workspace, grouped under service logos. It reads `GET /api/agents/tools?workspace=assistant|resume|privacy`; `available` is determined by the same `planner_functions()` selection as chat execution. Built-in tools show Available; service tools show Connected · available or Not connected. Disconnected tools remain visible but cannot fill examples or become executable; Connect opens the appropriate integration card. Docs and Sheets have their own logos while sharing the Drive grant. Writes are marked Approval, and Privacy Lab excludes external reads and saved memory. Choosing an available example fills the composer without sending it or executing a tool. The menu refreshes on opening and resets across account changes. Your reasoning model is still chosen in Integrations.

GitHub needs one-time owner OAuth-app setup before users can authorize their own accounts. An unconfigured GitHub card says Not connected (app setup needed); owners get a button to its setup panel. This prerequisite is separate from both Vercel's repository connection and the optional PersonalPilot MCP access key. The advanced panel Use PersonalPilot from another AI app is for an external MCP client accessing this app's read-only tools, not for connecting Google/GitHub. No GitHub credential or MCP token is created automatically by viewing either panel.

### Resume workflow: selected versions, exact edits and PDF rendering

Upload `.pdf`, `.docx`, `.txt`, `.md`, `.tex` or `.latex` (3 MB maximum). Document previews the saved version; Text and LaTeX edit its content/source. Each manual Save creates a **new active** version. Open an archived version to inspect it without changing the active resume; Activate explicitly switches it. Previous versions remain saved. The active/last version cannot be deleted. Unsaved edits survive in-app navigation in account-scoped browser memory; reload does not preserve those unsaved edits. Switching between source editors requires save or discard so stale Text/LaTeX cannot silently overwrite each other.

The Resume assistant reads the **version selected in the editor**. The request carries its owned `resume_version_id`; only an absent selection falls back to the active version. `edit_resume` applies exact, uniquely matched replacements and saves an inactive draft, preserving all untouched source. It never activates that draft automatically. `get_resume` supplies up to 12,000 text characters and 32,000 source characters, with `source_truncated` / `text_truncated` when needed. For a rewrite, its focused prompt asks for complete fenced `resume` or `latex` source, preserves existing macros/layout where possible, and forbids invented achievements. Python `resume_editor.extract_draft()` accepts bounded full drafts, derives readable text, and saves an **inactive** version. Review saved draft → inspect → Activate. Draft extraction is not a quality guarantee: review facts and LaTeX syntax yourself. Resume chat uses no Google/GitHub tools; its job/document tools can provide tailoring evidence. In-flight chat continues across in-app navigation; logout/account changes isolate the state.

```mermaid
flowchart LR
  U[Upload PDF / text / LaTeX] --> P[parse_upload / latex_to_text]
  P --> V[(Owned ResumeVersion)]
  E[Text or LaTeX edit] --> S[Save new version]
  S --> A[Activate + mirror UserProfile]
  V --> A
  V --> G[get_resume: selected editor version]
  G --> L[Selected reasoning LLM]
  L --> X[Exact edit_resume or complete draft]
  X --> D[(Inactive AI draft)]
  D --> R[User reviews then activates]
  R --> A
  V --> O[Original PDF or authenticated local TeX]
  O --> F[Formatted fallback if needed / source export]
```

PDF → LaTeX reconstructs source from extracted text; it cannot recover the original source or guarantee identical layout. Original uploaded PDFs preserve their exact bytes. For edited LaTeX, the backend first tries the paired local renderer. Native GPU `start-masker.bat` prepares **Tectonic 0.17.0** in Docker and exposes `/latex/render` through the existing authenticated tunnel. Docker must be running; CPU-container bridge mode uses the formatted fallback.

The compiler job has no network, runs as a non-root user with a read-only filesystem, no capabilities, 384 MB RAM, one CPU and 64 PIDs. It mounts only that job's temporary source read-only, uses bounded temporary output, returns at most 3 MB and stops after 50 seconds. No Docker socket is exposed to the bridge container or website. `stop-masker.bat` stops this project's active render jobs, bridge and tunnel. The launcher checks image revision 2 and rebuilds older caches. Warmups cover 10/11/12pt classes plus small/large regular, bold, italic and math fonts. The reported 11pt draft exposed missing size11.clo and cmr8 font assets; both were reproduced and fixed. Missing cached packages are an unavailable-renderer error rather than a claim that the user wrote invalid source. Unsupported packages or invalid source can still fail.

If compilation is unavailable or fails, Unicode **ReportLab** generates a formatted text PDF. The UI labels the renderer and warning instead of claiming exact TeX output. `/resume/download` returns `X-Resume-Renderer` / `X-Resume-Warning`, forwarded through the Next proxy. `.tex` export preserves the source. A real offline compile and authenticated public-tunnel compile passed. This avoids adding a TeX distribution to Vercel or buying another service; local Docker, disk and tunnel traffic are still used.

The Document view has **Auto / Local LaTeX / Clean PDF**. Auto preserves an uploaded original PDF or tries local TeX for source; it uses the labelled formatted fallback when needed. Local LaTeX requires source plus an authenticated ready renderer and reports failure explicitly. Clean PDF deliberately uses ReportLab. `GET /resume/renderers` checks health without compiling; `renderer=auto|local|formatted` selects the download path. **Modal is a masker, not a TeX compiler.** TeX runs on local CPU in Docker while the same launcher can also run GPU masking. A website cannot start your local BAT.

| Resume format comparison | Observed result / recommendation |
|---|---|
| Original PDF | Two pages; exact bytes preserved. It is a visual reference, not editable source. |
| Existing generated LaTeX | Compiled after fixing the offline cache; three pages because reconstruction used different typography/spacing. |
| Compact LaTeX review | Two pages after layout-only changes; body text comparison unchanged. Both rendered pages inspected. Saved inactive as **Compact LaTeX — layout-only review**; original active PDF untouched. |
| PDF → DOCX experiment | Local conversion retained all normalized word tokens for this file. Word pagination/layout was not visually certified. Current app DOCX import extracts text rather than retaining native Word styles through edits, so conversion alone does not give a Word editor. |

**Practical choice:** use original `.tex` when available and exact edits for small corrections. For PDF-only input, review reconstructed source and use Local LaTeX or Clean PDF. DOCX is useful if Word is your master source, but native Word formatting/editing would require a separate preservation/rendering feature. No paid service or new cloud model was added for these checks.

There are at most **30 versions per account**, including AI drafts; delete inactive versions to make room. Saved text is bounded to 50,000 characters and LaTeX to 100,000. Resume reasoning now has a 6,000-token output ceiling per call; Standard Assistant/Lab keep 1,800. A whole-resume LaTeX conversion could exceed the old shared 1,800-token limit, especially for reasoning models. The new ceiling gives it room without removing size checks or treating a truncated response as a complete draft. It can increase actual provider token use; it is not a promise that arbitrarily large resumes fit. An AI answer still returns if storage is full, with a notice instead of silently discarding it. These bounds limit one feature; they do not guarantee total database usage stays free. Uploaded originals occupy SQL storage, including archived PDFs.

## 5. The planner and all tools

The runtime is implemented directly in Python using chat/tool-call messages; there is no LangGraph/LangChain dependency. Tool names must be allowlisted and JSON arguments match a schema. The LLM proposes a call; **Python** executes it after validation. Models never receive database credentials, the private alias registry or an arbitrary code-execution tool.

### Single flow and Agentic flow

Open **Technology Map → Assistant execution**. The two buttons save `single` or `specialists` through authenticated `GET/PUT /api/agents/flow`, in `AppSetting` key `agent-flow:user:<id>`. Each user changes only their own setting. The default is Single flow. The server reads it once at the beginning of an Assistant/Lab request; switching affects the next message, not a running task. It does not change the model choice, connections, chat history or Resume configuration.

| Mode | Actual execution | Shared limits per ask |
|---|---|---|
| Single flow | One planner calls its permitted internal/connector tools directly | 5 model turns, 12 tool calls, up to 4 calls in one model response |
| Agentic flow | Coordinator uses internal tools directly and delegates connected-service work to scoped specialists; specialist tools/results return to it before the answer | 8 model turns **total**, 12 tool/delegation calls **total**, at most 3 handoffs, 3 turns per specialist, up to 4 calls in one response |
| Resume | Focused single planner with five tools and a 6,000-token output ceiling per model call | 5 model turns, 12 tool calls; no service specialists |

The final allowed turn is reserved for summarizing verified evidence and unfinished work. All roles use the same selected reasoning configuration and tested fallback policy; a specialist is a separate prompt/tool scope and model call, not another deployed model or server. Delegation is on demand; greetings and internal-only questions need no specialist calls. Extra calls can increase tokens and latency, and are not guaranteed to improve answers. One ask still reserves one daily app slot; nested calls share the request cap instead of receiving fresh budgets. Provider fallback attempts can add HTTP calls within a logical model turn.

| Specialist | Tools it may receive after connection/privacy filtering |
|---|---|
| GitHub | Enabled repo listing, bounded file/code/check reads, approved edit/rename proposals |
| Drive, Docs & Sheets | Selected-file listing, Doc/Sheet reads and edit proposals |
| Gmail & Contacts | Contact lookup and email-send proposals; inbox sync stays in Applications, not a fresh chat inbox tool |
| Calendar | App-calendar event reads and create/update proposals |

```mermaid
flowchart LR
  Input[Assistant original input / Lab reviewed aliases] --> Choice[Account flow setting]
  Choice -->|Single| P[One planner]
  Choice -->|Agentic| C[Coordinator]
  C <-->|Focused task / evidence report| S[GitHub / Google files / Gmail / Calendar specialist]
  P <--> T[Permission-checked Python tools]
  C <-->|Internal RAG / jobs / validation| T
  S <--> T
  T --> A[Writes remain approval proposals]
  P --> R[Reply; Lab restores aliases]
  C --> R
```

Specialists cannot delegate recursively, approve writes, inherit another specialist's tools or expand OAuth permissions. Their schemas are built only from `planner_functions()`' permitted terminal operations. Each connector call rechecks the current grant. The Tools menu continues to list terminal capabilities, not delegation wrappers. Actual handoffs include specialist, delegated task, tools used and report; they are saved in encrypted conversation exchanges and new Lab replays and shown in expandable answer details.

**Privacy is independent of flow choice:** Assistant uses original context in either mode. Privacy Lab uses reviewed aliases in either mode; every coordinator/specialist model call checks the 20-minute live window and persists the encrypted map beforehand. The map never enters model context. Fresh external reads and saved memory remain withheld. Python resolves approved aliases for permitted tool operations, then restores the final reply. Existing old replays have no specialist records to backfill. The synthetic Example page labels its agentic illustration; actual runs show only recorded handoffs.

| Internal tool | Assistant | Privacy Lab | Resume | Purpose |
|---|---|---|---|---|
| `validate_contact` | Yes | Yes, approved aliases | No | Check email syntax; no sending/mailbox verification |
| `search_documents` | Yes | Approved documents only | Yes | Retrieve cited evidence in the allowed scope |
| `search_jobs`, `get_job` | Yes | Yes | Yes | Search cached public jobs / read an exact returned job ID |
| `application_summary` | Yes | Yes | No | User-scoped SQL application funnel |
| `read_memory` | Yes | Hidden | No | Only explicitly saved notes |
| `get_resume` | Hidden | Hidden | Yes | Read selected editor version, otherwise active |
| `edit_resume` | Hidden | Hidden | Yes | Exact source-preserving edits into an inactive draft |

Resume can use jobs/document evidence to support a requested rewrite, but does not receive connected Google/GitHub tools. It returns a complete fenced `resume` or `latex` draft for rewrite requests. Python stores the draft as an inactive `ResumeVersion`; activation is a user action. Conversion cannot recover the exact original PDF source/layout.

| Connected tools | Required grant | Assistant | Privacy Lab |
|---|---|---|---|
| `drive_files`, `google_read_document`, `google_sheet_info`, `google_read_sheet` | Drive file access | Read app-accessible selected/created files | Fresh reads hidden; import/review collection first |
| `contacts_search` and `@contact` | Contacts read | Look up real contacts | Fresh lookup hidden |
| `calendar_events` | App-created Calendar | Read upcoming app events | Fresh reads hidden |
| `github_repositories`, `github_read_file`, `github_search_code`, `github_build_status` | GitHub OAuth + enabled repositories | Read bounded repository context/checks | Fresh reads hidden |
| `propose_gmail_send` | Gmail send | Prepare ≤5 individual emails for review | Alias-based proposal if required exact values are approved |
| `propose_docs_edit`, `propose_sheets_edit` | Drive file access | Prepare document/range edit | Proposal path available; exact target/revision must be known/reviewed |
| `propose_calendar_create`, `propose_calendar_update` | App-created Calendar | Prepare event/update | Proposal path available with exact validated fields |
| `propose_github_edit`, `propose_github_rename` | GitHub + repository access | Prepare reviewed change/rename | Available proposal path; existing source/target still needs trusted checks |

Availability means the user has the relevant stored grant; runtime refresh, provider access and argument validation can still fail. Some proposal preparation reads current target state in trusted Python to make a review snapshot; that is not unrestricted external content sent into protected reasoning. A sensitive field must actually be an approved alias to be protected. Typing a new unreviewed secret in a tool argument is not a privacy guarantee.

Connected tools are offered only to Assistant/Privacy Lab, not globally to every AI component. The same grants also power explicit UI features: Drive import/upload, inbox sync, contact suggestions and calendar notifications. Connecting an account does not execute actions automatically.

### Practical tool limits for a demonstration

| Feature | What to ask / practical bound |
|---|---|
| Assistant / Lab planner | Single: 5 model turns; Agentic: 8 total including specialists. Both allow 12 total tool/delegation calls, at most 4 per response. Agentic allows 3 handoffs and 3 turns/specialist; no recursive delegation. Duplicate calls reuse verified cached evidence within that request; same-service specialist messages survive a handoff. Assistant, Resume and Privacy Lab share 50 asks/day per account; failed attempts can consume a reserved slot. Existing usage counters are preserved, and model/flow changes do not reset them. |
| Gmail / Contacts | Up to five chosen recipients per proposal, separate messages, body up to 12,000 characters. Contact search reads at most 1,000 saved Google Contacts and returns up to 10 matching name/email entries. Phone-only contacts and recent Gmail correspondents are not email suggestions. An encrypted, account/credential-scoped SQL cache lasts 120 seconds; reconnect/disconnect invalidates it. `validate_contact` checks syntax only; the successful self-send/readback is a delivery check for that mailbox, not arbitrary address verification. |
| Drive / Docs | Only app-created or explicitly selected files. Picker selects up to 30 files at once; collection import processes every selection sequentially and preserves successful imports if another fails. Upload/import 3 MB; Doc read returns up to 16,000 text characters; proposed plain-text append/replace up to 30,000, with a revision check. |
| Sheets | Inspect tabs, then read an explicit A1 range. Read output is bounded; proposed updates allow 100 rows × 26 columns and 2,000 characters/cell. Cell snapshots detect some concurrent changes, not atomic multi-editor transactions. |
| Calendar | Dedicated app-created calendar only; no guests/invitations; timezone-aware events shorter than one week. The read tool checks the next 14 days, up to 50 events. |
| GitHub | Up to 20 enabled repos. File reads return at most 160 lines/call; edits require an existing UTF-8 file up to 40 KB and create a branch/draft PR. Credential/workflow edits are excluded. Rename needs admin rights and approval. |
| Documents / Resume | Documents: 30 files / 3,000 chunks per account. Resume: 30 versions, 3 MB upload, 50,000 text / 100,000 LaTeX characters. AI context/output limits are smaller than storage limits; review completeness before activation. |

### What the chat controls do

| Control | Frontend and backend behaviour |
|---|---|
| Sources | `chatPresentation.ts` groups chunks by document, renders `[1]`, and lists the filename/type. Source links open the owned document or Google file in a new tab. Stored references stay unchanged. |
| Approval cards | `ActionPreview.tsx` renders document text, before/after cell grids, email fields, Calendar times and GitHub changes. No opaque proposal IDs or raw receipt JSON in ordinary cards. Rejection says no changes were made; expired cards cannot execute. |
| Tool details | `AgentRunDetails.tsx` shows the actual recorded tools in both flow modes. Human labels are visible; technical names remain in inspectable details. No specialist is invented for Single flow. |
| Stop | The square aborts the browser fetch immediately and releases the composer. Late responses are ignored. It also sends an owned request-ID cancellation to `/agents/runs/{id}/stop` in the background, with a 10-second confirmation timeout. The runtime checks about every two seconds and cancels provider waiting; cancellation cannot undo an already completed external action. Newly pending proposals from that stopped request are dismissed. |
| Copy / Edit | Hover or focus a user message. Editing offers Send/Cancel and creates a new conversation branch from earlier context, keeping the original chat and its action audit intact. |
| Collections | Account-scoped collection metadata, models and tools share a 60-second, 32-entry browser-memory cache. Refresh/mutations invalidate it. Private document text and tokens are excluded; logout clears it. This adds no storage service or model call. |
| Login illustration | `PrivacyHero.tsx` animates a fictional message → aliases/vault → reasoning → approved action → masked receipt → alias-only final reply → Python map match → restored display. Large messages shrink into and emerge from labelled services in a fixed-height stage. Only the current source node is highlighted, and one arrowed route plus a source → destination label shows the transfer. Transparent stations and login panel use more of the page width. Eight overlaid captions reserve the tallest note's space, preventing vertical jumps. Previous/next and play/pause icons replace step selectors; pausing holds a readable full-size message. Balanced columns and mobile form-first order control spacing. Pause/step and reduced-motion support work in light/dark themes. It makes no model calls or sends. |

An ambiguous file, range or event gets one tool-driven clarification round. The next turn uses supplied details and safe defaults for optional presentation; a still-ambiguous required recipient, file or private value stops with an explanation instead of another question or guessed write. This state also survives Saved continuation. Presentation hides bookkeeping IDs from prose but keeps real link destinations and tool arguments intact. Fenced resume source/code is never rewritten by that display formatting.

## 6. MCP: three clearly different cases

| Case | Who hosts it? | What actually happens? |
|---|---|---|
| Internal app tools | Our FastAPI Python code | The planner calls `run_tool()` directly. Internal tools do not need an MCP network hop. |
| Our MCP server | Inside the same FastAPI application at `/api/mcp/` | External MCP clients can call only `search_documents` and `search_jobs` with a revocable personal bearer key. Document output is reviewed/masked; alias maps never leave through MCP. |
| GitHub MCP client | GitHub hosts `https://api.githubcopilot.com/mcp/` | Our Python adapter initializes a session, lists supported tools and calls permitted file/search/branch/PR operations using that user's token. Repo listing, selected revision/build checks and rename use GitHub REST. |

Google integrations use official Google HTTP APIs, **not** a Google-hosted MCP server. MCP standardizes tool discovery/schema/transport; it does not grant permissions, make the model smarter, or automatically expose every server tool to the LLM. Our adapter still enforces the repository allowlist and approvals.

`services/connectors.py:google_request()` uses fixed official service roots: Drive/Gmail/Calendar under `www.googleapis.com`, Docs at `docs.googleapis.com`, Sheets at `sheets.googleapis.com`, and Contacts at `people.googleapis.com`. The previous shared prefix produced a Contacts 404; corrected routing is regression-tested. No provider token is sent to a user-selected host.

## 7. Google sign-in, service consent and the Gmail connection

Google **identity login** uses OpenID Connect to prove who signed in. It does not authorize mail/files/calendar. The Gmail card has one Connect Gmail button and three capability/status rows: inbox reading, sending and contacts. Those are different scopes requested together in one consent flow:

| Capability | Scope | Why separate? |
|---|---|---|
| Drive / Docs / Sheets / Picker | `drive.file` | Only files created or explicitly selected for the app; not the entire Drive |
| Gmail inbox | `gmail.readonly` | Read job-related metadata/snippets for tracker suggestions |
| Gmail sending | `gmail.send` | Send exact approved drafts; inbox read is not required |
| Contacts | `contacts.readonly` | Google People API for names/emails; not mailbox access |
| Calendar | `calendar.app.created` | A dedicated app-created calendar, not unrestricted personal calendars |

The Tools menu gives each function a plain operation label such as Read, Search, List, Send, Create, Edit, Update or Rename, plus its short use case. Approval means the tool prepares a proposal and shows a review card; only the approved action executes. A single grant can cover several operations, such as reading and editing selected Drive files or reading/creating/updating app-calendar events. Gmail's three status rows describe one account's granted capabilities, not three sign-ins. Drive, Docs and Sheets now share one Integrations card with three logos and one Connect/Disconnect control. The three capability rows describe files, document edits and spreadsheet updates. All three use the same `drive.file` grant; disconnecting it disconnects all three. Old Docs/Sheets links still open this shared card and highlight the corresponding capability. Their separate Tools-menu groups keep operation labels and shared-connection hints.

Connect Gmail calls `GET /api/connectors/google/gmail_bundle/connect`, requesting `gmail.readonly`, `gmail.send` and `contacts.readonly` together. The callback verifies that all three were granted and verifies the Google account before atomically updating that user's Gmail credential and send/contacts service records. These records share the combined mail/contacts grant; they are not three independently scoped tokens. Partial consent leaves existing credentials unchanged. Missing refresh tokens can reuse only existing grants for the same verified account and required purpose; they cannot silently reuse another account's token or create new feature records. Legacy individual grants remain supported by existing endpoints, including read-only inbox connection from Applications.

Drive/Picker and Calendar still have their own consent flows. `include_granted_scopes=false` keeps unrelated prior grants out of the requested bundle; the Drive/Picker access token must remain Drive-only and never reuse the Gmail bundle token. Disconnect Gmail removes all three stored Gmail/contact records for that user while retaining Drive and Calendar. Removing local credential records does not revoke the app-wide grant at Google; users can also revoke the application from their Google account, which can affect its other connections.

OAuth flow: click Connect → backend creates expiring state + PKCE challenge → Google consent → exact registered callback → code/token exchange → verify granted scope → encrypt access/refresh tokens in SQL. Later `access_token()` uses a still-valid token or refreshes it. Revocation/expired testing tokens need reconnect. Gmail read, Drive and other services have separate credential records.

**Connected is not a live health test.** A saved OAuth grant makes the relevant tool available, but the project's Google API must also be enabled and the selected file must be accessible. Initial live checks found Drive, Docs, Sheets, People and Calendar APIs disabled. After owner activation, real listing/upload/import, document/sheet edits and readback, contact lookup and event create/update/readback passed. The adapter explains an API-disabled error if it occurs again. Enabling the APIs does not require broader OAuth scopes; reconnect only if the grant itself is missing, expired or revoked.

A non-Google password account can still connect a Google account in Integrations. Linking Google identity to an existing password account requires signing into that existing account first; the app does not merge accounts merely because email text matches.

### Human-readable resource targets

Chat prompts use file, event and repository names rather than copied IDs. Google read/edit schemas accept `file_name` as an alternative to `file_id`. `resolve_file_target()` searches only metadata visible through that user's `drive.file` grant, normalizes case/punctuation/spacing and requires one match; distinctive title words are accepted only if unique. Missing, duplicate or truncated matches stop with a choice/clarification message. Existing files may need a one-time Picker selection; a name does not grant permission.

Calendar updates accept `event_name`; Python resolves one upcoming match inside the dedicated app calendar, then keeps the existing guest and ETag checks. GitHub can resolve a unique enabled short repo name from its stored allowlist. Job prompts ask for the first matching result; the planner passes that real ID to `get_job` internally. Relative-date requests use the current UTC time and the user's stated timezone. In Lab, only trusted Python sees restored target names and lookup metadata; no new file-content read tool is exposed to reasoning. Writes remain approval proposals.

## 8. RAG: ingestion to cited answer

```mermaid
flowchart LR
  File[PDF / DOCX / text / image] --> Parse[Parser or RapidOCR helper]
  Parse --> Original[Private original text]
  Original --> Chunk[900-character chunks / 140 overlap]
  Chunk --> Embed[BGE-small-en-v1.5 / 384 dimensions]
  Embed --> SQL[(Chunk vectors in SQL)]
  Question[Question + attached collection] --> Required[Python requires scoped search]
  Required --> QE[Same local query embedder]
  QE --> Retrieve[85% cosine + 15% keyword]
  SQL --> Retrieve
  Retrieve --> Mode{Mode}
  Mode --> Standard[Original excerpts]
  Mode --> Protected[Approved document aliases]
  Standard --> Reason[Reasoning with citations]
  Protected --> Reason
```

1. Collection upload/import calls `parse_upload()` for text PDF/DOCX/text. Images call our `extract_image_text()` helper, backed by RapidOCR 3.10.1 / PP-OCRv4 English. OCR is not an LLM.
2. Store original text/hash in `Document`; imported images can be corrected/reviewed. Indexing calls `chunk_text()` with about 900 characters and 140 overlap, retaining start/end offsets.
3. `BGEEmbedding` runs quantized ONNX BGE-small-en-v1.5 on CPU inside FastAPI, produces normalized 384-dimensional vectors, and stores them in `DocumentChunk.embedding` JSON.
4. A search embeds the query with the same local model. Trusted Python may resolve aliases for this local query; document text is not sent to Hugging Face inference.
5. `retrieve()` applies user and selected scope filters. It scores `0.85 × cosine + 0.15 × query-token overlap`, retains scores above 0.18 in vector mode and returns a bounded top set (default 5, maximum 8).
6. Standard mode supplies original excerpts. Privacy Lab takes approved document spans and converts them into the run's consistent aliases before supplying excerpts to the reasoning model.
7. The model answers with exact document/chunk citations. Sources can be opened in Documents. Retrieval relevance is evidence selection, not a probability that the answer is correct.

Selecting `/collection` or explicit documents now triggers `search_documents` in trusted Python before the first reasoning call, in both Single and Agentic flow. The result is recorded as an automatic `retrieval` tool step and counts toward the shared 12-call budget; it adds no model-planning turn. The model receives scoped evidence plus instructions to cite it and explain missing support rather than silently answer from general knowledge. In Privacy Lab, reviewed excerpt aliases and the private map are prepared before that reasoning call. Failed retrieval stops the request instead of bypassing the collection. No selection leaves retrieval optional over owned ready documents. An explicitly selected empty collection returns no evidence. A context change starts a new conversation. Keyword-only retrieval exists through the API; the simplified chat UI uses vector mode. A vector is not anonymization: vectors and originals remain private backend data. There is no knowledge graph, reranker or arbitrary SQL-generation agent in this release.

## 9. Privacy Lab: exact order and map location

```mermaid
sequenceDiagram
  participant U as User / Lab
  participant P as FastAPI Python
  participant Q as Fine-tuned Qwen on Modal
  participant D as Supabase
  participant L as Reasoning LLM
  U->>P: Original task
  P->>Q: Propose masked text
  Q-->>P: Typed labels in unchanged source text
  P->>P: Check source alignment and narrow missed-name guard
  P->>D: Encrypt preview / original / alias map
  P-->>U: Masked proposal + coverage review
  U->>P: Approve validated preview
  P->>D: Save full run registry before each reasoning call
  P->>L: Masked task + permitted tool schemas
  L-->>P: Tool call containing aliases
  P->>P: Validate name/schema/permissions/aliases
  P->>P: Restore required arguments and execute tool
  P->>L: Remasked tool result
  L-->>P: Final answer containing aliases
  P->>D: If selected, encrypt full read-only replay for 30 days
  P-->>U: Restore exact approved labels; show trace
```

`MaskingPreview.encrypted_payload` holds the preview's original/candidate/masked text and alias pairs. `AliasRegistry.values` is the in-memory run map; `run_values` is saved encrypted before each reasoning request. Document maps are separately encrypted on `Document` and translated into one registry during retrieval, avoiding two documents' `[PERSON_NAME_1]` collisions.

The reasoning provider never receives the map. The authenticated user can inspect it in Lab. **Live previews and active execution mappings expire after 20 minutes.** If “Recent history” is checked during review, a separate `PrivacyReplay` record preserves original input, Qwen proposal, reviewed masked text, the full alias mapping, masked/resolved tool arguments, tool results, masked final answer and restored answer. The full JSON is Fernet-encrypted and user-scoped. This intentionally retains original private values for 30 days, as the UI explains; uncheck it to avoid creating that archive. API clients must explicitly send `save_privacy_replay=true`; the server requires a reviewed protected preview.

Ordinary 30-day Lab history reopens through `/privacy/replays` in the normal chat with its composer. Viewing/listing/playing its recorded flow calls no models or tools and never extends expiry. A follow-up requires a **fresh valid masking preview and explicit review**; only the previous masked questions/answers enter reasoning. Python merges alias maps without reusing a label for a different value. Old previews and proposals keep their original deadlines. The history is not an agent/MCP tool. Deleting a recent archive removes that copy; live previews and separate minimized logs follow their own lifetimes.

An archive accepts at most 256,000 UTF-8 JSON bytes before encryption. A larger run still returns its answer but warns that recent history was not saved. History displays up to 1,000 recent unexpired chats. Access lasts 30 days from the latest reviewed reply saved to history; opening it does not renew this period. Later saves/history requests clean expired rows, rather than guaranteeing instant physical deletion. Approved document maps remain with their files. **All three chat workspaces send the last 6 question–answer pairs plus the new message, and retain the latest 12 pairs.** This applies to both Recent and Saved chats. Private context stays masked; Standard/Resume context uses original text. A saved chat's no-expiry policy does not create unlimited context or an unlimited transcript.

### Keep selected interview runs beyond 30 days

**Saved**, in Assistant, Privacy Lab and Resume, is a normal **continuable chat**, retained encrypted until you delete it. In the normal sidebar, **Recents** appears above **Saved**, each with its own scrolling list. Open a saved entry to see the usual messages, tools, sources, receipts and message box. Follow-up replies automatically refresh that same bookmark; no second Save click is needed. A saved chat appears only in Saved. Both lists use latest chat activity, newest first. Removing its bookmark moves it to Recents for a fresh 30 days without changing its activity ordering. Source cleanup does not stop continuation because the encrypted saved content can restore context. Lab follow-ups require fresh masking/review; opening or unsaving never revives an expired preview or approval. A completed live Lab chat can also be bookmarked during its 20-minute window when Recent history is off.

`KeptDemo` has **no expiry field**. It preserves the latest 12 message pairs, full recorded tool results, sources and action receipts; Lab also preserves each retained turn's original/masked/restored flow and alias map. Opening makes no model calls and repeats no actions. Sending a follow-up uses the ordinary permission-checked `/agents/ask` pipeline with `saved_chat_id`; it checks current connections, keeps old receipts and creates new approval proposals for new writes. Old completed/expired receipts remain display-only. Final conversation/bookmark updates use optimistic concurrency checks so competing replies cannot silently overwrite each other. Saved threads are not exposed through MCP or added to unrelated chats.

Limits are **30 kept demos per account**, each at most **512,000 UTF-8 JSON bytes before encryption**. These are storage bounds, not time deadlines. Unfinished runs are rejected. Ownership is checked on save/list/read/delete; payloads and titles are Fernet-encrypted. Actual retained counts/storage and interview order are in the [tool report](TEST_CASES_AND_TOOL_REPORT.md). Keeping them for years requires preserving the Supabase data and encryption key; hosting may pause or change. The operator keeps an encrypted local snapshot backup outside the synced project/Git at `%LOCALAPPDATA%/PersonalPilot/demo-backups/`. Keep the encryption key backed up separately and securely.

```mermaid
flowchart LR
  C[Completed chat or reviewed Lab replay] --> K[Keep selected run]
  A[Current approved-action receipts] --> K
  K --> E[Encrypt independent snapshot]
  E --> D[(KeptDemo: no expiry)]
  D --> V[Owner opens normal chat and composer]
  V --> N[New message: last 6 pairs as context]
  N --> P[Current grants; fresh Lab review; write approvals]
  P --> U[Automatically update same Saved chat]
  U --> D
  O[Ordinary 30-day cleanup] --> S[Original chat or replay]
```

Restoration matches the exact typed labels and checks the approved registry; it does not guess names from the response. If the model never uses a label in its answer, there is nothing to restore. For a clear demo ask “Check Maya Patel's email format at maya@example.com and mention both name and email.” A greeting does not require a tool or repetition of private details.

**Alignment is not detection accuracy.** For example, Qwen returned “hi im vikram call mt nam epls” unchanged. An empty map means no aliases were found, not that the text is safe. `check_introduced_name()` now blocks selected visible self-introductions until corrected. This narrow heuristic can miss other entities or overflag ordinary language; human coverage review remains required. Lab shows the measured request time and whether a correction was made. The latest exact missed-name retest took 30.35 seconds server-side (34.26 seconds client-observed); earlier real requests took roughly 41–57 seconds including startup. These are a small sample, not a benchmark or promised average. The service runs on 2 CPU cores / 8 GiB and scales to zero.

Qwen is the trusted masking processor and **does receive original input** on Modal. “The LLM never sees originals” means the external reasoning LLM, not the masker or trusted backend. Cold starts and the 4B model explain some latency. The UI displays real pending-request indicators; its finished animation is a replay, not streamed tool execution.

Salary/arithmetic: hiding an amount removes the model's ability to calculate from it. Keep appropriate non-private quantities visible, or implement a specific authorized aggregate tool. There is no claim to support every hidden-value arithmetic task and no sandbox that runs arbitrary generated code.

## 10. SQL, memory, caching and analytics

| ORM group | Stored information |
|---|---|
| `User`, `RefreshToken`, `UserProfile` | Account/password hash, hashed rotating refresh tokens, profile/preferences |
| `Document`, `DocumentChunk`, `Collection`, `CollectionDocument` | Text/hash/review status, chunk offsets/vectors and collection membership |
| `ResumeVersion` | Version content, origin, label and active/inactive state |
| `Application`, `ApplicationEvent`, `InboxCandidate`, `Notification` | Tracker/events, encrypted inbox suggestions and notifications |
| `LLMConfiguration`, `AppSetting`, `UsageBucket` | Encrypted provider keys/test state, per-user choice and persistent usage counters |
| `AssistantConversation`, `AgentTrace`, `Feedback` | Encrypted live chat history; minimized traces; user ratings/comments |
| `PrivacyReplay` | Encrypted private history and recorded flows, originals included; optional, 30 days from latest archived reply; fresh review required to continue |
| `KeptDemo` | Encrypted continuable Saved chats and receipts; no timed expiry, latest 12 pairs; owner-only, automatically updated and explicitly deletable |
| Google/Drive/`ServiceCredential`, OAuth state tables | Encrypted delegated tokens and expiring login/authorization state |
| `MaskingPreview`, `ActionProposal`, `MCPAccessKey` | Encrypted short-lived maps/proposals and hashed revocable MCP tokens |
| `MemoryNote` | Notes explicitly saved by the user; not an automatic transcript memory/knowledge graph |

SQLAlchemy uses parameterized queries, ownership filters and bounded pools through Supabase's PostgreSQL connection. SQLite supports local mode; ephemeral Vercel disk is not durable production storage. No Supabase public service key is put in the browser; database access is server-side. `schema.initialize_schema()` enables RLS on app tables to block ordinary public data-API access; there are no per-user RLS policies. The privileged SQL backend can bypass RLS, so application ownership checks remain essential. RLS being enabled is not a substitute for those checks.

Caches: account/mode-scoped pending chat and masking state in browser memory (`WorkspaceCache`, cleared on logout/account changes and guarded against stale async completions); verified identity in browser memory; one in-flight silent refresh promise; loaded OCR/BGE runtime per warm Python process; an hourly job-feed cache in SQL; a 120-second encrypted saved-contact cache in SQL (`services/contact_search.py`), invalidated on credential/account changes and removed on disconnect. There is no Redis or guaranteed cross-instance RAM cache. In-app route changes preserve pending work and Lab review. Reloading/closing the tab loses in-flight UI state; saved conversations can still be reopened while valid. Standard and private histories stay separate. Privacy Lab has a collapsible 30-day replay sidebar; Saved separately lists selected no-expiry recordings. Saved full traces reopen from encrypted SQL; an unsaved/in-flight trace remains browser-memory state. The Example flow page uses synthetic data and works while a request continues in that memory. SQL analytics computes application funnel, stage timing/activity and cached job summaries with role/location filters; charts/CSV describe this data, not the whole employment market.

Default Job search displays cached postings ordered by fetch recency, not optional profile preferences. Refresh pulls public Arbeitnow and Remotive feeds without a job API key and reuses the hourly cache. It is not LinkedIn scraping or an automatic scheduler. Inbox sync reads at most 50 matching messages from 30 days, applies deterministic stage rules and requires user review before tracker updates; it does not run the LLM over the entire mailbox.

### Dashboard connection recovery

A live Dashboard check hit a database `OperationalError`. `routers/workspace.py:summary()` now discards the broken SQLAlchemy connection and retries its read-only snapshot once. A second failure still returns an actionable error; this does not replay an external write or eliminate provider/database outages. Tests cover recovery, the two-attempt bound, unrelated errors and user-scoped counts.

### Browser catalogue caching and navigation

Model names and Tools-menu metadata use a **60-second in-memory cache**, keyed by signed-in account plus provider or chat workspace. Concurrent views share a request. Refresh available models and the Tools refresh icon force a new fetch. Logout/account switches, connection changes and model/setup updates clear the cache; old in-flight responses cannot repopulate the new scope. This stores no provider tokens, private document bodies or tool results and adds no paid cache service. Server permission/ownership checks still run for actual actions.

Clicking the sidebar Integrations link or account-menu Connections now calls `AppShell.onNavigate()` → Settings `showOverview()` before returning to `/settings`. It clears the selected card and refreshes saved connection status. The page also listens for browser `popstate` and `hashchange`, so Back/Forward and old Docs/Sheets links restore the correct view. The old bug came from clearing a URL hash through Next navigation without resetting the component's open-card state.

## 11. Security controls and trust boundaries

### Trust boundaries

- The browser is untrusted. Server-side identity, ownership and permissions decide access; hiding a button is not authorization.
- Our Python backend, database, masking processor and authorized tool execution are trusted. The reasoning provider receives originals in Standard mode and reviewed aliases in Privacy Lab.
- Qwen on Modal receives original text to mask. This moves the trusted processing boundary to that hosted service; it is not equivalent to keeping all raw data on a laptop.
- A connected provider receives the real values necessary to perform an explicitly approved operation, such as the actual recipient when sending mail. “Hidden from the reasoning model” does not mean hidden from that provider.

### Implemented protections

| Area | Control | Code |
|---|---|---|
| Passwords | SHA-256 prehash then salted bcrypt; stored hash cannot be decrypted | `core/security.py` |
| Our access JWT | HS256 signature; pinned configured algorithm; required subject/type/issued-at/expiry/issuer/audience; 15-minute default | `create_access_token()`, `decode_access_token()` |
| Verified identity | Token verification followed by active-user lookup; role comes from current SQL user record, not a UI header | `deps.get_current_claims()` |
| Session cookies | HttpOnly, SameSite=Lax, Secure in production; tokens not put in localStorage | `routers/auth.py` |
| Refresh token | High-entropy opaque token; only SHA-256 hash stored; 7-day default; atomic single-use rotation and revocation on logout | `routers/auth.refresh()`, `RefreshToken` |
| Login throttling | SQL-backed maximum 10 attempts per normalized email per fixed 15-minute window; email hashed in counter keys | `core/usage.reserve_login()` |
| Model cost controls | Persistent per-user budgets for asking, previews, tests and OCR; document/chunk/upload limits | `core/usage.py`, relevant routers |
| Browser request boundary | Explicit frontend allowlist, cross-site write rejection, same-origin proxy and production HTTPS | `main.py`, `core/origins.py`, Next API proxy |
| Browser response headers | Anti-framing, no MIME sniffing, origin-only cross-site referrers with HTTPS downgrade suppression, no camera/microphone/location; CSP blocks framing/objects/foreign base URLs | `frontend/next.config.ts` |
| Google identity | Verify RS256 against Google's public JWKS; expected audience/issuer/nonce/expiry and verified email | `routers/google_login.verify_identity()` |
| Service OAuth | Random single-use expiring state, PKCE for Google, exact registered callback and scope checks; per-user grants | `routers/drive.py`, `connectors.py` |
| Recoverable secrets | Fernet authenticated encryption for provider tokens, keys, maps and action payloads; independent production encryption secret | `core/crypto.py` |
| SQL access | Parameterized ORM queries, verified user filters, collection/document ownership checks and TLS database connection | `db.py`, routers/services |
| Private reasoning | Exact source-alignment validation, narrow self-introduction review guard, explicit coverage review, encrypted 20-minute run maps, unknown-alias rejection and remasked tool outputs | `services/privacy.py`, `routers/lab.py`, `assistant.py` |
| Tool authority | Allowlisted names, JSON schemas, user-specific grants, bounded iterations/calls; retrieved content treated as untrusted data | `services/tools.py`, `connector_tools.py` |
| Writes | Immutable encrypted proposals; user/account/expiry/revision checks and atomic approval claim; no writes just because an LLM requested one | `services/connectors.py` |
| GitHub | Enabled-repository allowlist, bounded reads, source SHA checks, new branch + draft PR; protected path restrictions | `services/connectors.py` |
| MCP | Revocable bearer tokens stored only as hashes; our server exposes just two read tools | `mcp_server.py` |
| Rendering/logging | ReactMarkdown without raw-HTML execution; minimized tool traces and generic exception references; secrets kept out of source | UI and `main.py` |

The response CSP is a useful baseline, not a full nonce-based script policy. The SQL login limit is basic abuse protection, not a DDoS defence. It can temporarily throttle a repeatedly targeted email. Provider/platform limits still matter.

### Public/private signing keys: what is actually used?

Our own JWT currently uses a **shared server-only HS256 signing secret**. The same FastAPI service issues and verifies it. The browser never receives that secret. A long random secret, fixed algorithm, signature verification and required claims are suitable for this small architecture.

Google identity tokens already use **asymmetric RS256**: Google holds the private signing key and we verify with its public JWKS. These are separate token systems.

If independent services later verify our JWTs, migrate to an asymmetric signing key and publish a JWKS: only the issuer keeps the private key; verifiers get the public key. That is a scaling/security design option, not a paid hosting requirement and not something claimed as implemented here. A JWT signature gives integrity/authenticity, not secrecy; do not put private data or credentials in its payload.

### Data handling and retention

- Maps, credential tokens, Standard chat payloads and action proposals are encrypted at the application layer. Uploaded original document/chunk text is stored as usable SQL text; this application does not claim field-level encryption for every document column or end-to-end encryption against the database operator.
- Database access stays server-side. Schema setup enables RLS on app tables, without per-user RLS policies. Ordinary public data-API roles cannot read these tables by default; the privileged backend SQL connection can bypass RLS and must enforce ownership in Python.
- Live protected previews/conversations and write proposals have 20-minute execution access. Optional `PrivacyReplay` archives keep original/alias/restored details encrypted for a fixed 30 days from completion, with no execution authority. Document maps remain with files. Standard chat has rolling 30-day access and bounded exchanges. Expiry is checked on use; physical cleanup is request-driven.
- Lab displays private map/argument details to their authenticated owner for demonstration. They stay in account/mode-scoped browser memory, survive in-app navigation, and clear on logout/account change or reload. Stale async completions are rejected after an account epoch changes. Do not paste real private details into public screenshots. This is a UI cache, not an authorization check or durable background queue.
- Saved replays are accessible only to their owner, including when the caller is an administrator. They are never read by the agent as context. Viewing does not renew expiry, authorize an old proposal or execute a tool.
- Traces/feedback are separate records; deleting a conversation or archive is not a full account/data-erasure operation. Masked/minimized traces can still contain private text the detector missed. Do not describe them as guaranteed anonymous.
- Feedback is reviewed evidence for future evaluation, not automatic training. Never train on real private conversations without consent and curation.

### Action-specific safeguards

Emails are individual sends to at most five explicit recipients; a timeout marks uncertain delivery and stops automatic duplicate retries. Docs use revision checks; Calendar uses ETags; Sheets compare previewed cells but do not guarantee an atomic edit against other users. GitHub creates a branch/draft PR for file edits. Provider failures and partial completion remain visible for review.

MCP is transport, not an authorization boundary by itself. Connecting GitHub does not bypass the repository allowlist. OAuth grants permit the tool to act on behalf of the user; each write still needs exact proposal approval. No generated Python, shell or arbitrary SQL runs in the backend.

### Owner operations and remaining work

1. Keep JWT and encryption secrets separate, long, random and server-only. Back up the encryption key securely: changing it without re-encrypting data makes old encrypted records unreadable. Rotate shared credentials deliberately and retest model connections.
2. Keep Google/GitHub grants narrow and remove unused grants/MCP keys. Finish the registered production redirect URIs, enabled APIs and provider verification/consent requirements.
3. Keep private model weights and training/evaluation records separate. A private Hugging Face repository controls access; it does not prove weights cannot memorize training data.
4. The laptop fallback needs an authenticated HTTPS tunnel/bridge. Never expose an unauthenticated llama.cpp server to the public internet. The laptop must remain on during fallback use.
5. This release does not include MFA for password accounts, verified-email/password-reset workflows, a full WAF, strict script nonces, automatic secret rotation, comprehensive scheduled retention or independent penetration testing. Prefer Google login with the account's own MFA for personal demonstrations.
6. Free tiers may sleep, throttle, pause databases or change policies. Maintain local startup and portable database/model backups. Neither low cost nor encryption guarantees availability.

Tests cover JWT required claims/signatures, cookie flags, replayed refresh rejection, login budgets, account isolation, reviewed maps/expiry, permissions and duplicate approvals. External writes are provider-mocked in tests; real user consent and a controlled end-to-end check are still needed. Use synthetic examples in interviews.

## 12. Button-to-endpoint and function map

All backend paths below start with `/api`.

| UI action | Endpoint | Implementation / storage |
|---|---|---|
| Model list/test/save | `GET /settings/llm/catalogue`, `POST /settings/llm/test-selection`, `PUT /settings/llm/preference` | `routers/settings.py`, `services/llm.py`; tested config + per-user `AppSetting` |
| Create/rename/remove collection | `/collections`, `/collections/{id}` | `routers/documents.py`, `services/collections.py`; `Collection`, `CollectionDocument` |
| Upload/import/index | `/documents/upload`, `/drive/import`, `/documents/{id}/index` | parse/OCR → original text + preview → chunk/embedding tables; own-user checks |
| Review private fields | `POST /documents/{id}/approve` | exact source-span validation; encrypted mapping on `Document` |
| Ask/continue/delete chat | `POST /agents/ask`, `GET /conversations`, `GET/DELETE /conversations/{id}` | `routers/assistant.py`; shared bounded planner; mode and document scope fixed per conversation |
| View available tools | `GET /agents/tools?workspace=assistant|resume|privacy` | `AvailableTools.tsx` → `routers/assistant.py:planner_functions()`; signed-in user only, current connection grants, no provider calls or private credentials in the response |
| Saved full Lab demos | `GET /privacy/replays`, `GET/DELETE /privacy/replays/{id}` | `routers/lab.py`, `services/privacy_replays.py`; user-scoped `PrivacyReplay`; created server-side only from a reviewed completed ask with the explicit save flag |
| Save/open/continue chats | `GET/POST /demos`, `GET/DELETE /demos/{id}`, `POST /demos/{id}/unsave`, `POST /agents/ask` | `ChatHistory.tsx` → normal Assistant/Resume composer → `routers/demos.py` / `routers/assistant.py` → `services/demo_library.py` → encrypted `KeptDemo`; opening is inert, new replies auto-save |
| Mask input | `POST /privacy/preview`, `POST /privacy/review` | `routers/lab.py` → `services/masking.py` → Qwen → alignment + narrow missed-name guard → encrypted `MaskingPreview`; correction repeats checks |
| Masker source/check | `GET /privacy/sources`; `POST /privacy/preview` with `source: auto/modal/laptop` | `MaskerSourceControl` → `routers/lab.py` → `services/masking.py`; authenticated health check, separate cloud/local SQL quotas |
| Technology map / expand flows | `/technology` page | `lib/technology.ts`, `ArchitectureFlows.tsx`; nine expandable diagrams, no inference from diagram controls |
| Technology map / Single or Agentic button | `GET/PUT /api/agents/flow` | `AgentFlowControl.tsx` → `routers/assistant.py:selected_flow()` → owned `AppSetting`; next Assistant/Lab request selects `services/agent_runtime.py` mode |
| Resume upload/save/list | `POST /resume/upload`, `POST /resume/save`, `GET /resume/versions` | `parse_upload()` / `latex_to_text()` → bounded owned `ResumeVersion`; manual save activates and mirrors `UserProfile` |
| Review/activate/delete version | `GET /resume/versions/{id}`, `POST /resume/versions/{id}/activate`, `DELETE /resume/versions/{id}` | Owner filters; opening is read-only; activation is explicit; active/last version protected from deletion |
| Resume preview/export | `GET /resume/download?fmt=pdf|tex|txt&version_id=...` | Original PDF; local isolated TeX PDF when available, otherwise labelled ReportLab preview; raw source export |
| Resume AI draft | `POST /agents/ask` with `agent: resume_tailor` | Focused tool loop → `resume_editor.extract_draft()` → inactive proposal ID, reviewed before activation |
| Connected-service status/grant | `/connectors/status`, `/connectors/google/{service}/connect` | `routers/connectors.py`, existing Google callback, encrypted delegated tokens |
| Choose permitted Google file | `/drive/picker-token` then official Picker | `drive.file`; Docs/Sheets APIs operate only on app-accessible files |
| Contact suggestions | `GET /contacts/search?q=...` | Google People API, actual authorized contacts; no invented directory |
| GitHub connect/choose repos | `/github/connect`, `/github/callback`, `/github/repositories` | OAuth state + encrypted token + enabled repository list |
| Read/prepare an external action | tool call inside `/agents/ask` | `services/connector_tools.py` → `services/connectors.py` |
| Review/approve/dismiss | `/actions/{id}`, `POST /actions/{id}/approve`, `DELETE /actions/{id}` | immutable encrypted proposal, owner/expiry/account/CAS checks |
| Calendar/notifications | `/calendar/events`, `/notifications` | dedicated app-created calendar; alerts refresh while app active |
| Dashboard/insights | `/workspace/summary`, `/analytics/dashboard`, `/analytics/export` | user-scoped SQL, real cached jobs, normalized role filters |
| Profile memory | `/memory` | explicit user-owned notes; collapsed Profile section |
| Feedback/activity | `/feedback`, `/logs` | evaluation ratings and minimized traces; no automatic training |
| External MCP search | `/mcp` | `mcp_server.py`: reviewed document search and public job search |

FastAPI **APIRouter** organizes endpoints. **Pydantic** validates request bodies. **Depends** injects verified identity and SQLAlchemy **Session**. ORM classes map Python objects to SQL tables. HTTPX calls fixed provider endpoints; the MCP SDK handles MCP sessions.

### Trace these four actions in the code

1. **Upload inside a collection:** `FilePicker` → Documents `upload()` → `uploadFile()` → Next `/api` proxy → FastAPI `documents.upload()` → `parse_upload()` or `extract_image_text()` → `add_document()` + `attach_document()`. The UI then posts `/documents/{id}/index` → `rag.index_document()` → `chunk_text()` + `embed()` → `DocumentChunk` rows.
2. **Choose/Test a model:** `ModelBrowser.testAndUse()` → `/settings/llm/test-selection` → provider catalogue check + `llm.test_configuration()` (chat and forced tool probe) → `LLMConfiguration` + personal `AppSetting`. `assistant.ask()` reads that preference. `llm.chat()` uses a tested fallback if needed; `remember_used_config()` saves a successful fallback.
3. **Ask with a collection:** `AssistantWorkspace.send()` → `api.ask()` → `/agents/ask` → `document_scope()` → `llm.chat()` → returned `search_documents` request → `run_tool()` → `rag.retrieve()` → cited evidence → LLM answer → authenticated UI. Protected mode renders reviewed aliases before the evidence crosses the reasoning boundary.
4. **Approve a write:** a `propose_*` tool calls `connectors.propose()` and returns an ID → React `ActionReview` fetches `/actions/{id}` → user reviews → `/actions/{id}/approve` → `execute_proposal()` claims the proposal once, checks account/revision/permissions and invokes the real Google/GitHub operation. The proposal itself is not proof that the action ran.

The current Modal deployment in `model-deployment-check/modal_service.py` uses CPU (2 cores / 8 GiB), a model volume, no minimum warm containers and an authenticated HTTP bridge. Its 4B inference/cold-start latency is real; the UI does not pretend a spinner means each internal tool phase is streaming.

## 13. Login, refresh tokens and browser state

There are two independent token systems. **Our app tokens** authenticate PersonalPilot; **Google tokens** authorize a Google service. Refreshing one does not refresh the other.

```mermaid
sequenceDiagram
  participant B as Browser / api.ts
  participant N as Next.js proxy
  participant P as FastAPI
  participant D as PostgreSQL
  B->>N: POST /api/auth/login (credentials)
  N->>P: Forward request
  P->>D: Read user; compare password hash
  P->>D: Store hash of new opaque refresh token
  P-->>B: HttpOnly access and refresh cookies
  B->>N: Protected API request with cookies
  N->>P: Forward cookies
  P->>P: Verify JWT signature and required claims
  P->>D: Check current active user and ownership
  P-->>B: Scoped result
  Note over B,P: After access expiry, a protected request can return 401
  B->>P: POST /api/auth/refresh through proxy (one shared promise)
  P->>D: Atomically consume old refresh hash; store replacement
  P-->>B: New access and refresh cookies
  B->>P: Retry original request once
```

| Item | Where and lifetime | Why / limitation |
|---|---|---|
| Access JWT | HttpOnly cookie; default 15 minutes | HS256 signature and claims are verified by FastAPI. JWT payload is signed, not encrypted; it contains identity/role metadata, not provider secrets. |
| App refresh token | HttpOnly cookie; default 7 days; only its SHA-256 hash is in SQL | Rotates on use. A conditional SQL update prevents two requests using one token successfully. Logout revokes refresh; an existing access JWT may remain valid until expiry. |
| Provider access/refresh tokens | Encrypted SQL credentials, scoped to user and service | Python refreshes a Google token when needed. Consent revocation/expiry needs reconnect; being logged into PersonalPilot alone is insufficient. |
| Verified UI identity | Browser memory in `session.ts`; reuse for 60 seconds | Avoids a blocking session screen on every route. Concurrent checks share a promise; stale identity can remain visible while rechecking. Backend authorization always runs. |
| Refresh concurrency | One in-flight promise in `api.ts` | Simultaneous 401s share one rotation and retry once. Login/signup/refresh/logout are excluded from refresh retry to avoid loops or hiding bad passwords. |
| Workspace UI state | Browser memory keyed by account epoch and Standard/private mode | Pending work/review survives in-app navigation. Logout or account switching clears it; old async results cannot repopulate a new session. Reload/closing loses in-flight state. |
| Chat and replay history | Standard SQL chat: rolling 30 days. Live protected execution: 20 minutes. Optional full `PrivacyReplay`: fixed 30 days. | Assistant and Lab histories are separate. Saved demos reopen the original, masking, tool-call and restored stages without inference; old unsnapshotted runs cannot acquire missing details retroactively. |

Tokens and alias maps are not stored in localStorage. HttpOnly means JavaScript cannot read a cookie; Secure means it is sent over HTTPS; SameSite=Lax reduces cross-site sending. These flags complement origin checks and ownership validation, not replace them. `getServerSessionSnapshot()` returns empty state so server rendering never shares one user's cached identity with another request.

A network/5xx refresh failure reports temporary unavailability rather than treating it as proof of logout. A confirmed authentication failure clears the UI identity. The browser can cache static code/assets normally, but private API responses use `Cache-Control: no-store`.


## 14. Deployment, local startup and recovery

### Private configuration

`deployment/.env` holds database credentials, stable JWT/encryption/setup secrets, model credentials and scoped laptop pairing keys. `backend/.env` is the ignored local configuration. Examples contain no credentials. Keep the encryption key stable or existing encrypted connections/mappings will become unreadable.

The root website opens sign-in; public signup creates normal users. For the first owner, open `/setup` with `ADMIN_SETUP_TOKEN` from the private file. A new owner password needs 12+ characters. If you already signed up, supply that account’s current password to upgrade it. Existing workspace owners cannot be replaced through setup. Registration is enabled by default and the owner can close it in Settings.

### Repeat a web deployment

Use Node 22+ and Python 3.12. Normal deployment is a tested commit pushed to `main`, once the Git connections above are enabled. Changes to the private Modal masking deployment are separate; a web push does not redeploy Qwen.

For CLI recovery after project root directories are set, run commands from the repository root with the intended linked project. `VERCEL_ORG_ID` and `VERCEL_PROJECT_ID` must identify that Vercel project; `vercel link --project <name>` is another way to select it. Then run `npx vercel deploy --prod --yes`. Do not deploy from `frontend/` or `backend/` while Vercel also appends that configured root directory.

For a new account, connect the repository, set each root directory and branch, configure server-only production environment values from `deployment/.env.example`, and update the API/frontend URLs and Google callback. `deployment/set_vercel_env.py` is a helper for the original CLI-linked working copy; review its project paths and URLs before using it after a migration. Keep the existing database and encryption keys when retaining user data.

Local preparation remains available with `python scripts/prepare_embeddings.py` and `python scripts/prepare_ocr_assets.py` after installing `backend/requirements-dev.txt`.

`backend/embedding_assets` is generated, not committed. It contains only allowlisted public model artifacts. The cloud bundle includes it so requests do not depend on runtime model downloads. The Python backend rejects ephemeral SQLite in production.
`backend/ocr_assets` similarly contains three public PP-OCRv4 ONNX files (about 12.4 MiB), verified against RapidOCR's pinned checksum catalogue. They provide CPU image-to-text extraction without sending user images to an inference provider. Prepare them before a cloud deployment; a local Docker backend can download/cache the same public weights under its writable data directory on first use.
The Vercel upload uses lossless `.xz` archives and excludes duplicate uncompressed weights. BGE's 384-dimensional ONNX runtime loads its verified archive into memory to avoid Vercel's temporary-disk limit. OCR expands only its small weights into the instance cache. This packaging stays within the current function-size limit; it does not change model weights. The migration check compared 16 passage/query outputs with the previous FastEmbed adapter and found zero numerical difference.

### Local start and hosted model fallback

```powershell
.\start-personalpilot.bat
.\start-personalpilot.bat -Cpu
.\start-personalpilot.bat -NoTunnel
.\start-personalpilot.bat -Stop
.\start-masker.bat
.\start-masker.bat -Cpu
.\start-masker.bat -Stop
```

The launcher prepares private local configuration. Model-only GPU mode runs on Windows without requiring Docker. Full local mode or CPU mode starts Docker Desktop if needed; the website/API run in containers, and CPU mode uses a container model bridge. A one-time container copies and verifies the GGUF into a Linux Docker volume for CPU mode. The official Cloudflare client is downloaded with its published SHA256 check. Its current tunnel URL is registered using a scoped HMAC key.

Only the token-protected model bridge is tunneled. Local ports bind to loopback. Registration can update only the approved HTTPS model-tunnel origin. Privacy Lab has Auto / Modal / Local source buttons for every signed-in user. Auto tries Modal then the enabled laptop on provider failure; Modal calls cloud only; Local calls the paired model directly without spending Modal credit or cloud-preview quota. On the fully local backend, Auto uses its local model. An exhausted cloud quota stops Auto before inference; select Local to use the separate local budget. Only the owner or signed registration configures the endpoint; users cannot submit arbitrary URLs/tokens. Switching the source applies to the next masking preview, not an existing reviewed map.

Keep the laptop awake, online and running the model bridge and tunnel for fallback. Signed-in users anywhere can use that registered model through the hosted backend; they do not need the laptop's Wi-Fi network. Docker is needed only for the full local app or CPU mode. The deployed website/API do not need their localhost copies running. Local containers use the `personalpilot-local` Compose project and start only when requested; restarting Docker does not automatically start them. If the whole hosted API is unavailable, use the complete localhost website. Local SQLite and cloud PostgreSQL contain separate data; local changes are not automatically synchronized. Reasoning-provider and Google operations still require internet.

### How the laptop tunnel is created and maintained

**Tool:** official `cloudflared.exe`, using a **Cloudflare Quick Tunnel**. This is not SSH, a permanent reverse-proxy hostname, or a tunnel to the entire laptop. The deployed API cannot call your laptop's `localhost` directly.

1. Double-click `start-masker.bat` (or run it in PowerShell). `scripts/start-local.ps1` prepares ignored configuration through `scripts/configure_local.py`. It starts Docker Desktop hidden only when full local or CPU mode requires it.
2. In CPU mode Compose starts only `model-weights` and `mask-bridge` for the model-only launcher. GPU mode starts the native Windows bridge instead. The verified private GGUF is copied once into the existing Docker volume for CPU inference; the bearer-protected bridge binds laptop port `127.0.0.1:8011`. Full mode also starts frontend/backend at 3000/8000. No public llama.cpp server is exposed.
3. After loopback health passes, `scripts/connect-local-masker.ps1` downloads the official Windows tunnel client if missing and verifies its SHA256. It starts a hidden process equivalent to `cloudflared tunnel --url http://127.0.0.1:8011 --no-autoupdate --logfile <local log>`.
4. Cloudflare supplies a temporary `https://...trycloudflare.com` origin, read from `deployment/local-tools/tunnel.log`. The PID is kept in `tunnel.pid`. Reuse requires the matching project process and verified public reachability. The laptop probes public health; if its DNS is slow, the deployed backend can still verify the bearer-authenticated bridge during signed registration. That server-side check is authoritative and always required before saving the URL. A running process alone does not prove that its Cloudflare tunnel still exists. A stale tunnel is replaced automatically, with up to two fresh-tunnel attempts. Recreating the tunnel may change its URL; signed registration updates the backend automatically without editing Vercel environment variables or redeploying. Health probes reject redirects so bearer credentials are never forwarded elsewhere. Log parsing tolerates a newly created empty file, and cleanup briefly waits for Windows to release the stopped process's log handle.
5. `scripts/register_laptop.py` posts to deployed `/api/model-bridge/register`. It signs `timestamp + newline + URL` with `LOCAL_PAIRING_KEY` using HMAC-SHA256. The backend checks the signature within 120 seconds, permits only an HTTPS `*.trycloudflare.com` root origin and probes its `/health` with the separate `LOCAL_MASKER_TOKEN` before saving it. The token is encrypted in SQL. Keys stay in ignored `.env` files, never browser code or Git. Pairing setup must match the deployed keys; generating new laptop keys alone does not grant access.
6. In Privacy Lab choose Local, then Check connection. The browser calls our backend, which calls the registered bridge with its bearer token. Only the model endpoint is tunneled; the ordinary website, API and database remain hosted. No router port-forwarding or SSH account is required. Requests terminate TLS at Cloudflare, which is part of the trusted transport path; this is not an end-to-end encrypted channel that excludes the tunnel provider.

```mermaid
sequenceDiagram
    participant S as BAT / PowerShell launcher
    participant T as Cloudflare Quick Tunnel
    participant B as Hosted FastAPI
    participant L as Authenticated laptop bridge
    S->>L: Start model bridge on loopback 8011
    S->>T: Start cloudflared outbound tunnel
    T-->>S: Temporary HTTPS origin
    S->>B: HMAC-signed URL registration
    B->>T: GET /health with bridge bearer token
    T->>L: Forward authenticated probe
    B->>B: Save validated origin and encrypted token
    Note over S,L: Laptop must stay awake and online
    B->>T: POST /mask when Local selected
    T->>L: Forward request to local model
    L-->>B: Masked text and compute metadata through tunnel
```

**Source status:** Check connection verifies bridge authentication and presence of weights, not model quality or a successful inference. Modal is checked on a real request; the UI does not claim it is online from configuration alone. With `-Cpu`, the model runs CPU-only. With `-Gpu`, the bridge uses `MaskingRuntime.compute_info()` after inference: it matches the live llama PID to the NVIDIA compute-process list and GPU UUID/name. Linux uses per-process VRAM from `nvidia-smi`; Windows WDDM reports that field as N/A, so the same PID must additionally have more than 256 MiB of dedicated GPU memory in Windows performance counters. Without that evidence the tag says GPU use unverified. Model stdout/stderr are discarded; input is not logged to obtain hardware metadata. Health exposes the last completed compute timestamp, not a claim that the per-request model remains loaded. Each `/mask` starts llama.cpp, runs one bounded request, then closes it; only one inference is accepted at a time.

**Recovery and permanence:** if the laptop sleeps, loses internet or the bridge/cloudflared stops, Local requests fail safely. Start the BAT again: it verifies reuse or replaces a stale tunnel and registers the current URL, then use Check connection in the app. Invalid pairing credentials stop retries and request a configuration check. If network recovery still fails, the launcher distinguishes a running local bridge from unavailable online pairing instead of reporting a GPU startup failure. An old saved URL is not a permanent address. A stable hostname would require a separately configured named tunnel/domain; that is not configured here. `start-masker.bat -Stop` stops model/tunnel only; `start-personalpilot.bat -Stop` stops the complete local stack. Both keep volumes. The model is shared by the two launch modes, so stopping the model also stops local-app masking. The web page cannot start a BAT or wake a sleeping laptop.

**Verified local GPU setup:** the RTX 3060 Laptop GPU has 6 GiB VRAM and Windows driver 566.07. The stock CUDA 12.8 Docker model image did not initialize CUDA on this driver, so the Windows launcher uses the official **llama.cpp Windows CUDA 12.4** build instead. `scripts/native_masker.py --prepare` resolves the official release/nightly marker, downloads both binary/runtime assets, checks their published SHA256 values, rejects unsafe archive paths and validates CUDA device discovery. Download archives are verified in memory; no duplicate ZIP copies are kept. The verified binaries live in ignored `deployment/local-tools/llama-cuda12.4/`. Driver settings were not changed.

`start-masker.bat -Gpu` starts the hidden native Python bridge on Windows loopback 8011, then registers the same authenticated tunnel. `start-personalpilot.bat -Gpu` also starts the Docker website/backend. Docker FastAPI reaches that loopback bridge through `host.docker.internal:8011`; this route was checked. A compatible NVIDIA driver is detected automatically (CUDA 12.4 minimum 551.61 on Windows); `-Cpu` explicitly chooses the Docker CPU bridge instead. Only one bridge owns port 8011. The launcher stops the opposite model mode and records only its own helper PID; stopping it checks process identity and closes its own model child. The optional `compose.gpu.yaml` is a manual Docker GPU alternative for compatible drivers, not the Windows BAT's default GPU path.

A real short synthetic contact request returned two correct aliases on RTX 3060 in **9.09 seconds** locally, with verified GPU metadata. A separate model-load check matched the model PID to the NVIDIA GPU and **3,106,861,056 bytes** of dedicated GPU memory. These are specific checks, not an average, accuracy benchmark or guarantee for long passages. The 1,800-character input bound, source-alignment guard, review, separate local quota and 20-minute execution expiry still apply. In the UI **Local** corresponds to API source `laptop` for backward compatibility; the hardware badge is **Local · RTX 3060**, **Local CPU**, or unverified as appropriate.

```mermaid
flowchart LR
    Hosted[Hosted PersonalPilot] --> Tunnel[Authenticated Cloudflare tunnel]
    LocalUI[Local Next.js in Docker :3000] --> LocalAPI[Local FastAPI in Docker :8000]
    LocalAPI -->|host.docker.internal:8011| Bridge[Windows FastAPI bridge on loopback :8011]
    Tunnel --> Bridge
    Bridge --> Runtime[llama.cpp CUDA 12.4 on RTX 3060]
    Runtime --> Weights[Original private GGUF file]
```


Stopping does not delete volumes. Old legacy application containers were stopped without deleting their saved data. Nothing invokes a Docker-wide prune.

### Free-tier expectations (official plan pages checked 15 December 2026)

The current editing/diagram update adds **no paid service, model runtime or dependency**. Expanding Technology Map diagrams and editing/exporting source locally in the browser do not invoke an LLM or Qwen. Resume PDF/LaTeX conversion through chat **does** spend reasoning-provider tokens; it does not call Qwen. Resume saves/downloads use Vercel/SQL/transfer, and every deployment consumes build resources. The existing notification poll also consumes requests while the page is visible. None of these features reserves a free allowance or prevents all account-wide overages.

| Service | Published limits relevant here | Actual account evidence / constraint |
|---|---|---|
| Supabase Free | 500 MB database/project, 1 GB file storage, 5 GB egress; may pause after one inactive week | Read-only SQL measured 15.85 MiB (about 16.6 MB) database usage before this release: roughly 3% used, about 483 MB nominal headroom. Database includes indexes/overhead, not just files. App data uses SQL; the separate Storage allowance is not extra database capacity. |
| Vercel Hobby | 4 active CPU-hours, 360 GB-hours provisioned memory, 1,000,000 function invocations and 100 GB fast data transfer in the plan table | CLI billing check for this Hobby team (rolling 30 days) reported 0.195/4 CPU-hours (4.88%), 5.20/360 GB-hours memory (1.45%), 3,816/1,000,000 function calls and 0.047/100 GB transfer. These are account totals, not a per-project reservation. Frontend/proxy and backend both consume usage. The Python bundle is already close to 500 MB; avoid heavy dependencies. Functions are configured for at most 300 seconds. Personal/non-commercial plan rules and all other limits still apply. |
| Modal | Published Starter plan advertises $30/month **compute** allowance; this does not establish this account's entitlement and does not cover every product | Earlier no-card account evidence showed $1 included credit and rejected a T4 without a payment method. Current remaining credit/renewal was not re-verified. CPU service is 2 cores/8 GiB with no minimum containers and a 2-second scale-down window; a small bridge is metered too. |
| Fireworks/OpenAI | Provider-specific model/token pricing and any temporary credits | The app's dropdown does not make every model free. Test and reasoning calls consume provider usage. Credits, expiry and remaining balance need the provider dashboard. |

Sources: [Supabase pricing](https://supabase.com/pricing), [Vercel Hobby](https://vercel.com/docs/plans/hobby), [Modal pricing](https://modal.com/pricing). Published plan figures are not a promise of account credits or three years of free service. Inspect each dashboard before an interview; do not infer remaining allowance from these limits.

Earlier real masking requests took roughly 41–57 seconds including startup; this is a small sample, not a benchmark average. Lab shows measured request duration. CPU inference, model loading and cold-start queues affect latency. A sleeping zero-container deployment has no running-container compute charge; cold start, active work and the idle window are billable. Storage/transfer and separate Modal Model APIs can have their own charges, so scaling to zero is not a universal zero-bill guarantee. Do not promise credit rollover or replenishment without the account's terms.

Application budgets additionally bound previews, reasoning, tests and OCR in SQL; document/upload/chunk limits prevent unbounded personal indexing. These app limits do not reserve provider capacity. Old traces/feedback and usage counters still need periodic retention review; there is no comprehensive scheduled cleanup worker.

Resume storage is bounded to 30 versions/account with 3 MB/file uploads. Thirty maximum-size original uploads alone could approach 90 MB before text/index/encryption overhead, so even this cap is not a global 500 MB database guarantee across users. Delete unused inactive versions and expired archives, inspect actual account dashboards, and keep backups. The previously measured balances above are dated snapshots; this release did not re-check current credits. Free tiers can throttle, sleep or pause, and their policies can change.

Keep an encrypted/private PostgreSQL export, the GGUF, source, tested dependency versions and encryption keys. On a provider change: restore PostgreSQL elsewhere, redeploy the portable FastAPI/Docker app, update the frontend backend URL and re-test OAuth. Moving Modal accounts also requires transferring the weight volume/credentials and updating the masker URL/token; credits do not transfer.

### Application budgets are different from provider credits

`core/usage.py` keeps persistent daily counters in `UsageBucket`, incremented conditionally in SQL. `feature_limit()` gives ordinary users and the owner **50/day** for the main feature buckets. Existing usage is preserved when a limit increases; counters are not reset.

| Daily category | Normal account | Owner |
|---|---:|---:|
| Reasoning asks, shared across Assistant / Resume / Privacy Lab | 50 | 50 |
| Cloud masking previews | 50 | 50 |
| Local masking previews, separate from cloud | 50 | 100 |
| Approved external actions, including Gmail sends | 50 | 50 |
| Model tests | 50 | 50 |
| Image OCR | 50 | 50 |
| Local LaTeX render attempts | 50 | 50 |
| Legacy protected workflow / contact demo, each separate | 50 | 50 |
| Contact lookups | 100 | 100 |
| Model catalogue refreshes | 50 | 50 |
| Masker connection checks | 120 | 120 |
| Resume renderer health checks | 120 | 120 |

These are daily operation counts, not conversation length. Chat context remains six previous question–answer pairs and saved history twelve. Privacy Lab reviewed runs remain independent. Login protections, write approvals and per-request bounds remain in place. Auto cloud failure followed by local fallback consumes an attempt in both buckets; Local selection consumes only local. Fully local Auto also consumes only local. `GET /privacy/sources` has a separate 120 checks/day/account limit, needs login and never triggers inference. These are personal-app safeguards, not provider allowances. They reset at **00:00 UTC**, which is **05:30 India time**. Other categories such as reasoning, model tests and OCR have their own limits in their calling routers. The UI's “budget used” error is an **app HTTP 429**, not proof that Modal has no money.

Preview reservation happens before the model request, so an attempt that calls Qwen and then fails alignment/coverage review still counts. A request rejected because the counter is already full never reaches Modal. A remaining `$0.95` provider balance does not override the app counter. Conversely, an available app quota does not prove provider credit is available. These limits protect a small shared deployment; do not describe the whole hosted service as unlimited.

**Manual tunnel pairing:** the BAT prints its current or fixed model URL. In Technology Map, the owner/designated operator can expand **Local model connection**, paste that URL, then choose **Check and connect**. `GET /api/model-bridge/manual` exposes the control only to authorized accounts; `PUT` verifies the strict HTTPS Cloudflare/ngrok origin and bearer-authenticated `/health` before saving. The token stays on the backend and is encrypted in SQL. A separate `AppSetting("local-masker-operator")` binds the designated operator by user ID without granting the superadmin role. This changes the shared Local model for the application; ordinary accounts cannot replace it. Checks use no model inference and have a separate 50/day allowance. Success enables Local in Privacy Lab after a connection refresh; no Vercel environment edit/redeploy is needed for a URL update.

Pasting helps automatic registration failures; it cannot repair a hostname missing from public DNS, a stopped tunnel, or the wrong bridge token. The API explains DNS/connect/timeout/auth/unready errors and preserves the previous setting on failure. Quick Tunnel addresses can change and have no uptime guarantee.

**Fixed ngrok address:** the launcher now prefers ngrok when its private token is configured, otherwise Cloudflare. `connect-ngrok-masker.ps1` starts or reuses the account-assigned HTTPS address and registers it through the same HMAC and authenticated health check. The backend accepts only supported HTTPS ngrok/Cloudflare origins; redirects never receive credentials. The free ngrok address stays the same after agent restarts. The current free plan includes one assigned dev domain, 1 GB outgoing traffic/month and 20,000 HTTP requests/month, with no fixed agent-session timeout. [Official limits](https://ngrok.com/docs/pricing-limits/free-plan-limits).

The official Windows ngrok executable is signature-verified before launch. Its authtoken is imported once from `%LOCALAPPDATA%/PersonalPilot/ngrok-token.txt`, encrypted with Windows user/machine-bound DPAPI in `ngrok-token.dpapi`, then cleared from the staging file. It stays outside Git and the synced project. The child process receives it through its environment, not command-line arguments or plaintext configuration. Traffic inspection is disabled; the dedicated local agent API binds to loopback port 4041.

**Start/stop:** `start-masker.bat` starts the local bridge and tunnel in the background; `stop-masker.bat` stops only this project's native bridge, verified llama.cpp child and tunnel, plus its CPU bridge if present. Process ownership checks protect other projects. The stop control leaves the local website/API containers and NutriGuard alone. Closing a completed launcher window keeps background services running. After shutdown/sleep, start the BAT again to reconnect the same assigned ngrok address. Local-only never silently switches to Modal.

Use `start-personalpilot.bat` for all localhost services, or `start-masker.bat` for the model/tunnel only. Both call `scripts/start-local.ps1`; the second supplies `-MaskerOnly`. These are the two startup BAT launchers; `stop-masker.bat` is the dedicated model/tunnel stop control; the duplicate CareerLens shortcut was removed locally and is absent from Git/build inputs. Docker containers now use the `personalpilot-local` project. On the original laptop, `PERSONALPILOT_WORKSPACE_VOLUME` and `PERSONALPILOT_MODEL_VOLUME` in ignored `deployment/.env` reuse the existing SQLite and model volumes under their historical storage names, with `PERSONALPILOT_EXTERNAL_VOLUMES=true`, avoiding an empty database and a second multi-GB model copy. Fresh installations use PersonalPilot volume names. Removing containers with `compose down` keeps volumes; never use `down -v` for routine stopping. Cloud API hostnames retain their established names to preserve saved credentials/OAuth. The separately preserved Electron application is not part of this Compose project.


## 15. Connect your own Google and GitHub accounts

Follow this order: the owner registers the application once, saves server-only credentials, then each user authorizes their own services. One Google registration and one GitHub registration can serve multiple users; users do not create their own OAuth applications. Each user's tokens, files and repository selection remain account-scoped. Google and GitHub registrations are separate. Google and GitHub are registered for this deployment. A fresh deployment still needs its own server-side setup before users can connect. These are account permissions, not extra microservices. Keep credentials out of source and chat.

### Step 1: Google app setup (owner, already registered)

The existing Google project is **`data-engineering-careerlens`**, number **`1071492276624`**; its retained name is not the displayed application name. Open [Google Cloud credentials](https://console.cloud.google.com/apis/credentials?project=1071492276624) and select its existing Web application OAuth client. The client ID identifies PersonalPilot; the secret is used only by the backend. The consent screen is the registration users see when approving access. Keep the existing registration rather than making one per user.

1. Enable Google Drive API, Google Docs API, Google Sheets API, Gmail API, People API, Google Calendar API and Google Picker API in that project's API library.
   OAuth registration and API activation are separate steps. The owner enabled the previously disabled Drive, Docs, Sheets, People and Calendar APIs on 16 December, then real read/write retests passed. Gmail read/send had already passed. No billing upgrade or broader OAuth data scope was added.
2. Add the exact origins and callbacks in the table below. Keep the old `https://careerlens-workspace-hv.vercel.app` origin and its `/api/drive/callback` entry while the legacy link is supported. Add the new website to the Picker key's allowed HTTP referrers too.
3. Configure the consent screen and add intended users while the app is in Testing. Public sensitive/restricted scopes can require Google verification. Testing-mode refresh tokens for these scopes commonly expire after seven days; this is not a permanent unattended deployment guarantee.
4. Save the client ID/secret in the owner account's Integrations → Advanced settings. On the website each user chooses the required cards. Connect Gmail requests its three scopes together; Drive and Calendar remain separate. Google identity login alone does not grant service access.

| Environment | Authorized JavaScript origin | Authorized redirect URI |
|---|---|---|
| Hosted | `https://personalpilot-hv.vercel.app` | `https://personalpilot-hv.vercel.app/api/drive/callback` |
| Full localhost | `http://localhost:3000` | `http://localhost:3000/api/drive/callback` |

Callbacks use the website origin, including its exact scheme/hostname/port, rather than the API or masking-model port. Renaming Docker does not change them. After changing Google Cloud configuration, start a fresh sign-in from the website; an earlier state can expire. Multiple users can authorize the same registered application, but Testing-mode users must be added to the Google test-user list and all account/provider limits still apply.

| Card / feature | Delegated scope |
|---|---|
| Drive, Docs, Sheets and Picker | `https://www.googleapis.com/auth/drive.file` |
| Inbox suggestions | `https://www.googleapis.com/auth/gmail.readonly` |
| Reviewed email sending | `https://www.googleapis.com/auth/gmail.send` |
| Real contact lookup | `https://www.googleapis.com/auth/contacts.readonly` |
| Dedicated app-created Calendar | `https://www.googleapis.com/auth/calendar.app.created` |

Drive uses per-file access: select up to 30 existing files at once through Picker, or use an app-created file. Documents imports/indexes every selection into the open collection; partial errors keep completed imports. An account change stops further batch requests. Integrations grants selected-file access without importing, then offers an Assistant link. Selecting files grants provider access; it does not approve their private data for protected RAG. The grant is reused for later questions; selecting every time is unnecessary. GitHub instead uses selected repositories, and permitted files inside them are available without per-file Picker selection. A Drive URL alone does not authorize access to the entire Drive.

Google Picker is the browser file selector, not the backend Drive-list API. It requires its own browser API key, restricted to **Google Picker API**, with website referrers `https://personalpilot-hv.vercel.app/*` and `http://localhost:3000/*`, plus project number `1071492276624`. The key identifies the app; the user's separate OAuth token controls file access. The key/project number are configured privately in server settings and ignored local env files. No service account is needed.

`drivePicker.ts` sets `window.location.origin` explicitly. The frontend uses `Referrer-Policy: strict-origin-when-cross-origin`: Google can validate the allowed website origin without receiving the app's path/query. The previous `same-origin` policy withheld that cross-site referrer and could trigger the observed invalid developer-key popup. Keep the key restricted; after a deployment, hard-refresh the page before retesting. Local containers need restarting after private environment changes.

Test real operations with a disposable Doc, spreadsheet range, event and an email to your own address. Review each exact proposal first. Do not send to other people merely to test integration wiring.

### Enable the Google APIs before testing their tools

For a fresh deployment, sign into the Google Cloud account that owns project `1071492276624` and enable the APIs below. They are enabled for the current project and passed the latest service retests. Existing saved OAuth grants do not activate APIs. These are the existing integration services; this step does not add billing or new OAuth scopes.

| API | Owner setup page |
|---|---|
| Drive | [Enable Google Drive API](https://console.cloud.google.com/apis/library/drive.googleapis.com?project=1071492276624) |
| Docs | [Enable Google Docs API](https://console.cloud.google.com/apis/library/docs.googleapis.com?project=1071492276624) |
| Sheets | [Enable Google Sheets API](https://console.cloud.google.com/apis/library/sheets.googleapis.com?project=1071492276624) |
| Contacts | [Enable People API](https://console.cloud.google.com/apis/library/people.googleapis.com?project=1071492276624) |
| Calendar | [Enable Google Calendar API](https://console.cloud.google.com/apis/library/calendar-json.googleapis.com?project=1071492276624) |

After activation propagates, test only a disposable document/spreadsheet/event first. Never approve an action whose exact target/content is unclear. Google Picker must also be enabled with the website's referrer restriction; its interactive selection is a separate browser check.

### Step 2: GitHub app setup (owner, once)

Registration account chosen by the project owner: the GitHub account using **juliprema00@gmail.com**. The user completed registration and supplied its client credentials privately; the GitHub username/application-settings URL can be recorded here when confirmed. This account owns the OAuth app; it does not need to own the PersonalPilot source repository. Future credential changes are made under that account's Settings → Developer settings → OAuth Apps, then saved in PersonalPilot's owner settings or server-only environment configuration. Never record the client secret in this guide.

1. Use the existing GitHub owner account; a dummy account is unnecessary. Open [New GitHub OAuth App](https://github.com/settings/applications/new) (Settings → Developer settings → OAuth Apps). Enter application name `PersonalPilot`, homepage `https://personalpilot-hv.vercel.app`, and callback `https://personalpilot-hv.vercel.app/api/github/callback`.
2. Register the app, generate its client secret, and save Client ID + Client secret in the PersonalPilot owner's Integrations → Advanced settings → GitHub sign-in setup. The secret stays encrypted server-side. Environment variables `GITHUB_CLIENT_ID` / `GITHUB_CLIENT_SECRET` are also supported. This one registration enables the production app for all users; each user does not register another app. GitHub and Google email addresses do not need to match for a service connection.
3. Each user connects their GitHub account, then enables up to 20 repositories. The OAuth `repo` grant can include private repositories; the assistant additionally enforces the user's enabled list.
4. Use a disposable repository to verify read/search, a reviewed README change, new branch and draft PR. GitHub hosted MCP is `https://api.githubcopilot.com/mcp/`; its currently available tools are checked at runtime. Provider availability is not guaranteed forever.
5. Private repository search remains bounded. Editing credentials and `.github` workflows is excluded from the file-edit proposal tool. No arbitrary generated code runs in production FastAPI.

The current GitHub registration form supports multiple redirect URIs. Add `http://localhost:3000/api/github/callback` as a second exact URI for localhost testing, alongside the production callback. Leave wildcard matching and Device Flow disabled. Keep user access-token expiry enabled. The callback stores the access-token deadline and encrypted refresh token. Before REST or MCP calls, `services/connectors.py:github_access_token()` reuses a valid token or renews it near expiry, then saves the rotated credentials. PostgreSQL row locking and a conditional update protect concurrent rotation. Expired/revoked refresh grants require reconnect; failures never automatically replay a repository write. Separate development registrations remain optional for stronger environment isolation; they are not required per user.

For private setup, fill `GITHUB_CLIENT_ID` and `GITHUB_CLIENT_SECRET` in ignored `deployment/.env`; never paste the secret in chat or Git. The local configuration helper copies them into ignored `backend/.env` when not already configured. Production Vercel needs these server-only backend variables followed by a deployment; the owner settings form is an encrypted SQL-backed alternative. Preserve existing database/encryption secrets when configuring GitHub. Changing an app owner's account email does not itself transfer or recreate the OAuth application.

### Step 3: Each user authorizes their account

```mermaid
flowchart TD
  Owner[Owner registers PersonalPilot with Google and GitHub once] --> Config[Server-only client ID and secret]
  Config --> User[Each user clicks Connect in Integrations]
  User --> Consent[Provider signs in that user and requests permissions]
  Consent --> Callback[Exact website callback with expiring single-use state]
  Callback --> API[FastAPI exchanges the code and verifies the result]
  API --> SQL[(Encrypted credentials scoped to that user)]
  SQL --> Tools[Connected and allowed tools become available]
  Tools --> Read[Read / search / list]
  Tools --> Proposal[Prepare a write proposal]
  Proposal --> Card[User sees an approval card]
  Card --> Approved[Approve: Python executes the exact action]
  Card --> Rejected[Reject: no write]
```

Google service consent uses state + PKCE; Google identity login additionally verifies the signed identity token and nonce. The GitHub OAuth flow uses state and a backend code exchange. OAuth consent permits an account connection; a later approval card authorizes an exact email/edit/event/rename. It does not expose provider tokens to the LLM. In Gmail, one consent grants all three mail/contact scopes, and Python records them against the same provider account. Public distribution may need provider verification; one successful developer login does not prove every unrelated account is eligible yet.

### Separate: GitHub → Vercel automatic deployment

This is a different integration from the app's GitHub card. Grant the existing Vercel GitHub installation access to **PersonalPilot**, then link that repository to both existing Vercel projects:

- Frontend root: `frontend`; backend root: `backend`; production branch: `main`.
- Frontend `API_BACKEND_URL`: backend Vercel URL.
- Backend `FRONTEND_URL`: frontend Vercel URL, used for CORS and OAuth redirects.
- Keep existing Supabase/Modal secrets and encryption key stable.
- Vercel project settings disable GitHub commit/PR comments for both services while retaining build/check status.

The previously identified installation configuration is https://github.com/settings/installations/60368970. If that installation no longer exists, install Vercel for the repository from Vercel's Git settings. CLI deployments remain a fallback while Git linking is pending.



## 16. Tested behaviour and known limits

These are controlled checks, not an accuracy benchmark or a guarantee that a provider will stay available. Synthetic data was used for document/resume tests. Real connected-account checks used only the requested account and reviewed test actions.

See the separate [demo cases and tool test report](TEST_CASES_AND_TOOL_REPORT.md) for the final deployment check, model comparison, preserved replay, cleanup record and owner action list.

| Feature / boundary | Latest evidence and remaining limit |
|---|---|
| Latest release · 17 December | Natural-prompt retakes preserved all 15 Saved IDs; all 25 terminal tools ran, with rename proposal-only. Selected-version exact resume editing and the authenticated local TeX PDF passed. Both deployments reached READY. Production checked login, three Saved lists, both flow choices, five Resume tools, local PDF proxy headers, Stop-before-start and the 50/51 ask boundary without inference. Your real usage/active resume were unchanged. The two requested new contacts still need Google Contacts sign-in/import; the current app grant is read-only. See the tool report for timings, retries and browser evidence. |
| Automated checks | **252 maintained backend tests passed** across the suite and final added coverage, including auth/refresh, ownership, collections, tools, proposal claims, aliases, replays, OCR and model routing. Sixteen new runtime/settings cases cover specialist isolation, handoffs, budgets, original-versus-masked context and unchanged Resume scope. Twenty-eight frontend tests cover browser session/workspace/catalogue state and seven multi-file import cases, including partial failure and account-change cancellation; lint/types/build passed. The quota boundary test preserves prior usage and allows the 50th normal-user ask; contact tests cover encrypted caching, expiry, reconnect and disconnect races. Live browser checks confirmed sidebar/account-menu return, Back/Forward, all main sidebar routes, Profile, Notifications, Example flow, Technology Map and Analytics redirect. The model list re-opened from cache with the same checked timestamp, and its Refresh control fetched again. |
| Optional specialist flow | A real Google Doc read → genuine pending Gmail proposal completed through Google-files/Gmail specialists with Inkling 2 Mini: 7 model turns / 4 tool-delegation calls / 15.80 seconds in one service-harness sample. The proposal was dismissed without sending. An earlier fictional-tool provider check also passed. Protected HTTP coverage kept aliases through all coordinator/specialist calls and saved only a pending restored proposal. Daily ask counters and model preferences were not reset. |
| Protected email: real useful action | A real local Qwen proposal masked the test name/address. Assertions checked all three reasoning calls contained neither original value. The LLM requested an alias-based email proposal; Python restored the approved recipient/body, the normal approval function sent exactly one self-email, and Gmail readback contained the restored name. The encrypted 30-day Lab replay was saved. The replay records the proposal; the later delivery result remains in the action record. |
| Approval safeguards | Safeguards were never disabled. The maintenance test invoked the existing approval path only for the explicitly authorized test actions. Repeating approval of the completed email returned 409 before a second send. No outside recipient or calendar guest was used. |
| GitHub: real provider | Identity, enabled-repo listing, hosted-MCP README reading/code search and build-status adapters worked. MCP created a temporary branch, commit and draft PR. Branch readback matched the proposed text and default-branch SHA stayed unchanged. The test PR was closed without merge and its branch deleted. Existing repo names and repository selections stayed unchanged. Rename execution was not attempted because there was no disposable repo with deletion permission; automated tests cover it. |
| Ordinary Assistant | Inkling 2 Mini read an enabled repository's README and produced the requested three-line explanation. This verifies that narrow task, not arbitrary whole-repository coding. |
| OCR / embeddings / RAG | A synthetic PNG produced real RapidOCR text, was reviewed/indexed with BGE and retrieved inside its collection. The backend saved a correct cited 45-day answer. One diagnostic HTTP response timed out; history recovered the completed answer. A fresh-session HTTP recheck then returned the correct cited answer in 17.31 seconds; the initial delivery failure was not reproduced. Do not silently repeat costly requests before checking history. |
| Resume | Hosted PDF extraction/original-PDF export, real `get_resume` use, complete inactive LaTeX draft, source download and explicit activation worked on a disposable account. With the new 6,000-token budget, both Inkling 2 Mini and DeepSeek V4.1 Flash completed a 4,242-character fictional resume with all 45 task identifiers: 7.12 s / 13.66 s respectively, without fallback. These are single samples from the server-side route harness with real SQL/provider calls; browser HTTP upload/editor/activation were checked separately. Local isolated Tectonic rendering is now available through the native bridge; source errors/offline service use the labelled formatted fallback. |
| Release check · 17 December | Both Vercel production deployments reached READY. Through the live frontend proxy, PostgreSQL health, seven page responses, Tools access, unauthorized/unconnected contact rejection and an existing saved-email match passed. Earlier production quota verification used the then-current 25/26 boundary; current automated checks use 50/51; the fixture was removed and real counters were not reset. User verification on 17 December closed the Picker check: Ctrl-selecting two files completed with “2 imported; 2 searchable,” supported by the supplied screenshots. |
| Attached collection regression · passed | The reported general-question case revealed optional-search wiring. Explicit attachments now require Python retrieval before reasoning. All 11 regression cases passed, plus real deployed DeepSeek/BGE checks in Assistant and Privacy Lab under both Single/Agentic modes: cited synthetic 63-day evidence and contact restoration. Masked prompt/tool/answer traces contained no original fictional contact; empty selection returned missing evidence. Real Modal masking took 51.31 s for this single sample; coverage review was retained. Disposable fixtures were removed. |
| Latest UI/contact changes | Collection creation, uploads/indexing, account authorization, repository loading, model refresh/testing, approval actions and contact queries show immediate loading feedback. Saved-contact matching now uses bounded People connections rather than Google typeahead; a real existing saved email matched in the provider/SQL check. New contact edits can take up to two minutes to appear. |
| Google API retest: passed | After owner activation, Drive list/upload/Doc import, Docs approved append/readback, Sheets tab/range read and approved 2x2 edit/readback, Contacts synthetic lookup, Calendar approved create/update/readback all passed. Disposable files were trashed; the no-guest event and imported SQL fixtures were removed. No existing file was changed. Picker's API/key/project number are configured; the browser check and referrer-policy fix are tracked in the demo report. |
| Privacy accuracy and retention | Source alignment, alias ownership, coverage review, encrypted maps and expiry are tested. Detection can still miss names; no perfect anonymization is claimed. History can continue only after a fresh reviewed preview; expired previews/proposals are never renewed by opening it. |
| Masker / quotas / data | The protected email check used the registered local model, not Modal inference. It still spent reasoning-provider tokens. Read-only SQL measured approximately 17.24 MB for this database during these checks; this is a snapshot, not reserved free capacity. Personal daily app budgets still apply. |

The disposable document/resume test account was removed after visual verification. The published merged card showed all three logos and exactly one Connect control. The successful protected replay and requested ordinary GitHub explanation remain in the connected user's history. One self-addressed test email and a closed test PR are intentional provider audit records. No real application status, existing document, default-branch file or repository name was overwritten. PersonalPilot remains web-only; the separately preserved Electron application is outside this runtime.

### How to run the checks

From the repository root, use the Python environment with `backend/requirements-dev.txt` installed:

```powershell
python -m pytest backend/tests model-deployment-check/test_masking_runtime.py -q
python -m ruff check backend/app backend/tests --select E9,F63,F7,F82
```

From `frontend/`, run `npm ci`, `npm run lint`, `npm run typecheck`, `node --experimental-strip-types --test tests/*.test.mjs`, then `npm run build`. Use `scripts/check_redesign.py` only when intending to make real synthetic provider calls; it consumes inference quota and cleans its own synthetic account. `scripts/smoke_web.py` is guarded for a disposable owner workspace and refuses an established owner. Do not reset a real user's data to make a test pass.

### How to improve the model responsibly

The masking artifact is Qwen3.5-4B, Q4_K_M GGUF, **2,708,804,640 bytes** (about 2.71 GB). Quantization reduces weight precision/storage; it does not guarantee perfect detection, less memory at every context size, or a specific speedup. The supplied model card reports a T4/llama.cpp test using about 3.5 GiB VRAM at context 8192; the current hosted deployment is CPU, not that GPU test. The application repository does not independently establish the training recipe or evaluation accuracy of the supplied fine-tune.

For a future improvement, curate consented/synthetic source text with expected private spans/types and exact unchanged text. Start with supervised fine-tuning for that concrete task, then evaluate held-out entity precision/recall, missed-private-span rate, exact preservation/alignment, alias restoration and end-task success. Include informal spelling, multiple people/documents, email/phone and confidential identifiers. A dislike is feedback for review, not an automatic training instruction. Preference tuning needs real ranked examples; reinforcement learning needs a justified reward and is not required merely to call the project agentic.

For RAG, separately evaluate Recall@k/MRR against relevant chunks, then factual/citation correctness and abstention on held-out questions. Do not mix retrieval quality, masking recall and answer correctness into one unsupported accuracy number.


## 17. Troubleshooting

| Symptom | Meaning and first check |
|---|---|
| Daily masking budget used / HTTP 429 | App SQL counter is full, even if Modal has credit. See section 14; resets at 00:00 UTC/05:30 India time. |
| Qwen returned unchanged text / empty map | Model may have missed an entity; empty aliases are not a safety certificate. Correct private spans to typed labels and validate, then review coverage. |
| Source-alignment error / 422 | Proposal changed ordinary source text, used inconsistent labels or left a guarded introduction visible. Preserve original non-private text exactly. |
| Privacy review expired / 410 | The 20-minute server access window expired. Mask/review again; reopening an old trace does not renew permission. |
| Masker unavailable / 503 | Check provider endpoint/auth/status, then the authenticated laptop bridge. Start `start-masker.bat` for the model only or `start-personalpilot.bat` for full localhost; laptop must stay awake and tunnel registration must succeed. No raw-task fallback to reasoning is allowed. |
| Fireworks model not found / 404 | Refresh Integrations catalogue and test/save an accessible model. Check matching provider key. Only previously tested fallback configurations are eligible. |
| Google `redirect_uri_mismatch` | Register the exact callback/origin for the initiating site in the correct OAuth Web client, then start a fresh Connect flow. |
| Google API disabled / accessNotConfigured | The OAuth grant exists, but the project API is off. Enable the named API in the registered Google Cloud project; reconnecting alone does not activate it. |
| Google signed in but Gmail/Drive disconnected | Identity is separate from delegated service scopes. Authorize the required card; selected-file/repository access still applies. |
| Google grant stopped after a week | Testing-mode sensitive/restricted OAuth refresh tokens can expire; reconnect and check provider publishing/verification status. |
| No retrieval results | Check indexed/ready state, selected collection membership, OCR text and query wording. An explicitly empty collection intentionally returns no sources. |
| No visible restored name in an answer | Restoration only replaces exact aliases present in the model reply; ask a task that naturally needs the name, rather than expecting every reply to repeat it. |
| Dashboard error / empty analytics | Check signed-in account, backend health and DB connection. Charts reflect existing tracker/feed data; a new account's own activity can be empty. Use the error reference when checking logs. |
| Backend build hits size/duration cap | Check pinned dependencies and asset packing. Avoid adding a large embedding/OCR SDK or raising limits that the plan does not support. |
| Local data differs from cloud | SQLite/Docker and Supabase are separate stores. Local fallback is not an automatic database synchronization service. |
| Old UI after a deployment | Reload the page to load the new frontend bundle; in-app state persistence is not a promise to preserve an operation across full reload. |

Secrets and real private documents do not belong in a public bug report. An unexpected server error returns a reference plus generic message; inspect the matching minimized server log, not a credential dump.


## 18. Technical terms in plain English

| Term | Meaning in this project |
|---|---|
| Frontend / React component | Browser UI and its reusable pieces; renders state and handles button/input events. |
| TypeScript / Next.js | JavaScript with type checking; the web framework provides pages and the server-side API proxy. |
| Route / endpoint / HTTP method | A page or API address and operation, such as `POST /api/agents/ask`; GET reads, POST creates/starts, PATCH updates and DELETE removes. |
| Backend / FastAPI / APIRouter | Python server; framework; module grouping related endpoints. A router is not another deployed service. |
| Pydantic / Depends / Session | Input schema validation; dependency injection; a SQLAlchemy unit of database work. |
| Async / thread pool / worker | Await network I/O; run blocking helper work off the event loop; a durable worker would be a separate job processor, which this app does not have. |
| JSON / schema / tool call | Structured data; allowed fields/types; a model request for Python to execute a named operation. |
| AI / ML / deep learning / NLP | Broad intelligent behavior; learned patterns; neural-network ML; processing language. Qwen/BGE are learned models, while OAuth validation and inbox stage rules are ordinary code. |
| LLM / token / context window | A language model; a model's text units; maximum context it can handle. The whole repository/Drive is not automatically put in context. |
| Agent / planner | A bounded loop that chooses tools and processes results. This is direct Python, with no LangChain/LangGraph or arbitrary code sandbox. |
| RAG / grounding / citation | Retrieve useful source text before answering; tie claims to that evidence; point to exact documents/chunks. These reduce but do not eliminate unsupported answers. |
| Chunk / overlap / offset | A passage; shared text near boundaries; its positions in the original document, needed for exact review/masking. |
| Embedding / normalization | Text mapped to a 384-number vector by BGE; rescaling vector length so similarity ranking is consistent. Numbers do not anonymize data. |
| Cosine / keyword / top-k | Compare vector direction; match query tokens; keep a bounded number of best passages. The hybrid score is not a probability of truth. |
| OCR / ONNX / model weights | Turn image text into characters; runtime/artifact format for CPU inference; learned model parameters. OCR is distinct from reasoning or image understanding. |
| Fine-tuning / SFT / preference tuning / RL | Adapt learned parameters; learn desired outputs from examples; learn from ranked choices; optimize a reward. Only claim methods and metrics actually evidenced. |
| GGUF / Q4_K_M / quantization | llama.cpp model file; a particular mostly 4-bit weight format; reducing numeric precision. It affects inference/storage tradeoffs, not authorization or privacy correctness. |
| PII / typed alias / registry | Personal information; label such as `[EMAIL_1]`; trusted mapping from exact label to approved real value. |
| Alignment / coverage / restoration | Preserve unchanged source and valid replacements; detect all relevant private spans; replace approved exact labels back in tools/final text. Alignment alone cannot prove coverage. |
| MCP / adapter / REST | Tool-discovery/call protocol; our code translating a tool to a provider; ordinary HTTP API operations. Google uses REST; GitHub also has hosted MCP. |
| SQL / PostgreSQL / SQLite / ORM | Query/data language; hosted database; local file database; mapping Python classes to SQL tables through SQLAlchemy. |
| Transaction / CAS / idempotency | Commit related DB changes together; change a row only if its expected state matches; avoid repeating an effect. Provider writes still have partial-failure limits. |
| Authentication / authorization / delegation | Prove who is signed in; decide what they may do; a user grants the app limited access to their external account. |
| OAuth / OIDC / scopes / PKCE | Delegated authorization flow; identity on top of OAuth; specific permissions; bind an authorization code to a verifier to resist interception. |
| JWT / HS256 / RS256 / JWKS | Signed token; shared-secret signing; asymmetric signing; published public verification keys. Our JWT uses HS256; Google identity uses RS256/JWKS. |
| Signing / encryption / hashing | Detect tampering/prove issuer; recover plaintext with a key; one-way representation. JWT signing is not encryption; bcrypt/refresh hashes are not decryptable stored passwords. |
| Fernet | Application-layer authenticated encryption for recoverable tokens/maps/proposals/chat payloads; originals in document text columns are not all field-encrypted. |
| Cookie / access token / refresh token | Browser-managed session carrier; short-lived authority; credential used to obtain fresh access. See section 13 for two different app/provider token systems. |
| CORS / SameSite / same-origin proxy | Allowed browser origins; cookie cross-site behavior; frontend forwards `/api` so the browser normally uses its own site. None substitutes for backend ownership checks. |
| RLS / least privilege | Database row-level-security feature; grant only needed access. Table RLS is enabled, but no per-user policies exist and privileged backend queries still enforce ownership. |
| Cache / history / memory | Reuse a computed/verified value; saved conversation; explicit user notes. This app has bounded browser/process/SQL caches, no Redis or knowledge graph. |
| Serverless / cold start / scale to zero | Provider manages request compute; process/model starts after inactivity; no running container when idle. It still uses servers and can incur startup/storage/transfer costs. |
| Deployment / CI / environment variable | Publish runnable code; automated source checks; runtime configuration. GitHub builds do not connect the DB by themselves; Python uses configured credentials. |
| CPU / GPU / RAM / VRAM | General processor; parallel accelerator; system memory; accelerator memory. Current Modal masker is CPU despite the supplied model's separate T4 test. |
| Trace / log / feedback / evaluation | Task/tool evidence; operational event; user rating/comment; measured checks. These are not automatic retraining or a guaranteed anonymous record. |



## 19. A five-minute demonstration

1. **Integrations → AI models:** choose from the live catalogue dropdown, then test and save. Unavailable requests can fall back to another tested model. The choice is stored against your account in SQL and applies to all AI pages. Owner-only Advanced settings hold shared keys/defaults.
2. **Documents:** create Interview notes; upload or paste a short synthetic policy. Upload/import also builds its search index. Review extracted OCR text when relevant.
3. **Assistant:** type `/inter`, choose the collection and ask “What is the retention period? Cite the source.” Open the source and actual tool trace. Standard mode sends original context.
4. **Privacy Lab:** type `/` to select the same reviewed collection, enter a task and click Mask & review. The task and Qwen spinner appear in the conversation. Inspect/correct/validate the masked proposal, review coverage, then click Send masked text → LLM in that turn. Inspect the masked output and restored answer; optionally replay the completed run. The animation makes no extra inference calls.
5. **Connected action:** after account consent, ask for a document edit, event or email draft. Open the returned proposal, inspect account/target/content, tick review and approve. GitHub file changes produce a new branch and draft PR. Do not claim a preview/build succeeded until the provider reports it.
6. **Dashboard → More insights:** show SQL metrics, role/location filters and CSV. Notifications holds pending actions, calendar reminders and results.
7. **Account menu → Technology map:** select a category/logo to explain where each component runs and find its source.

Use synthetic records during a public interview. An approved masking proposal can still miss entities. Lab calls it a source-aligned proposal, not a guarantee of privacy coverage. Qwen missed “vikram” in an informal introduction; a narrow guard now blocks selected unchanged self-introductions until corrected. Other entities still require review. Request timings are measured in the UI; earlier real samples took roughly 41–57 seconds including startup, not a measured average.

Privacy Lab keeps Auto / Modal / Local and the optional “Recent history” checkbox in a compact top toolbar. Connection help opens only when requested. Saving includes original text, masked text, mappings and restored output encrypted for the account. Turning it off skips the 30-day archive; live review still has a 20-minute execution window. Chat shows the original message, a short masked-input preview and the final restored answer. One “View flow” link opens all details at `/privacy/example` without putting private values in the URL.

For an interview, choose Send a private email or Company information; it fills a fictional draft without sending. After a completed run, “View flow” shows steps on the left and data on the right. Qwen and its reviewed output share one step. Each tool shows alias arguments, Python-restored arguments and the re-masked result; raw JSON sits under Technical details. Previous/Next, step selection and playback support inspection. Saved chats can be viewed after live expiry and continued from their normal message box; each new Lab message needs fresh masking/review. The synthetic example and recorded-flow playback make no inference/tool calls. Live work/playback use account-scoped browser memory, cleared on account change; a full reload can lose in-flight UI state. “Hi” contains no private span and is not a masking-quality test.

**How to explain the connection:** RAG supplies evidence; the planner chooses bounded tools; MCP is used only at useful external boundaries; the masking model protects selected private fields before reasoning. Python retains authority over identity, aliases and actions. The protected contact-format task makes restoration useful without pretending an external message was sent. Ordinary tasks stay in Assistant/Resume so every request does not pay masking latency.

Do not claim a perfect privacy product, arbitrary agent coding, verified mailbox ownership, unrestricted LinkedIn integration, a knowledge graph, background scheduling or a free-service guarantee. The strength is a complete, tested boundary that you can trace from a button to a Python function and SQL/provider operation.


### Choose a demo model from evidence

**Inkling 2 Mini** is the tested baseline for this interview demo: the protected self-email proposal, GitHub README summary, cited synthetic RAG and complete Resume conversion worked. **DeepSeek V4.1 Flash** also completed the long fictional Resume after the output-budget fix. These two single Resume samples took 7.12 s and 13.66 s; they are not an average or a general model ranking. Qwen4 Max passed the connection/tool probe previously but was not re-tested through the full updated Resume workflow. It is different from the fine-tuned Qwen privacy masker.

Use the tested model dropdown in Integrations; it applies to Assistant, Resume and Lab together. Availability, rate limits and provider credit can change. Check your app's daily ask allowance before a live demo; changing models does not reset it. A saved 30-day Lab replay needs no inference and is the reliable fallback for showing the actual masking/remapping stages. The animation is synthetic; label it as an explanation rather than a live run.

## 20. Technology and asset references

Logos identify connected products; no endorsement is implied. Google product icons come from Google’s gstatic branding assets; Fireworks and OpenAI icons come from their official website icons; GitHub’s mark comes through Simple Icons. Provider trademarks remain with their owners.

- `github.svg`: https://cdn.simpleicons.org/github
- `google-drive.png`: https://ssl.gstatic.com/images/branding/product/2x/drive_2020q4_48dp.png
- `google-docs.png`: https://ssl.gstatic.com/images/branding/product/2x/docs_2020q4_48dp.png
- `google-sheets.png`: https://ssl.gstatic.com/images/branding/product/2x/sheets_2020q4_48dp.png
- `gmail.png`: https://ssl.gstatic.com/images/branding/product/2x/gmail_2020q4_48dp.png
- `google-calendar.png`: https://ssl.gstatic.com/images/branding/product/2x/calendar_2020q4_48dp.png
- `google-contacts.png`: https://www.gstatic.com/images/branding/product/2x/contacts_2022_48dp.png
- `fireworks.svg`: https://fireworks.ai/icon.svg?26fd47f5c5eddcac
- `openai.svg`: https://openai.com/favicon.svg

Technology Map SVGs in `frontend/public/technology/` are vendored from the [Simple Icons repository](https://github.com/simple-icons/simple-icons/tree/develop/icons), distributed under [CC0](https://github.com/simple-icons/simple-icons/blob/develop/LICENSE.md). Trademark rules still apply. These cover Next.js, React, TypeScript, Tailwind CSS, Python, FastAPI, Pydantic, SQLAlchemy, PostgreSQL, SQLite, ONNX, Hugging Face, Docker, GitHub Actions, pytest, Node.js, Supabase, JWT, MCP and Vercel. Other concepts use labelled monograms rather than invented official logos. PersonalPilot's icon is an application mark, not a provider logo.

### Empty-chat preview and themed confirmations

Only an empty Privacy Lab chat shows the small, labelled synthetic preview, beneath the Personal/Company starter cards. It cycles through input, masking, the LLM's alias call, Python's restored call and the final answer without any API calls; reduced motion stops autoplay. Once a message is sent, it disappears. The fixed top toolbar keeps a visible Example flow button; completed answers have a matching View flow button. The full viewer retains Previous/Next, direct step selection and playback. Tool calls use readable Python notation to compare masked and restored arguments; actual structured JSON stays under Technical details. This is a display format, not arbitrary Python generated or executed by the LLM.

Example flow opens a colourful rectangular diagram by default: input → Qwen → LLM → trusted Python, with a private mapping branch, a masked tool-result loop back to the LLM and a restored-answer path. A moving marker follows the current phase during playback. Diagram nodes are clickable; the Diagram/Steps switch keeps the same selected phase. Real replays default to their detailed step list and can also use the diagram. Every call remains available through Previous/Next, including multiple-tool runs. `PrivacyFlowDiagram.tsx` is display-only and honours reduced motion.

`ConfirmDialog.tsx` replaces browser delete confirmations for Assistant chats, Lab demos, resume versions, documents and collections. It uses a themed native HTML dialog, Cancel-first focus, keyboard Escape/backdrop cancellation and a clear destructive button. Awaiting a positive confirmation is still required before a DELETE request. Removing a collection keeps its files. The dialog does not change backend account ownership checks or approval rules for external actions.
