# 🧭 PersonalPilot — build and interview guide

[Interview questions](INTERVIEW_50.md) · [Demo cases](TEST_CASES_AND_TOOL_REPORT.md)

> [!NOTE]
> **PersonalPilot combines document search, connected tools and career context.** Assistant uses ordinary context; Privacy Lab adds reviewed masking before reasoning. Profile stores up to **3 resumes**, with one **Current** file. Read this guide beside the app; use the question file to practise and the case file to demonstrate.

> [!TIP]
> **Study order:** screens → HLD → LLD → OOP → backend essentials → agent/RAG/privacy pipelines → authentication, data and operations → questions and demo cases.

| 🟦 Understand the design | 🟪 Follow the execution | 🟧 Explain the boundaries |
|---|---|---|
| [Screens](#1-start-with-the-screens) · [HLD](#hld) · [LLD](#lld) · [OOP](#oop-and-design-patterns) · [Backend](#backend-essentials) | [Agents](#3-agents-and-tools) · [RAG / OCR](#4-rag-ocr-and-citations) · [Privacy](#5-privacy-lab-what-the-llm-sees) | [OAuth](#6-oauth-registration-owner-setup-then-user-consent) · [Security](#7-security-and-session-flow) · [Data](#8-database-memory-and-retention) · [Startup](#9-local-startup-tunnels-and-deployment) · [Limits](#10-limits-and-practical-troubleshooting) |

---

## 1. Start with the screens

🟦 **PRODUCT** · Connect each screen to its backend entry point.

| Screen | What happens | Main backend code |
|---|---|---|
| **Welcome `/`** | Interactive privacy illustration; Sign in / Create account reveals the form beside it; supports dark/light and reduced motion | Shared Next.js welcome layout; no model calls |
| **Dashboard** | Owned counts, activity and links to continue work | `routers/workspace.py` |
| **Assistant `/copilot`** | Job/document questions and connected tools; exact approval cards for writes | `routers/assistant.py`, `services/agent_runtime.py` |
| **Privacy Lab `/privacy`** | Mask → review → reason with aliases → restore in Python | `routers/lab.py`, `services/privacy.py` |
| **Documents** | Collections, uploads, OCR review, masking approval and indexing | `routers/documents.py`, `services/rag.py` |
| **Profile** | Personal preferences, **3 PDF/Word files**, Current selection, download/delete and reviewed field extraction | `routers/profile.py`, `routers/resume.py` |
| **Job search** | Public cached jobs; refresh on demand | Job routers and feed adapters |
| **Applications** | Owned tracker, stage history, original job links and confirmed deletion | Application routers |
| **Integrations** | Service consent, selected files/repos and tested reasoning models | `routers/connectors.py`, `drive.py`, `settings.py` |
| **Technology** | Runtime, tool routing and expandable architecture diagrams | `lib/technology.ts`, `ArchitectureFlows.tsx` |
| **Notifications / Activity** | App reminders, traces and feedback | Notification/log routers |

Profile is the resume-management screen. Uploading selects the new file as Current; **Make Current** switches another file. Python mirrors its text into `UserProfile.resume_text`. Standard Assistant's `get_resume` reads that file for factual job-fit advice. Importing profile fields gives suggestions; review and **Save profile** separately. Raw resume text is not written back from a stale profile form. Current/last-file deletion is protected; remove a non-current file to free a slot.

---

## 2. What runs where

🟦 **SYSTEM DESIGN** · Boundaries → contracts → objects → HTTP and SQL.

### HLD

High-level design explains system boundaries and data movement. Describe the diagram first, then explain why each boundary exists.

```mermaid
flowchart LR
  B[Browser: React pages] --> N[Next.js: Vercel /api proxy]
  N --> F[FastAPI: Vercel]
  F --> D[(Supabase PostgreSQL)]
  F --> L[Reasoning API: Fireworks / configured OpenAI]
  F --> M[Qwen: Modal or local RTX 3060]
  F --> G[Google REST APIs]
  F --> H[GitHub hosted MCP and selected REST]
  classDef ui fill:#172554,stroke:#60a5fa,color:#eff6ff
  classDef service fill:#451a03,stroke:#fbbf24,color:#fffbeb
  classDef data fill:#064e3b,stroke:#34d399,color:#ecfdf5
  classDef reasoning fill:#3b0764,stroke:#c084fc,color:#faf5ff
  classDef private fill:#450a0a,stroke:#fb7185,color:#fff1f2
  classDef provider fill:#1e293b,stroke:#94a3b8,color:#f8fafc
  class B,N ui
  class F service
  class D data
  class L reasoning
  class M private
  class G,H provider
```

Two Vercel projects serve the website and modular Python API; the masker is a third compute component. Routes are Python modules, not separately hosted services. GitHub stores source. Public model artifacts are packaged at build time; Supabase stores application records. Local mode uses SQLite and Docker for the website/API; RTX masking runs natively on Windows.

The backend is a **modular monolith**: one FastAPI application with feature routers and shared services. Persistent SQL state supports separate serverless instances. Hosting duration, provider availability and model/tool budgets bound each request.

| Technology | Where / how used | Permission or boundary |
|---|---|---|
| **Next.js 16, React 19, TypeScript, Tailwind** | Pages, controls, responsive themes and same-origin API proxy | Browser session cookies; provider secrets remain server-side |
| **Python 3.12, FastAPI, Pydantic** | Routing, authentication dependencies and validated request/tool schemas | Verified active user and owned records |
| **SQLAlchemy; PostgreSQL / SQLite** | Parameterized ORM queries; cloud SQL or local persistence | Backend database connection only |
| `pypdf`, `python-docx` | Extract PDF/Word text for collections and Profile | User uploads; 3 MB/file; Word ZIP expansion/macro checks |
| RapidOCR **3.10.1**, PP-OCRv4 English, ONNX Runtime | Printed-English PNG/JPEG/WebP → text inside FastAPI; user can correct it | No Google OCR grant or hosted vision API; scanned-PDF OCR is not included |
| **BGE-small-en-v1.5, ONNX Runtime, tokenizers** | Local **384-dimensional** embeddings for retrieval | Public weights packaged with API; document text is not sent to Hugging Face inference |
| **Fine-tuned Qwen, GGUF, llama.cpp** | Typed PII masking proposals; supplied weights run on Modal or local GPU | Masker sees originals; human coverage review is required |
| **Fireworks / configured OpenAI** | Reasoning, coordinator/specialist roles and function-call proposals | Backend API credentials, tested model choice and provider credit |
| **MCP SDK / Python adapters** | Protocol client/server plus deterministic provider requests | Revocable keys or delegated OAuth; transport never grants authority by itself |
| **Fernet, bcrypt, PyJWT** | Recoverable-secret encryption, password hashes and signed sessions | Separate server-only keys; details in section 7 |
| **Docker, ngrok, Cloudflare Tunnel** | Local app and authenticated model reachability | Local processes, narrow authenticated bridge and signed pairing |

### LLD

Low-level design explains a feature's contracts, objects, state changes and failure rules.

| Design detail | Existing project example |
|---|---|
| **Request/response contracts** | `ApplicationCreate`, `ApplicationUpdate`, `ApplicationOut` define API data; `Depends` supplies identity and the SQL session. |
| **Data relationships** | A User owns Applications; each Application has status events and linked follow-up proposals. The source job is looked up through `posting_id`. |
| **Use-case rules** | Tracking reuses an owned posting; deletion checks ownership and removes related records in one transaction. |
| **Module boundaries** | React page → `api.ts` → router → shared service / SQL models. Some routers query SQL directly; there is no separate repository layer. |

> [!TIP]
> **Explain Track application:** click → POST → identity/input checks → account-row lock → owned-posting lookup → existing record (200) or new Application + event (201) → commit → Tracked button. Use this example for validation, idempotency, concurrency and transactions.

### OOP and design patterns

| Concept | Actual example you can explain |
|---|---|
| **Class, object, constructor** | `AliasRegistry()` creates an instance; `__init__` initializes its own maps and counters for the request. |
| **Encapsulation** | The registry groups state with `alias`, `restore` and `resolve`. Its attributes are public Python attributes; server ownership rules enforce data access. |
| **Abstraction** | API schemas and tool contracts hide SQL/provider details from callers. |
| **Inheritance** | ORM entities inherit `Base`; `CalendarUpdate` extends `CalendarEvent`; `Settings` inherits `BaseSettings`. |
| **Polymorphism / substitution** | The planner accepts interchangeable `generate`/`execute` callables. This is mainly function-based substitution, not a custom virtual-method hierarchy. |
| **Composition** | Application history has an owned lifecycle through `Application.events`; React pages compose `AppShell`, panels and controls. |

**Patterns present:** dependency injection through FastAPI `Depends` and planner callbacks; adapter-style provider modules such as `llm.send` and connector adapters. Focused modules illustrate single responsibility; injected callbacks illustrate dependency inversion. These are concrete examples, not a claim of complete SOLID compliance or a class-based Factory/Strategy implementation.

### Backend essentials

Use this table to connect interview terms to the application. **A concept being explained here does not mean we deployed that technology.**

```mermaid
flowchart LR
  B[Browser request] --> N[Next.js API proxy]
  N --> M[Origin checks and middleware]
  M --> V[Authentication and input validation]
  V --> A[Owned router and Python service]
  A --> D[(SQL transaction)]
  A --> P[Permitted provider API]
  D --> R[JSON response and HTTP status]
  P --> R
  classDef ui fill:#172554,stroke:#60a5fa,color:#eff6ff
  classDef checks fill:#451a03,stroke:#fbbf24,color:#fffbeb
  classDef data fill:#064e3b,stroke:#34d399,color:#ecfdf5
  classDef provider fill:#1e293b,stroke:#94a3b8,color:#f8fafc
  class B,N,R ui
  class M,V,A checks
  class D data
  class P provider
```

| Topic | Plain meaning | How PersonalPilot uses it |
|---|---|---|
| **HTTP and HTTPS** | Request/response protocol; HTTPS adds TLS encryption during transport | Hosted website/API and provider calls use HTTPS. Local development uses HTTP. Transport protection is separate from stored-data encryption. |
| **REST APIs** | Resource-oriented HTTP endpoints | FastAPI exposes JSON routes such as `/api/applications`; action routes also exist for review, index and approval. |
| **HTTP methods** | GET reads; POST creates/requests an action; PUT sets configuration; PATCH updates fields; DELETE removes | Track with POST, change an application stage with PATCH, delete it with DELETE. A GET must not execute a provider write. |
| **Success status codes** | Codes tell the client what happened | 200: success/existing tracked job; 201: new record. Repeating Track returns the existing application without resetting its stage. |
| **Error status codes** | Different failures need different handling | 401: sign-in needed; 403: forbidden; 404: missing/hidden foreign record; 409: conflict; 410: expired/unavailable; 413: too large; 422: invalid input; 429: quota; 500: unexpected error; 502: upstream failure. |
| **Authentication vs authorization** | Who are you, then what may you access? | JWT plus active-user lookup identifies the account. Ownership, roles, OAuth scopes and selected-file/repo checks restrict each operation. Another user's application cannot be deleted. |
| **JWT, OAuth 2.0 and sessions** | Signed access proof; delegated service permission; continuing login state | App access JWT + rotating refresh cookie maintain the session. OAuth grants provider access; Google identity verification is separate. Details and lifetimes are in section 7. |
| **Middleware** | Code wrapping requests/responses | `main.py` applies CORS/origin checks and no-store/security headers. FastAPI dependencies perform authentication. CORS settings do not grant access to owned data. |
| **Validation and error handling** | Reject malformed input and report understandable failures | Pydantic validates API bodies; JSON Schema validates tool arguments. Expected errors use `HTTPException`; unexpected errors return a 500 reference. Expired sessions get one shared refresh/retry. |
| **Database integration / connection pool** | ORM sessions execute SQL; a pool reuses connections | SQLAlchemy connects to Supabase PostgreSQL or local SQLite. `get_db()` scopes the session. Provider connection limits can be exhausted even when storage has free space. |
| **SQL and joins** | Query/filter/aggregate rows; combine related tables | Applications join public job rows for source links. Events join owned applications for funnel counts. User filters remain part of the SQL query. |
| **Indexes and constraints** | Indexes speed matching lookups; constraints enforce data rules | Primary keys, user-ID indexes and selected unique constraints are declared in the models. Saved chats have a unique account/workspace/source key. There is no vector index for the current bounded RAG corpus. |
| **Transactions and concurrency** | Related database changes commit together or roll back | Application deletion removes its history/drafts in one transaction. PostgreSQL account-row locks serialize duplicate tracking and Saved capacity checks. A database rollback cannot undo an already completed external send. |
| **Redis and caching** | Redis is a separate in-memory store; caching reuses recent results | **Redis is not used.** Browser metadata uses a 60-second cache; encrypted SQL contacts use 120 seconds; job feeds use an hourly SQL cache. Refresh/logout invalidate relevant browser entries. |
| **Pagination** | Fetch a manageable slice rather than every result | Job search uses SQL `limit`/`offset`, 20 rows per UI page. The API allows up to 100 per request and returns the matching total. |
| **Rate limiting** | Bound requests over a time window | SQL counters enforce feature budgets across serverless instances. Conditional increments prevent concurrent callers taking the same final slot; rejection is 429. Login uses its own 15-minute window. |
| **WebSockets, polling and long polling** | Persistent two-way channel; repeated short requests; request held until a change | **The bell uses short polling every 60 seconds while visible and on focus.** Chat uses a normal HTTP request. Chat WebSockets and long polling are not implemented. |
| **Background jobs and queues** | A durable queue hands work to a separate worker | **No durable queue/worker is deployed.** Agent, OCR/index and feed work run within requests. Pending browser work can survive internal navigation; it is not a restart-proof background job. |
| **Logging and monitoring** | Record events/errors and inspect service health | SQL agent traces/feedback power Activity. Unexpected-error logs include a reference, method, path and error type. Hosting logs support diagnosis. `/api/health` reports app status/version/dialect; it is not an end-to-end provider test or an automated alerting system. |
| **Testing APIs** | Verify responses, side effects and permission boundaries | pytest/FastAPI TestClient exercise ownership, validation, quotas, transactions, privacy and duplicate guards. HTTPX mocks provider responses; separate bounded live cases verify actual integrations. See the test report. |
| **Security basics** | Protect identity, data, execution and browser boundaries | HTTPS, secure cookies, origin checks, parameterized SQL, encryption, upload limits, narrow scopes, safe rendering and exact write approvals. Full boundaries and limitations are in section 7. |

> [!IMPORTANT]
> **Idempotency:** repeating a request should not accidentally repeat its effect. Tracking reuses an existing posting per account; proposal state/revision checks protect approved writes, and uncertain Gmail sends are not blindly retried. Database transactions and provider actions have different failure boundaries.

---

## 3. Agents and tools

🟪 **AGENT EXECUTION** · Planner choices, scoped tools and human approval.

**Single flow:** one planner chooses allowed tools. **Agentic flow:** a coordinator delegates only relevant work to GitHub, Google files, Gmail/Contacts or Calendar roles, then combines their reports. Both use the selected model and the same Python permission checks. Technology saves the choice per account for the next request.

```mermaid
flowchart LR
  U[Request] --> C[Coordinator]
  C --> I[Internal Python tools]
  C --> S[Relevant service specialist]
  S --> T[Scoped Python tools]
  T --> S
  S --> C
  I --> C
  C --> R[Evidence-based reply]
  classDef ui fill:#172554,stroke:#60a5fa,color:#eff6ff
  classDef reasoning fill:#3b0764,stroke:#c084fc,color:#faf5ff
  classDef tools fill:#064e3b,stroke:#34d399,color:#ecfdf5
  class U,R ui
  class C,S reasoning
  class I,T tools
```

This is a direct Python tool loop. An LLM returns a function name plus JSON arguments; Python validates and executes it. There is no arbitrary shell, SQL or generated-code executor. Single flow allows 5 model turns; Agentic shares 8 turns, 12 total tool/delegation calls and 3 handoffs, with at most 3 turns per specialist. Extra roles can cost more time/tokens. Ambiguous writes get one clarification; required recipients/targets are never guessed.

| Internal tool | Purpose | Available in |
|---|---|---|
| `search_documents` | Scoped evidence with sources | Assistant and reviewed Lab collections |
| `search_jobs`, `get_job` | Search cache and inspect one result | Both |
| `application_summary` | Read owned application funnel | Both |
| `validate_contact` | Deterministic email syntax check, **not mailbox existence** | Both; Python restores approved Lab aliases |
| `read_memory` | Read explicitly saved preferences/notes | Assistant |
| `get_resume` | Read Profile's Current resume for job-fit evidence | Assistant; hidden from protected reasoning |

### Connections and permissions

| Connection | What tools do | Access granted |
|---|---|---|
| **Drive, Docs & Sheets** | List/import/upload selected files; read Docs/tabs/cells; propose document or cell edits | One shared `drive.file` grant: **selected or app-created files**, not the entire Drive |
| **Gmail & Contacts** | Prepare/send email, search actual saved contacts | One Gmail consent requests sending and contact lookup; tools still check each scope |
| **Calendar** | Read and propose create/update operations | Dedicated app calendar; demo events have no guests |
| **GitHub** | Enabled repos, file/code/build reads; propose branch/draft-PR edit or rename | Selected **repository** allowlist; readable files within them, not a separate single-file allowlist |

Google integrations call **direct Google REST APIs through our Python adapters**. They are not Google MCP servers. GitHub's MCP server is hosted by GitHub; our client uses it for supported file/search/branch/PR operations, with REST for selected listing/check/rename operations.

Our **own MCP server**, inside FastAPI at `/api/mcp/`, exposes only `search_documents` and `search_jobs` to external clients. Its personal bearer key is revocable and stored as a hash. Our own chats call these Python functions directly. External ChatGPT/Claude compatibility depends on their client/plan and authentication support; it has not been verified here.

> [!IMPORTANT]
> **Writes:** LLM proposal → exact review card → user approval → Python rechecks ownership, grant, target and current provider state → action receipt. Connecting does not execute anything. Docs use revision checks, Calendar ETags, Sheets compare previewed cells, and GitHub edits create a separate branch/draft PR. Gmail delivery uncertainty is shown rather than blindly retried. Stop cannot undo a completed write.

Applications are entered and updated manually. Approved tool actions and saved follow-up drafts create notifications. The visible app checks notifications about every 60 seconds and on focus. Calendar can deliver its own reminders outside the app; there is no always-on notification worker. Jobs refresh public Arbeitnow/Remotive feeds on demand with an hourly cache.

Job search's **Track application** records a posting once per account, including repeat clicks or requests from another tab. It preserves existing progress and does not submit an application to the employer. Manual entries without a posting remain separate.

Tracked postings show **Open job** in Applications, opening the original source in a new tab. Refresh updates at most 1,000 returned jobs per feed, retains older cached rows and reuses results within one hour; the page displays 20 results at a time. Search uses entered filters rather than automatically applying Profile preferences.

**Delete** on an application asks for confirmation, then removes that owned tracker entry, its stage history and saved follow-up drafts. Counts refresh afterward; the cached job and resume files remain, and the posting can be tracked again.

---

## 4. RAG, OCR and citations

🟩 **DOCUMENT EVIDENCE** · Follow a file from upload to a cited answer.

```mermaid
flowchart LR
  U[Upload / Drive import] --> P[Parse text or RapidOCR]
  P --> R[Review and approve]
  R --> C[900-character chunks / 140 overlap]
  C --> E[BGE 384-D embeddings]
  E --> D[(SQL chunks and vectors)]
  Q[Question + selected collection] --> S[Scoped hybrid retrieval]
  D --> S
  S --> A[Bounded evidence to LLM]
  A --> Z[Answer with numbered sources]
  classDef ui fill:#172554,stroke:#60a5fa,color:#eff6ff
  classDef evidence fill:#064e3b,stroke:#34d399,color:#ecfdf5
  classDef review fill:#451a03,stroke:#fbbf24,color:#fffbeb
  classDef reasoning fill:#3b0764,stroke:#c084fc,color:#faf5ff
  class U,Q,Z ui
  class P,C,E,D,S evidence
  class R review
  class A reasoning
```

Chunk overlap reduces lost context across boundaries; source offsets support exact mask alignment. Retrieval combines **85% cosine similarity + 15% keyword overlap**, with a 0.18 threshold and a bounded top set. A score is not a correctness probability. Explicit keyword mode skips query embeddings.

Attach `/collection` chips. Python retrieves from that scope before reasoning in both agent modes; an empty scope does not silently widen to all documents. Lab requires reviewed, masked excerpts. Citations display `[1]` with file titles/types and source links. OCR/embedding errors, poor extraction and missing evidence can reduce quality; no general accuracy percentage has been established.

---

## 5. Privacy Lab: what the LLM sees

🟥 **PRIVACY BOUNDARY** · Originals stay with trusted components; reasoning uses reviewed aliases.

```mermaid
flowchart LR
  O[Original text] --> Q[Trusted Qwen masker]
  Q --> V[User reviews coverage]
  V --> M[(Encrypted private map)]
  V --> L[Reasoning sees aliases]
  L --> C[Alias-based function call]
  M --> P[Python validates and restores]
  C --> P
  P --> A[Separate write approval]
  A --> T[Provider receives necessary real values]
  T --> B[Python remasks receipt]
  B --> L
  L --> F[Final masked answer]
  M --> R[Python restores owner's display]
  F --> R
  classDef private fill:#450a0a,stroke:#fb7185,color:#fff1f2
  classDef review fill:#451a03,stroke:#fbbf24,color:#fffbeb
  classDef reasoning fill:#3b0764,stroke:#c084fc,color:#faf5ff
  classDef python fill:#064e3b,stroke:#34d399,color:#ecfdf5
  classDef provider fill:#1e293b,stroke:#94a3b8,color:#f8fafc
  class O,Q,M private
  class V,A review
  class L,C,F reasoning
  class P,B,R python
  class T provider
```

Example: the model sees `[EMAIL_1]`, proposes an email using that alias, and Python restores the reviewed recipient before execution. The provider needs the real address to send mail; the reasoning model receives a masked receipt. The map is never a reasoning tool argument.

Labels must align exactly with the input and approved registry. Unknown/introduced values are rejected; a missed name needs review correction. Each new Lab message requires fresh review. Scoped aliases avoid collisions between documents. Restoration only replaces labels the model actually returns; it cannot restore an omitted value or perform arithmetic on hidden numbers.

> [!WARNING]
> **Trust boundary:** normal Assistant sends original context to the reasoning provider. Lab trusts our backend, SQL and masker; hosted Modal Qwen also sees original text. Fresh external reads, saved memory and raw Current-resume lookup remain withheld from Lab reasoning. Encrypted storage does not make PII detection perfect or the system end-to-end encrypted against its operator.

---

## 6. OAuth registration: owner setup, then user consent

🟧 **DELEGATED ACCESS** · The owner registers; each user authorizes their own resources.

One Google registration and one GitHub registration can serve multiple users. Each user still signs in/consents with their own account; tokens and selections stay separate.

| Setup | Owner configures once | User does |
|---|---|---|
| **Google identity** | Web OAuth client, consent screen, exact callback; verify Google identity tokens | Sign in; identity alone does not connect Drive/Gmail |
| **Google tools** | Enable Drive, Docs, Sheets, Gmail, People, Calendar and Picker APIs; save client secret server-side | Connect relevant card, then choose permitted files |
| **Google Picker** | Browser API key restricted to Picker/API and approved website referrers; correct project number | Select up to 30 files together, then import/review |
| **GitHub** | Registered app, client ID/secret, callbacks and narrow permissions | Authorize account and enable allowed repositories |

Current Google project: **`data-engineering-careerlens`**, number **`1071492276624`**. The GitHub registration admin account used for this setup is **juliprema00@gmail.com**; each user still authorizes their own account. API activation is an owner project setting, separate from user OAuth consent.

| Exact callback | Production | Local |
|---|---|---|
| **Google identity/tools** | `APP_ORIGIN/api/drive/callback` | `http://localhost:3000/api/drive/callback` |
| **GitHub** | `APP_ORIGIN/api/github/callback` | `http://localhost:3000/api/github/callback` |

> [!NOTE]
> `APP_ORIGIN` means the deployed website's HTTPS origin, without a trailing slash. Substitute the actual origin in each provider console; deployment addresses are kept out of this public guide.

Google JavaScript origins must also include the matching website origin. OAuth state is single-use/expiring; Google uses PKCE and exact callback checks. GitHub expiry/refresh credentials rotate under locking. Testing-mode Google grants can expire after seven days for relevant scopes; public sensitive scopes may need provider verification. Disabled APIs are not fixed by reconnecting. A changed personal email does not automatically recreate or transfer an app registration.

---

## 7. Security and session flow

🟥 **SECURITY** · Identity, authorization, encryption and their limits.

| Control | What is actually implemented |
|---|---|
| **Passwords** | SHA-256 prehash → salted bcrypt; hashes cannot be decrypted |
| **App access token** | **HS256** JWT, normally 15 minutes; pinned algorithm and required issuer, audience, subject, type and expiry checks |
| **App refresh token** | Random opaque value, normally 7 days; only hash stored; single-use rotation and logout revocation |
| **Google identity** | **RS256** signature verified against Google's public JWKS, plus issuer/audience/nonce/verified-email checks |
| **Cookies** | HttpOnly, production Secure, SameSite=Lax; no session tokens in localStorage |
| **Browser/API boundary** | HTTPS, same-origin Next proxy, explicit origin checks and rejection of cross-site writes |
| **Recoverable secrets** | Fernet authenticated encryption for provider keys/tokens, private maps, chats and proposals; separate encryption/JWT secrets |
| **Ownership** | Current SQL user and user-ID filters for files, collections, proposals, chats and provider grants; administrator role does not grant another user's Saved replay |
| **Tool safety** | Name allowlists, JSON schemas, bounded calls, exact approvals and untrusted-content instructions |
| **Login abuse control** | SQL counter: 10 attempts per normalized-email hash per fixed 15-minute window |
| **Browser rendering** | ReactMarkdown without raw-HTML execution; baseline anti-framing/CSP/no-sniff/permissions headers |

**Refresh flow:** request includes access cookie → API verifies JWT and active user → a 401 triggers one shared browser refresh request → server atomically rotates the refresh token → original request retries once. Concurrent requests in the same tab share the refresh promise; expired/revoked grants require login.

> [!IMPORTANT]
> Our JWT uses a shared symmetric signing secret, **not an app public/private-key pair**. Google identity uses asymmetric signing: Google keeps its private key and we verify with public JWKS. Signing detects tampering; it does not encrypt the JWT payload. Fernet encryption is a separate mechanism.

SQL credentials stay in FastAPI. Supabase RLS is enabled without per-user public data-API policies; the privileged backend connection must enforce ownership. Original document text/chunks and resume files are not all individually encrypted by this app. Traces can contain missed private values. Provider authorization, backups and platform security still matter. This is not an independently audited security product; password-account MFA, verified-email/reset flows and automatic secret rotation are not provided.

---

## 8. Database, memory and retention

🟨 **DATA LIFECYCLE** · Where state lives, how much is kept and when access expires.

| Data | Storage / lifetime |
|---|---|
| **Users, profiles, resumes, jobs, applications** | Owned SQL records; Current resume text mirrors the selected file |
| **Collections/documents/chunks/embeddings** | Original/reviewed text, vectors and encrypted mappings; remain until removed |
| **Recent chats** | Latest **12 Q&A pairs**, 30-day rolling access; each ask sends the last **6 pairs + new message** |
| **Saved chats** | Encrypted `KeptDemo`; no timed expiry, up to 30/account and 512 KB JSON each; latest 12 pairs, not unlimited transcripts |
| **Live Lab maps / proposals** | 20-minute execution window; expiry cannot be bypassed by opening history |
| **Optional Lab replay** | Encrypted original/masked/restored demo details for 30 days; old receipts do not repeat actions |
| **Browser metadata cache** | 60 seconds, 32 account-scoped model/tool/collection entries; refresh/mutations/logout invalidate it |
| **Contact / job caches** | Encrypted SQL contact cache 120 seconds; public feed cache about one hour |

Opening Saved continues the normal chat composer; it makes no tool/model call by itself. Recents and Saved scroll separately; Saved entries do not duplicate in Recents. In-app navigation preserves pending browser work; reload can lose unsaved/in-flight UI state. Expiry cleanup is request-driven, not a guaranteed deletion scheduler. Long-term access needs the database **and encryption key**; deleting a chat is not a full account-erasure operation.

**Save chat** copies the completed owned conversation and action receipts into encrypted SQL storage; it makes no model calls. Live Privacy Lab saves use the current completed flow directly. The button confirms Saved only after the server accepts the write; network or server startup can still add delay.

---

## 9. Local startup, tunnels and deployment

🟦 **OPERATIONS** · Launchers, GPU reachability and hosted releases.

| Launcher | Result |
|---|---|
| `start-personalpilot.bat` | Full local website `:3000`, API `:8000` and masker; Docker runs app services |
| `start-masker.bat` | Masker bridge `:8011` and authenticated tunnel for the deployed app; native Windows CUDA on compatible RTX hardware |
| `stop-masker.bat` | Stops this project's model bridge and tunnel; keeps stored files/volumes |

> [!IMPORTANT]
> The launcher starts background processes; closing its terminal does not reliably stop them. Use the stop BAT. The computer must remain awake/online. Runtime health distinguishes detected NVIDIA hardware from **verified GPU offload during inference**. CPU fallback uses Docker when selected/needed.

ngrok's free account-assigned address survives restarts; its configured auth token stays private. Current documented free allowances are **1 GB/month** and **20,000 requests/month**, subject to provider changes. Cloudflare Quick Tunnel is the no-account fallback, with a changing URL. Signed timestamp/URL pairing registers the tunnel with the hosted backend; health/masking still require the bridge bearer token. It is not SSH and does not expose an unauthenticated llama.cpp server. Rerun the launcher after restarting the computer; normal ngrok reconnection does not require editing Vercel variables.

The website and API use separate Vercel projects. Current releases use Vercel CLI; a Git push stores source but automatic deployment is not assumed. Secrets live in ignored environment files or encrypted owner settings; production variables stay server-side. Keep cloud SQL/encryption credentials stable and back them up securely. Model weights are local/deployment artifacts, not extra copies in SQL.

---

## 10. Limits and practical troubleshooting

🟧 **CAPACITY & RECOVERY** · Separate app quotas from provider and hosting limits.

| App limit | Current value |
|---|---|
| **Assistant/Lab asks** | 50/day/account, shared across chats/models |
| **Cloud masks / approved writes / OCR / model tests** | Separate 50/day buckets |
| **Local masks** | 50/day normal user; 100 owner |
| **Contact lookup / masker health** | 100/day / 120/day |
| **Profile files / documents / chunks** | 3 resumes; 30 documents; 3,000 chunks/account |
| **Upload / Lab input / ask input** | 3 MB/file; 1,800 characters for masking; 4,000-character chat message |

> [!WARNING]
> Daily app counters reset at **00:00 UTC / 05:30 IST**. Provider credits, requests, tokens, storage and hosting limits are separate; an available app slot does not guarantee provider credit. Supabase's nominal free database allocation is 500 MB; actual usage and provider plans must be monitored. Free service availability cannot be guaranteed indefinitely.

| Symptom | Check |
|---|---|
| **Redirect mismatch** | Exact Google/GitHub callback, origin and selected OAuth project |
| **API disabled / permission denied** | Owner API activation, user scopes and selected file/repo access |
| **Empty RAG result** | Ready/indexed state, OCR text, selected collection and query wording |
| **Tool budget reached** | Narrow to one repo/file or two services; model switching does not remove run limits |
| **Mask missed a value** | Correct/review the proposal; unchanged text does not prove privacy |
| **Uncertain write timeout** | Inspect receipt/provider state before retrying |
| **Local masker offline** | Start BAT, computer awake, ngrok/token/health and hosted pairing |

---

## 11. Trace a feature in code

🟦 **CODE MAP** · Start at the screen and follow the request through each layer.

| UI action | API family (under `/api`) | Main files |
|---|---|---|
| **Sign in / refresh / logout** | `/auth/*` | `routers/auth.py`, `core/security.py`, `lib/api.ts` |
| **Profile resumes** | `/resume/upload`, `/resume/versions`, `/resume/versions/{id}/activate`, `/resume/download`; `/profile/from-resume` | `ProfileResumes.tsx`, `routers/resume.py`, `profile.py` |
| **Ask / stop / history / Saved** | `/agents/ask`, `/agents/runs/{id}/stop`, `/conversations`, `/demos` | `assistant.py`, `agent_runtime.py`, `demo_library.py` |
| **Collections / OCR / index** | `/collections`, `/documents/*`, `/drive/import` | `documents.py`, `ocr.py`, `rag.py` |
| **Mask / review / replay** | `/privacy/preview`, `/privacy/review`, `/privacy/replays` | `lab.py`, `masking.py`, `privacy.py` |
| **Grants / provider writes** | `/connectors/*`, `/github/*`, `/actions/{id}/approve` | `connectors.py`, `connector_tools.py` |
| **Models / agent mode / MCP** | `/settings/llm/*`, `/agents/flow`, `/mcp/` | `settings.py`, `llm.py`, `mcp_server.py` |

Full request schemas are available at `/docs` on the configured API origin. Read `frontend/src/app/`, then `lib/api.ts` → proxy → `backend/app/main.py` → router → service → SQL models. Tests exercise ordinary permission and ownership checks; live provider cases are listed separately in the test file.

> [!TIP]
> **Terms:** RAG adds retrieved evidence; fine-tuning changes weights. Embeddings represent text as vectors; cosine compares direction. A token is a model text unit; a tool call is structured intent, not execution. OAuth delegates access; JWT proves an app session; encryption hides recoverable values; hashing stores one-way checks. MCP standardizes tool transport. A coordinator plans; specialists have narrower roles; Python remains the authority.
