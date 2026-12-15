# PersonalPilot: demo and code map

A personal assistant for documents, career tasks and connected accounts. Its main engineering problem is controlling the boundary between a reasoning model and real private data/actions.

**Interview pitch:** “I built an assistant that retrieves evidence from my collections and uses tools from accounts I connect. Standard mode supports ordinary work. A protected version demonstrates my fine-tuned masking model: Python stores an encrypted alias map, sends reviewed masked context to the LLM, validates its tool calls and restores only approved values. Writes remain review proposals until I approve the exact content.”

## Five-minute demo

1. **Integrations → AI models:** choose from the live catalogue dropdown, then test and save. Unavailable requests can fall back to another tested model. The choice is stored against your account in SQL and applies to all AI pages. Owner-only Advanced settings hold shared keys/defaults.
2. **Documents:** create Interview notes; upload or paste a short synthetic policy. Upload/import also builds its search index. Review extracted OCR text when relevant.
3. **Assistant:** type `/inter`, choose the collection and ask “What is the retention period? Cite the source.” Open the source and actual tool trace. Standard mode sends original context.
4. **Privacy Lab:** type `/` to select the same reviewed collection, enter a task and click Mask & review. The task and Qwen spinner appear in the conversation. Inspect/correct/validate the masked proposal, review coverage, then click Send masked text → LLM in that turn. Inspect the masked output and restored answer; optionally replay the completed run. The animation makes no extra inference calls.
5. **Connected action:** after account consent, ask for a document edit, event or email draft. Open the returned proposal, inspect account/target/content, tick review and approve. GitHub file changes produce a new branch and draft PR. Do not claim a preview/build succeeded until the provider reports it.
6. **Dashboard → More insights:** show SQL metrics, role/location filters and CSV. Notifications holds pending actions, calendar reminders and results.
7. **Account menu → Technology map:** select a category/logo to explain where each component runs and find its source. Login offers the Windows desktop preview; native launch verification is still pending.

Use synthetic records during a public interview. An approved masking proposal can still miss entities. Lab calls it a source-aligned proposal, not a guarantee of privacy coverage. Qwen missed “vikram” in an informal introduction; a narrow guard now blocks selected unchanged self-introductions until corrected. Other entities still require review. Request timings are measured in the UI; earlier real samples took roughly 41–57 seconds including startup, not a measured average.

## Deployment wiring

```mermaid
flowchart TD
  Desktop[Electron Windows client] --> Web
  Browser[Browser] --> Web[Next.js on Vercel]
  Web -->|server-only API_BACKEND_URL| API[FastAPI on separate Vercel project]
  API --> DB[(Supabase PostgreSQL)]
  API --> RAG[Python OCR / chunking / BGE / retrieval]
  RAG --> DB
  API --> LLM[Fireworks or OpenAI reasoning]
  API --> Qwen[Authenticated Modal Qwen masker]
  API --> Google[Google APIs with user grants]
  API --> Client[Outbound MCP client]
  Client --> GitHub[GitHub hosted MCP]
  External[External MCP client] --> Server[Our read-only MCP server]
  Server --> API
```

Frontend and backend are two projects with two URLs. The frontend proxy calls FastAPI; FastAPI knows the frontend URL for CORS and OAuth redirects. Database/model credentials stay server-side. GitHub-to-Vercel integration only deploys source; FastAPI code makes actual Supabase/Modal calls.

## Buttons, endpoints and Python

All backend paths below start with `/api`.

| UI action | Endpoint | Implementation / storage |
|---|---|---|
| Model list/test/save | `GET /settings/llm/catalogue`, `POST /settings/llm/test-selection`, `PUT /settings/llm/preference` | `routers/settings.py`, `services/llm.py`; tested config + per-user `AppSetting` |
| Create/rename/remove collection | `/collections`, `/collections/{id}` | `routers/documents.py`, `services/collections.py`; `Collection`, `CollectionDocument` |
| Upload/import/index | `/documents/upload`, `/drive/import`, `/documents/{id}/index` | parse/OCR → original text + preview → chunk/embedding tables; own-user checks |
| Review private fields | `POST /documents/{id}/approve` | exact source-span validation; encrypted mapping on `Document` |
| Ask/continue/delete chat | `POST /agents/ask`, `GET /conversations`, `GET/DELETE /conversations/{id}` | `routers/assistant.py`; shared bounded planner; mode and document scope fixed per conversation |
| Mask input | `POST /privacy/preview`, `POST /privacy/review` | `routers/lab.py` → `services/masking.py` → Qwen → alignment + narrow missed-name guard → encrypted `MaskingPreview`; correction repeats checks |
| Browser-to-desktop sign-in | `/auth/desktop/start`, `/auth/desktop/request/{ticket}`, `/auth/desktop/authorize`, `/auth/desktop/exchange` | `routers/desktop.py`; five-minute challenge, explicit account approval, one-use proof exchange; no tokens in callback |
| Technology map | `/technology` page | Static typed metadata in `lib/technology.ts`; no inference/API cost |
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

## RAG

```mermaid
flowchart LR
  File[PDF / DOCX / text / image] --> Parse[Parser or RapidOCR helper]
  Parse --> Original[Private original text]
  Original --> Chunk[900-character chunks / 140 overlap]
  Chunk --> Embed[BGE-small-en-v1.5 / 384 dimensions]
  Embed --> SQL[(Chunk vectors in SQL)]
  Question[Question] --> QE[Same local query embedder]
  QE --> Retrieve[85% cosine + 15% keyword]
  SQL --> Retrieve
  Retrieve --> Mode{Mode}
  Mode --> Standard[Original excerpts]
  Mode --> Protected[Approved document aliases]
  Standard --> Reason[Reasoning with citations]
  Protected --> Reason
```

Both embedding and OCR run inside FastAPI. Hugging Face is not called for user text/image inference. RapidOCR is the Python library; `extract_image_text()` is our helper. Printed English PNG/JPEG/WebP works; scanned PDF OCR and direct image chat remain outside this release.

An explicit empty collection returns no evidence; it never widens to all documents. Every selected collection/document and every model-requested search is checked against the signed-in user. A scope change starts a new conversation, preventing prior evidence from silently leaking into a different selection.

## Protected data boundary

```mermaid
sequenceDiagram
  participant U as User
  participant P as FastAPI / Python
  participant Q as Fine-tuned Qwen
  participant DB as PostgreSQL
  participant L as Reasoning LLM
  U->>P: Original task
  P->>Q: Request masking proposal
  Q->>P: Typed aliases
  P->>P: Validate exact source spans and narrow missed-name guard
  P->>DB: Encrypt original / masked / alias map (20 min)
  P->>U: Review masked coverage
  U->>P: Approve this preview
  P->>DB: Persist complete run registry before reasoning
  P->>L: Reviewed masked input + tools
  L->>P: Tool call using aliases
  P->>P: Validate tool, schema, ownership and aliases
  P->>P: Resolve only needed approved values
  P->>L: Masked evidence / proposal status
  L->>P: Masked answer
  P->>U: Restore approved aliases + actual trace
```

Private values live in Python memory during execution and encrypted SQL records for persistence. They are never put in the LLM’s alias map or browser storage. The authenticated user can inspect their own mapping in the Lab trace. Unknown/expired aliases are rejected. Different document labels are remapped through one run registry to prevent collisions.

| Record | Lifetime / boundary |
|---|---|
| `MaskingPreview` | User-scoped access expires after 20 minutes; later previews clean expired rows |
| Protected conversation | Expires with the reviewed preview; the Lab starts a separately reviewed run for each task |
| Standard conversation | Original exchanges encrypted at rest; rolling 30-day access expiry; last 6 exchanges in model context, last 12 retained |
| Document mapping | Approved spans/values encrypted and retained with the file |
| `ActionProposal` | Exact immutable target/content, encrypted; expires after 20 minutes; one approval execution |
| Credentials | Encrypted server-side; never sent to the reasoning model |

New external read results are not automatically privacy-approved. Protected runs use reviewed collections and safe write-proposal tools; fresh Drive/GitHub/Contacts reads are available in Standard mode. Resume reads are exposed only in the separate Resume workspace. Saved memory notes stay in Standard mode unless placed in a reviewed collection. To protect new source material, import/review it first. This limitation avoids pretending automatic redaction is perfect.

Masking a number removes the model’s ability to calculate with that value. Keep non-private facts visible or add a specific trusted aggregate tool; do not ask the model to guess hidden amounts. There is no arbitrary Python/SQL execution sandbox.

## Tools, approvals and MCP

Assistant history is filtered by privacy mode and task; Resume and protected chats do not appear in the ordinary Assistant sidebar. Lab has its own collapsible history, with a 20-minute access window. Pending requests and review state persist in account/mode-scoped browser memory across in-app navigation, and clear on logout/account change or full reload. Saved answers can reopen while valid; a detailed live trace is not reconstructed from old history. The last 12 exchanges are saved and the last 6 are used as model context.

The shared `validate_contact` tool provides an immediate alias-remapping demo without needing a Google grant: Python restores the approved email, checks syntax and returns only aliases/status to the protected model. It is also usable in Standard mode, and never sends email or verifies mailbox existence.

One planner implementation has Assistant and Resume task configurations; Privacy Lab uses the restricted Assistant configuration, at most five reasoning steps/four tools per step, repeated-call detection, JSON schemas and user-scoped access. Connected tools are included only when that user has the required credential. Keys remain shared owner configuration; model selection remains personal.

Google reads/writes use official APIs through HTTPX, not a claimed Google-hosted MCP. GitHub repository files/search/branch/PR operations use its hosted MCP; repository listing, revision checks, build-status reads and rename use fixed GitHub REST adapters. Our separate MCP server exposes only its two read tools to external clients.

Email proposals allow up to five recipients and send separate messages. A send is logged as uncertain before the request; a timeout stops the batch without a duplicate retry. Docs use required revision IDs, Sheets compare previewed cells before writing (not an atomic transaction across users), and Calendar updates use ETags. GitHub checks source SHA, writes a new branch and opens a draft PR. Partial provider failure is marked Needs review rather than silently retried.

Calendar events/reminders belong to the dedicated PersonalPilot calendar. The website refreshes on focus/while active; Google delivers configured popup reminders when the site is closed. No minute-precision Vercel background scheduler is promised.

## Practical limits

Free hosts can sleep, pause, throttle or change terms. The backend’s OCR/embedding assets nearly fill the Vercel bundle limit; no new heavy SDK, broker, Redis, GPU daemon or scheduler was added. Current source limits include 30 documents/user, 3 MB uploads, 3,000 chunks/user and 1,800-character Qwen previews. Provider credits and quotas still apply.

See [the architecture guide](BUILD_AND_INTERVIEW_GUIDE.md), [security controls](SECURITY.md) and [connector setup](CONNECTOR_SETUP.md) for user authorization steps and [50 interview questions](INTERVIEW_50.md) for concise answers. External write paths are provider-mocked in automated tests; actual account consent and end-to-end write checks remain necessary before claiming them as live-verified.

## Four button-to-function examples

1. **Upload inside a collection:** `FilePicker` → Documents `upload()` → `uploadFile()` → Next `/api` proxy → FastAPI `documents.upload()` → `parse_upload()` or `extract_image_text()` → `add_document()` + `attach_document()`. The UI then posts `/documents/{id}/index` → `rag.index_document()` → `chunk_text()` + `embed()` → `DocumentChunk` rows.
2. **Choose/Test a model:** `ModelBrowser.testAndUse()` → `/settings/llm/test-selection` → provider catalogue check + `llm.test_configuration()` (chat and forced tool probe) → `LLMConfiguration` + personal `AppSetting`. `assistant.ask()` reads that preference. `llm.chat()` uses a tested fallback if needed; `remember_used_config()` saves a successful fallback.
3. **Ask with a collection:** `AssistantWorkspace.send()` → `api.ask()` → `/agents/ask` → `document_scope()` → `llm.chat()` → returned `search_documents` request → `run_tool()` → `rag.retrieve()` → cited evidence → LLM answer → authenticated UI. Protected mode renders reviewed aliases before the evidence crosses the reasoning boundary.
4. **Approve a write:** a `propose_*` tool calls `connectors.propose()` and returns an ID → React `ActionReview` fetches `/actions/{id}` → user reviews → `/actions/{id}/approve` → `execute_proposal()` claims the proposal once, checks account/revision/permissions and invokes the real Google/GitHub operation. The proposal itself is not proof that the action ran.

The current Modal deployment in `model-deployment-check/modal_service.py` uses CPU (2 cores / 8 GiB), a model volume, no minimum warm containers and an authenticated HTTP bridge. Its 4B inference/cold-start latency is real; the UI does not pretend a spinner means each internal tool phase is streaming.
