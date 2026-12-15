# PersonalPilot — architecture and interview guide

Updated: 15 December 2026. Read this first, then [the demo and endpoint map](DEMO_AND_WIRING.md), [50 interview answers](INTERVIEW_50.md) and [security notes](SECURITY.md).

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
| Electron Windows preview | Installed client; GitHub Releases distributes the EXE | Same hosted UI/account/backend; no extra API or bundled Qwen |

This is **one modular FastAPI application**, plus a separate masking inference service. Routers are Python modules, not separate microservices. There is no LangChain, LangGraph, Kafka, Airflow, Redis, Celery or always-running worker in the active web application. CPU-heavy synchronous helpers use Starlette's thread pool; this is not a durable background job queue.

```mermaid
flowchart LR
  Desktop[Windows Electron client] --> U
  U[Browser / React page] -->|/api request + HttpOnly cookies| N[Next.js API proxy]
  N -->|API_BACKEND_URL| F[FastAPI]
  F --> P[(Supabase PostgreSQL)]
  F --> C[Local CPU OCR / BGE / retrieval]
  C --> P
  F --> M[Modal Qwen masker]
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
desktop/                        Electron shell, proof-bound sign-in and installer
backend/main.py                 Vercel entry point
backend/app/main.py             FastAPI instance, middleware and router registration
backend/app/routers/             HTTP endpoints
backend/app/services/            RAG, model clients, tool execution and connectors
backend/app/core/                settings, JWT/passwords, encryption, usage budgets, parsers
backend/app/models.py           account/resume/application ORM classes
backend/app/workspace_models.py document/collection/model/trace/map/connector ORM classes
backend/app/db.py               engine, SQLAlchemy sessions and get_db dependency
backend/app/mcp_server.py       our two read-only MCP tools
model-deployment-check/modal_service.py  Modal masking deployment / llama.cpp runtime
scripts/                        local/hosted verification helpers
deployment/                     Docker/local fallback/configuration examples
```

[The endpoint map](DEMO_AND_WIRING.md) names the specific helpers used by UI actions. `deployment/local_bridge.py` and the BAT launchers support the laptop fallback.

**FastAPI terms:** `FastAPI` is the application; `APIRouter` groups routes; Pydantic models validate bodies; `Depends(get_current_claims)` supplies verified identity; `Depends(get_db)` supplies a SQLAlchemy `Session`. `async def` awaits network I/O. A service function contains reusable behavior. ORM classes map Python fields to SQL columns.

## 4. Pages and what happens when clicked

| Route / page | Main behavior | Backend files |
|---|---|---|
| `/login`, `/signup`, `/setup` | Password/Google identity login; one-time owner bootstrap | `routers/auth.py`, `google_login.py`, `core/security.py` |
| `/dashboard` | Workspace counts and activity; More insights loads analytics and filters | `routers/workspace.py`, `analytics.py`, `jobs.py` |
| `/copilot` Assistant | Ordinary chat, collapsible history, new/open/delete chat; `/collection`, `@contact`, connected tools and approval cards | `routers/assistant.py`, `services/tools.py`, `connector_tools.py` |
| `/documents` | Create/open collection, then upload/import/paste; review text/private fields | `routers/documents.py`, `drive.py`, `services/collections.py` |
| `/resume` | Upload/edit/version resume; separate focused AI instructions; drafts require activation | `routers/resume.py`, `assistant.py`, `core/resume_parser.py` |
| `/jobs` | Search cached feed by role/location/remote; refresh public feeds | `routers/jobs.py`, `services/roles.py` |
| `/applications` | Tracker, inbox sync and review of proposed stage changes | `routers/applications.py`, `inbox.py` |
| `/privacy` | Qwen preview → review → masked reasoning → Python tools/restored reply; completed trace replay | `routers/lab.py`, `assistant.py`, `services/privacy.py`, `masking.py` |
| `/settings` Integrations | Service cards; Manage opens only that connection; model dropdown/test; owner-only key setup | `routers/settings.py`, `connectors.py`, `drive.py` |
| `/profile` | Profile/preferences and explicitly saved memory notes | `routers/profile.py`, `documents.py` |
| `/notifications`, `/logs` | Notifications, action status, traces and feedback | `routers/notifications.py`, `assistant.py`, `connectors.py` |
| `/analytics` | Compatibility route for analytics; main experience is Dashboard → More insights | Redirects to `/dashboard?insights=1#insights`; `DashboardInsights.tsx` |
| `/technology` | Account menu/Profile → logo/category explorer, actual purpose/host/code for 40 components | `lib/technology.ts`; no extra backend or 3D library |
| `/desktop/connect` | System-browser approval of a proof-bound desktop login | `routers/desktop.py`; five-minute single-use `DesktopLogin` |

Files are uploaded inside a collection in the UI. Earlier unfiled files are preserved and can be assigned from their menu. The API still accepts an omitted collection for older clients; this is compatibility, not an ownership bypass. Collections may contain the same file. Removing a collection keeps files.

Assistant and Resume have different tool lists. Privacy Lab uses the Assistant configuration with additional restrictions. It is not a third independent autonomous agent. There is no tool-selection dropdown in chat: your model is chosen once in Integrations. Each task still starts with the correct page-specific instructions.

## 5. The planner and all tools

The planner was implemented directly in Python using chat/tool-call messages. At most five LLM iterations and four calls per iteration are allowed. Repeated identical tool requests are detected. Tool names must be allowlisted; JSON arguments must match a schema. The LLM proposes a call; **Python** executes it after validation. The model never directly gets database credentials or arbitrary code execution.

| Internal tool | Assistant | Privacy Lab | Resume | Purpose |
|---|---|---|---|---|
| `validate_contact` | Yes | Yes, approved aliases | No | Check email syntax; no sending/mailbox verification |
| `search_documents` | Yes | Approved documents only | Yes | Retrieve cited evidence in the allowed scope |
| `search_jobs`, `get_job` | Yes | Yes | Yes | Search cached public jobs / read an exact returned job ID |
| `application_summary` | Yes | Yes | No | User-scoped SQL application funnel |
| `read_memory` | Yes | Hidden | No | Only explicitly saved notes |
| `get_resume` | Hidden | Hidden | Yes | Read the user's active resume |

Resume can use jobs/document evidence to support a requested rewrite, but does not receive connected Google/GitHub tools. It returns a complete fenced `resume` draft only for rewrite requests. Python stores the draft as an inactive `ResumeVersion`; activation is a user action.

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

## 6. MCP: three clearly different cases

| Case | Who hosts it? | What actually happens? |
|---|---|---|
| Internal app tools | Our FastAPI Python code | The planner calls `run_tool()` directly. Internal tools do not need an MCP network hop. |
| Our MCP server | Inside the same FastAPI application at `/api/mcp/` | External MCP clients can call only `search_documents` and `search_jobs` with a revocable personal bearer key. Document output is reviewed/masked; alias maps never leave through MCP. |
| GitHub MCP client | GitHub hosts `https://api.githubcopilot.com/mcp/` | Our Python adapter initializes a session, lists supported tools and calls permitted file/search/branch/PR operations using that user's token. Repo listing, selected revision/build checks and rename use GitHub REST. |

Google integrations use official Google HTTP APIs, **not** a Google-hosted MCP server. MCP standardizes tool discovery/schema/transport; it does not grant permissions, make the model smarter, or automatically expose every server tool to the LLM. Our adapter still enforces the repository allowlist and approvals.

## 7. Why Google has several Connect buttons

Google **identity login** uses OpenID Connect to prove who signed in. It does not authorize mail/files/calendar. Gmail has three rows because reading inbox, sending mail and reading contacts are different privileges:

| Capability | Scope | Why separate? |
|---|---|---|
| Drive / Docs / Sheets / Picker | `drive.file` | Only files created or explicitly selected for the app; not the entire Drive |
| Gmail inbox | `gmail.readonly` | Read job-related metadata/snippets for tracker suggestions |
| Gmail sending | `gmail.send` | Send exact approved drafts; inbox read is not required |
| Contacts | `contacts.readonly` | Google People API for names/emails; not mailbox access |
| Calendar | `calendar.app.created` | A dedicated app-created calendar, not unrestricted personal calendars |

One Google account can grant all of these, but the current application asks for each permission separately. It deliberately sets `include_granted_scopes=false`; the Drive/Picker token must stay Drive-only, so replacing all grants with one broad token is not equivalent. A future combined-consent UI could still preserve separate least-privilege tokens internally.

OAuth flow: click Connect → backend creates expiring state + PKCE challenge → Google consent → exact registered callback → code/token exchange → verify granted scope → encrypt access/refresh tokens in SQL. Later `access_token()` uses a still-valid token or refreshes it. Revocation/expired testing tokens need reconnect. Gmail read, Drive and other services have separate credential records.

A non-Google password account can still connect a Google account in Integrations. Linking Google identity to an existing password account requires signing into that existing account first; the app does not merge accounts merely because email text matches.

## 8. RAG: ingestion to cited answer

1. Collection upload/import calls `parse_upload()` for text PDF/DOCX/text. Images call our `extract_image_text()` helper, backed by RapidOCR 3.10.1 / PP-OCRv4 English. OCR is not an LLM.
2. Store original text/hash in `Document`; imported images can be corrected/reviewed. Indexing calls `chunk_text()` with about 900 characters and 140 overlap, retaining start/end offsets.
3. `BGEEmbedding` runs quantized ONNX BGE-small-en-v1.5 on CPU inside FastAPI, produces normalized 384-dimensional vectors, and stores them in `DocumentChunk.embedding` JSON.
4. A search embeds the query with the same local model. Trusted Python may resolve aliases for this local query; document text is not sent to Hugging Face inference.
5. `retrieve()` applies user and selected scope filters. It scores `0.85 × cosine + 0.15 × query-token overlap`, retains scores above 0.18 in vector mode and returns a bounded top set (default 5, maximum 8).
6. Standard mode supplies original excerpts. Privacy Lab takes approved document spans and converts them into the run's consistent aliases before supplying excerpts to the reasoning model.
7. The model answers with exact document/chunk citations. Sources can be opened in Documents. Retrieval relevance is evidence selection, not a probability that the answer is correct.

No collection selected retains the API's search-all-owned-ready-documents behavior; selecting `/collection` narrows the scope. An explicitly selected empty collection returns no evidence. A context change starts a new conversation. Keyword-only retrieval exists through the API; the simplified chat UI uses vector mode. A vector is not anonymization: vectors and originals remain private backend data. There is no knowledge graph, reranker or arbitrary SQL-generation agent in this release.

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
  P-->>U: Restore exact approved labels; show trace
```

`MaskingPreview.encrypted_payload` holds the preview's original/candidate/masked text and alias pairs. `AliasRegistry.values` is the in-memory run map; `run_values` is saved encrypted before each reasoning request. Document maps are separately encrypted on `Document` and translated into one registry during retrieval, avoiding two documents' `[PERSON_NAME_1]` collisions.

The reasoning provider never receives the map. The authenticated user can inspect their own map in Lab; it is transient React memory, not localStorage. Maps/protected conversations have a 20-minute **access expiry**, not a promise of instantaneous physical deletion: later requests clean expired records. Approved document mappings stay until the file is removed. Standard chat payloads are encrypted, available for a rolling 30 days, retain the last 12 exchanges and send the last 6 as context. The Assistant sidebar shows up to 50 matching recent chats. Delete removes that conversation, not separately retained activity/feedback.

Restoration matches the exact typed labels and checks the approved registry; it does not guess names from the response. If the model never uses a label in its answer, there is nothing to restore. For a clear demo ask “Check Maya Patel's email format at maya@example.com and mention both name and email.” A greeting does not require a tool or repetition of private details.

**Alignment is not detection accuracy.** For example, Qwen returned “hi im vikram call mt nam epls” unchanged. An empty map means no aliases were found, not that the text is safe. `check_introduced_name()` now blocks selected visible self-introductions until corrected. This narrow heuristic can miss other entities or overflag ordinary language; human coverage review remains required. Lab shows the measured request time and whether a correction was made. Prior real requests were roughly 41–57 seconds including startup, a small sample rather than a benchmark or promised average. The service runs on 2 CPU cores / 8 GiB and scales to zero.

Qwen is the trusted masking processor and **does receive original input** on Modal. “The LLM never sees originals” means the external reasoning LLM, not the masker or trusted backend. Cold starts and the 4B model explain some latency. The UI displays real pending-request indicators; its finished animation is a replay, not streamed tool execution.

Salary/arithmetic: hiding an amount removes the model's ability to calculate from it. Keep appropriate non-private quantities visible, or implement a specific authorized aggregate tool. There is no claim to support every hidden-value arithmetic task and no sandbox that runs arbitrary generated code.

## 10. SQL, memory, caching and analytics

| ORM group | Stored information |
|---|---|
| `User`, `RefreshToken`, `UserProfile`, `DesktopLogin` | Account/password hash, hashed rotating refresh tokens, profile/preferences and expiring desktop proof challenge |
| `Document`, `DocumentChunk`, `Collection`, `CollectionDocument` | Text/hash/review status, chunk offsets/vectors and collection membership |
| `ResumeVersion` | Version content, origin, label and active/inactive state |
| `Application`, `ApplicationEvent`, `InboxCandidate`, `Notification` | Tracker/events, encrypted inbox suggestions and notifications |
| `LLMConfiguration`, `AppSetting`, `UsageBucket` | Encrypted provider keys/test state, per-user choice and persistent usage counters |
| `AssistantConversation`, `AgentTrace`, `Feedback` | Encrypted chat history; minimized traces; user ratings/comments |
| Google/Drive/`ServiceCredential`, OAuth state tables | Encrypted delegated tokens and expiring login/authorization state |
| `MaskingPreview`, `ActionProposal`, `MCPAccessKey` | Encrypted short-lived maps/proposals and hashed revocable MCP tokens |
| `MemoryNote` | Notes explicitly saved by the user; not an automatic transcript memory/knowledge graph |

SQLAlchemy uses parameterized queries, ownership filters and bounded pools through Supabase's PostgreSQL connection. SQLite supports local mode; ephemeral Vercel disk is not durable production storage. No Supabase public service key is put in the browser; database access is server-side. `schema.initialize_schema()` enables RLS on app tables to block ordinary public data-API access; there are no per-user RLS policies. The privileged SQL backend can bypass RLS, so application ownership checks remain essential. RLS being enabled is not a substitute for those checks.

Caches: account/mode-scoped pending chat and masking state in browser memory (`WorkspaceCache`, cleared on logout/account changes and guarded against stale async completions); verified identity in browser memory; one in-flight silent refresh promise; loaded OCR/BGE runtime per warm Python process; an hourly job-feed cache in SQL. There is no Redis or guaranteed cross-instance RAM cache. In-app route changes preserve pending work and Lab review. Reloading/closing the tab loses in-flight UI state; saved conversations can still be reopened while valid. Standard and private histories stay separate. Protected runs have their own collapsible sidebar; saved answers reopen, while the detailed live trace is browser-memory state. SQL analytics computes application funnel, stage timing/activity and cached job summaries with role/location filters; charts/CSV describe this data, not the whole employment market.

Default Job search displays cached postings ordered by fetch recency, not optional profile preferences. Refresh pulls public Arbeitnow and Remotive feeds without a job API key and reuses the hourly cache. It is not LinkedIn scraping or an automatic scheduler. Inbox sync reads at most 50 matching messages from 30 days, applies deterministic stage rules and requires user review before tracker updates; it does not run the LLM over the entire mailbox.

## 11. Security and honest limits

See [SECURITY.md](SECURITY.md) for the implemented controls and their exact limits: signed JWTs, issuer/audience/expiry checks, HttpOnly secure production cookies, atomic hashed-refresh rotation, SQL login budgets, OAuth state/PKCE/Google signature checks, authenticated encryption, scope/ownership checks, approved actions, fixed provider adapters and browser headers.

Free-tier quotas/sleep/policy changes remain possible; no provider promises this app three free years. Public Google scopes may need verification, testing refresh tokens can expire, and actual connected writes still need user consent and real end-to-end tests. Retain the local Docker/BAT setup, laptop bridge, model backup and SQL export path. A deployed backend cannot reach your laptop's `localhost`: the configured authenticated tunnel/bridge must be running.

Do not claim perfect masking, measured RAG accuracy without an evaluation set, arbitrary agent coding, verified delivery from a syntax check, automatic retraining from dislikes, or an always-on worker. Feedback is review data for a future measured improvement process. The project's strength is the explicit tested boundaries and clear wiring.


## 12. Desktop client and browser sign-in

The new Windows client loads the hosted website. Email/password uses the same cookies; Google uses the system browser. It is distinct from the unchanged old Electron project.

```mermaid
sequenceDiagram
  participant E as Electron main process
  participant P as FastAPI
  participant B as System browser
  E->>P: POST /auth/desktop/start (SHA-256 verifier challenge)
  P-->>E: Opaque ticket, approval URL, 5-minute expiry
  E->>B: Open /desktop/connect?ticket=...
  B->>P: Login, then POST /auth/desktop/authorize
  B-->>E: personalpilot://auth?ticket=... (no session tokens)
  E->>P: POST /auth/desktop/exchange (ticket + verifier)
  P-->>E: Consume once; independent HttpOnly session cookies
```

`desktop/main.cjs` owns the verifier, cookies and minimal IPC; the renderer is sandboxed with Node integration disabled. `policy.cjs` validates URLs, callback shape and cookie attributes. The installer is unsigned and distributed through GitHub Releases. Packaging and HTTP/protocol tests passed, but automatic approval review blocked native launch with “blocked by policy”; installation, actual window behavior and end-to-end native login remain pending. See [desktop details](../desktop/README.md).
