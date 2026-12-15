# PersonalPilot Workspace — understand the project

Read this once, then open the linked code. [50 interview questions](INTERVIEW_50.md) is a separate revision sheet.
For the current sidebar/chat demo, Google login and precise mapping lifetimes, start with [Demo and wiring](DEMO_AND_WIRING.md).

## 1. Explain it in 30 seconds

“I simplified an existing career application into a Python-first assistant for documents, resumes and job applications. It retrieves evidence using a self-hosted embedding model, uses bounded agent tools, and exposes read-only knowledge tools through MCP. A privacy lab demonstrates alias-only tool calls: trusted Python authorizes the call and resolves original values, while the external LLM sees reviewed aliases. Users inspect citations, traces and drafts before approving changes.”

This is a working personal application with explicit limits. The supplied fine-tuned masking model has missed entities in tests; do not claim perfect privacy or production compliance.

## 2. Deployment and model roles

```mermaid
flowchart TD
    U[Browser: Next.js on Vercel] --> P[Same-origin API proxy]
    P --> A[FastAPI on Vercel]
    A --> DB[(Supabase PostgreSQL)]
    A --> E[BGE embedding model inside backend]
    A --> L[Fireworks or approved reasoning provider]
    A --> M[Authenticated Modal masking endpoint]
    M --> V[(Private GGUF weight volume)]
    A -. fallback after Modal failure .-> T[Authenticated laptop tunnel]
    T --> LM[Local masking runtime]
    A --> G[Google Drive and Gmail APIs]
```

| Role | Model/location | Purpose |
|---|---|---|
| Embeddings | BGE-small-en-v1.5, 384 dimensions; ~64 MiB bundled with FastAPI | Turn text into retrieval vectors; documents/questions are not sent to HF inference |
| Image text extraction | RapidOCR / PP-OCRv4, about 12.4 MiB of public ONNX weights bundled with FastAPI | Extract printed English text from PNG/JPEG/WebP; review/correct text before masking and RAG; no raw image reasoning |
| Masking | Supplied Q4_K_M GGUF, ~2.8 GB; private Modal Volume or laptop | Propose sensitive-text replacements; requires validation and review |
| Reasoning | Any signed-in user can browse, test and select a Fireworks/OpenAI model | Plan approved tool calls and compose answers from masked context |

Downloading public weights is different from sending text to an inference API. Vectors are still private data. The local GGUF and the separately described HF GGUF have different hashes; do not describe them as identical artifacts.

## 3. The folders to learn

| Folder/file | Read it for |
|---|---|
| `frontend/src/app/` | Each page and its click handlers |
| [`frontend/src/lib/api.ts`](../frontend/src/lib/api.ts) | Fetch requests, cookies, one shared refresh attempt |
| [`frontend/src/app/api/[...path]/route.ts`](../frontend/src/app/api/[...path]/route.ts) | Thin same-origin proxy; forwards to FastAPI |
| [`backend/app/main.py`](../backend/app/main.py) | App creation, lifespan, routers, browser-origin checks |
| `backend/app/routers/` | HTTP endpoints: validate requests, authenticate, call services |
| `backend/app/services/` | Retrieval, aliases, LLM connections, masking and approved tools |
| [`backend/app/models.py`](../backend/app/models.py), [`workspace_models.py`](../backend/app/workspace_models.py) | SQLAlchemy tables and relationships |
| [`backend/app/mcp_server.py`](../backend/app/mcp_server.py) | Actual stateless MCP transport and user-scoped keys |
| `deployment/`, `scripts/` | Local Docker stack, tunnel pairing, hosting configuration and smoke checks |
| `model-deployment-check/` | Masking runtime, Modal deployment and runtime contract tests |

## 4. Button → endpoint → function → data

All paths below start with `/api`. OpenAPI lists the complete schema at the backend’s `/docs`.

| Existing UI action | Endpoint | Python entry → next call | Data/service |
|---|---|---|---|
| Sign in | `POST /auth/login` | `routers/auth.py:login` → `core/security.py` | `users`, hashed `refresh_tokens`; HttpOnly cookies |
| One-time owner setup | `POST /auth/bootstrap` | `auth.py:bootstrap` → token comparison + transaction | `users`, singleton setup marker |
| Save profile | `PATCH /profile` | `profile.py:update_profile` | `user_profiles` |
| Upload / save resume | `POST /resume/upload`, `/resume/save` | `resume.py` → `core/resume_parser.py` → `_activate` | New `resume_versions`; active profile mirror |
| Prepare AI resume draft | `POST /agents/ask` | `assistant.py:ask` → `llm.chat` → `tools.run_tool` | Own active resume; inactive proposed version |
| Activate version | `POST /resume/versions/{id}/activate` | `resume.py:activate_version` → `_activate` | Exactly one selected active version |
| Preview / export PDF | `GET /resume/download?fmt=pdf` | `resume.py:download_resume` | Original PDF bytes or ReportLab text template |
| Refresh jobs | `POST /jobs/refresh` | `jobs.py:refresh` → fixed public-feed URLs | Cached `workspace_jobs`; hourly refresh metadata |
| Search jobs | `GET /jobs/search` | `jobs.py:search` → `search_rows` | Parameterized SQL filters and real source links |
| Track application | `POST /applications` | `applications.py:create_application` | `applications` + append-only `application_events` |
| Connect Gmail / sync | `GET /auth/google/connect`, `POST /applications/sync-inbox` | `inbox.py` → `drive.begin_connect`, `google.access_token`, `fetch_messages` | Read-only Google OAuth; encrypted review candidates |
| Approve inbox suggestion | `POST /applications/inbox-candidates/{id}/review` | `inbox.py:review` | Own application/event; deduplicated message key |
| Add document | `POST /documents/upload`, `/documents/text` | `documents.py` → parser / `add_document` | Original text + encrypted alias mapping |
| Approve masking | `POST /documents/{id}/approve` | `documents.py:approve` → `privacy.validate_masked_source` | Exact source-span alignment; explicit approval |
| Build index | `POST /documents/{id}/index` | `documents.py:index` → `rag.index_document` → `embed` | Overlapping chunks + 384-value vectors |
| Test retrieval | `POST /documents/search` | `documents.py:search` → `rag.retrieve` | Own SQL-filtered chunks; cosine + keyword score |
| Ask assistant | `POST /agents/ask` | `assistant.py:ask` → `llm.chat` → `tools.run_tool` | Bounded tools, evidence, aliases, trace |
| Connect / import / upload Drive | `/drive/connect`, `/drive/import`, `/drive/upload` | `drive.py` → `services/google.py` → fixed Google endpoints | Separate delegated `drive.file` grant; own selected files |
| Remember / forget note | `POST /memory`, `DELETE /memory/{id}` | `documents.py:remember`, `forget` | Explicit user-owned `memory_notes` |
| Masking model preview | `POST /privacy/preview` | `lab.py:preview` → `masking.mask_text` → source validation | Modal first; configured authenticated laptop fallback |
| Review and ask LLM in lab | `POST /privacy/workflow` | `lab.py:workflow` → `privacy_workflow.run_reviewed_workflow` → `validate_contact` | Own unexpired encrypted preview; alias-only model context and tool results |
| Explore analytics / CSV | `GET /analytics/dashboard`, `/analytics/export` | `analytics.py:dashboard`, `export` | Parameterized SQL filters, distinct event counts, cohorts, Wilson intervals and user-scoped CSV |
| Retained structured tracker-draft endpoint | `POST /privacy/contact-demo` | `lab.py:contact_demo` → tested LLM → alias validation | Own application; encrypted review proposal; separate from the current free-text lab |
| Approve follow-up draft | `POST /privacy/proposals/{id}/commit` | `lab.py:commit_proposal` | Idempotent tracker event; does not send email |
| Browse / test / select LLM | `GET /settings/llm/catalogue`, `POST /settings/llm/test-selection` | `settings.py` → `llm.py` | All signed-in users; server-only key; fresh availability and chat/tool tests; 10 tests/day |
| Manage provider defaults | `POST /settings/llm`, `/{id}/test`, `/{id}/activate` | `settings.py` → `llm.py` | Owner-only credential changes and workspace primary/backup |
| Inspect / rate answer | `GET /logs`, `POST /feedback` | `assistant.py:logs`, `feedback` | Masked traces and reviewed feedback, not auto-training |
| External MCP client | `POST /mcp` through proxy | `mcp_server.py` → same permission-checked Python tools | Bearer key limited to its owner’s read tools |

The page calls `api.*` or `request()` in the frontend. The FastAPI route then calls a Python service. A service uses SQLAlchemy for SQL or HTTPX for a fixed external API. The returned JSON updates React state.

## 5. RAG: follow one question

```mermaid
flowchart LR
    D[Upload or Drive import] --> C[Extract text and chunk with overlap]
    C --> E[Embed in trusted backend]
    E --> S[(Store chunks and vectors)]
    Q[Original user question] --> QE[Embed question locally in backend]
    QE --> R[Filter by user and rank evidence]
    S --> R
    R --> P[Render approved masked spans]
    P --> L[External reasoning LLM]
    L --> A[Answer with source citations]
```

Chunks are approximately 900 characters with 140-character overlap and original offsets. Retrieval filters ownership in SQL **before** ranking. Vector mode combines cosine similarity (85%) and keyword overlap (15%); keyword-only mode is an explicit option. This small collection uses exact Python scoring, not an ANN/vector-database claim. The configured cap is 3,000 chunks per user.

For an agent tool query, approved aliases are resolved inside Python before private retrieval. Only approved masked excerpts enter the external LLM context. A citation identifies document ID and chunk ordinal. Review quality with representative questions; a score alone is not proof of correctness.

## 6. Privacy and tool-call logic

```mermaid
sequenceDiagram
    participant U as User / trusted UI
    participant P as Trusted Python
    participant M as Fine-tuned Qwen masker
    participant D as Private encrypted map
    participant L as External LLM
    participant T as Approved tool / SQL
    U->>P: Text or saved-profile example
    P->>M: Original text through trusted model connection
    M->>P: Masking proposal
    P->>P: Exact source validation + known-contact safeguards
    P->>D: Save user-scoped label pairs, expiry 20 minutes
    P->>U: Show masked text for review
    U->>P: Approve text and select tested model
    P->>D: Read own unexpired map
    P->>L: Masked context and allowed tool schemas
    L->>P: Tool name + alias-only arguments
    P->>P: Validate schema, ownership and approved aliases
    P->>T: Resolve only required values and execute
    T->>P: Private result
    P->>L: Re-masked tool result
    L->>P: Final answer containing aliases
    P->>U: Restore known aliases for the authorized user
```

`AliasRegistry` holds decrypted values inside trusted Python. Reviewed document mappings persist encrypted with original character spans. The lab stores validated source/label pairs encrypted in `MaskingPreview`, scoped to the caller and inaccessible after 20 minutes. Expired rows are purged when a later preview runs. Continued chats keep their aliases and masked exchanges together in encrypted `AssistantConversation` records with a rolling 24-hour access expiry. The last six exchanges provide model context, while twelve are retained for the UI; expired conversations are removed when a new chat succeeds. Cross-chunk private spans are masked even when a chunk cuts through an entity. Unknown aliases or rewritten source text fail validation.

The current lab runs the actual GGUF masker first, then exact source alignment and known-contact safeguards. The user reviews the result before an LLM can receive it. `validate_contact` accepts only approved email/name aliases, resolves them inside Python and checks email syntax; it does not verify mailbox existence or send email. Its result is re-masked before the LLM composes the final answer. The private mapping and resolved tool values are excluded from model context and trace logs. Detection coverage still needs evaluation and human review.

## 7. Data, classes and caching

| Group | Main ORM classes | Purpose |
|---|---|---|
| Identity | `User`, `RefreshToken`, `UserProfile` | User role, hashed passwords, rotating hashed refresh tokens, profile |
| Career | `ResumeVersion`, `Application`, `ApplicationEvent`, `JobPosting` | Versioned resume, tracking history and real job cache |
| Knowledge | `Document`, `DocumentChunk`, `MemoryNote` | Original/reviewed text, encrypted mapping, vectors, explicit notes |
| Connections | `LLMConfiguration`, `GoogleCredential`, `DriveCredential`, `OAuthState`, `MCPAccessKey` | Encrypted provider/Google secrets; hashed short-lived state and MCP keys |
| Inspection | `AgentTrace`, `Feedback`, `FollowupProposal`, `MaskingPreview`, `Notification`, `UsageBucket`, `AppSetting` | Masked runs, short-lived encrypted maps, feedback, draft proposals, own-user alerts, daily budgets and owner settings |

Other useful classes: Pydantic request/response models validate JSON; `AliasRegistry` manages aliases; `MaskingRuntime` manages and validates one llama.cpp process. FastAPI `Depends` injects the database session and verified identity. SQLAlchemy maps Python classes to tables.

There is no Redis/Celery/Kafka requirement. Public jobs have an hourly database cache. The embedding model instance uses `lru_cache(maxsize=1)` inside a warm backend process. Model files are bundled for cloud startup. Explicit notes are memory, not automatic long-term chat profiling. Notification refresh happens on focus/open, rather than a permanent polling loop.

The frontend's `lib/session.ts` shares the last verified user in browser memory so page navigation does not block on another session check. It shares concurrent checks, revalidates after 60 seconds on navigation/focus, and clears on logout or a confirmed expired session. A background failure preserves the last verified UI; backend endpoints still verify cookies and database roles on every request. No token is stored in browser storage, and server-rendered snapshots contain no cached user identity.

The older structured follow-up endpoint is retained for tracker drafts. Its `[CONTACT_1]` and `[APPLICATION_1]` are record references, whereas the current lab demonstrates direct field aliases such as `[EMAIL_1]`. The main lab animation shows Qwen → masked output, with a private mapping branch → LLM → Python remapping → optional contact tool → re-masked result → restored answer.

## 8. Local startup and cloud fallback

- Run `start-personalpilot.bat`: PowerShell starts Docker if needed, creates private configuration, builds the three runtime containers, prepares a private model volume and starts a tunnel.
- Website: `http://localhost:3000`; API: `http://localhost:8000`; model bridge: localhost port `8011`, protected by a bearer token.
- The first setup downloads images and copies/verifies the existing GGUF into a Linux Docker volume. Later starts reuse it. `-Cpu` forces CPU; `-NoTunnel` runs only local mode; `-Stop` stops this project without deleting data volumes.
- The tunnel URL is registered using a timestamped HMAC with a scoped pairing key. It can update only the authenticated model endpoint. Hosted requests still try Modal first.
- Current laptop driver 566.07 does not satisfy the tested CUDA 12.8 image. CPU mode was tested; GPU mode needs a compatible driver/runtime and is not claimed working here.
- A laptop must be awake, online, and running Docker/tunnel for hosted fallback. Local SQLite data is separate from cloud PostgreSQL. External reasoning and Google APIs still need internet.

## 9. What to demonstrate and what to qualify

Show: upload → privacy approval → index → retrieval scores → cited answer → tool trace → follow-up draft → explicit save → SQL tracker. Then show model catalogue/test/activation, MCP initialize/list/call, and the animated trace replay.

Google Drive/Gmail permission grants and real-account consent need a live check. Gmail sync is read-only, on demand, last 30 days/max 50 messages, and proposes updates for review. No emails or job applications are submitted automatically. Edited PDF export uses a simple template, not arbitrary LaTeX compilation. Feedback does not automatically retrain a model. No provider promises three years of free hosting.
