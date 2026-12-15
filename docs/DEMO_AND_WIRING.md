# PersonalPilot: demo and interview map

## The problem and a credible pitch

“I built a personal workspace for resumes, private notes and job applications. It retrieves relevant evidence before asking a reasoning model, protects reviewed sensitive values with aliases, and lets trusted Python validate tool calls. Users inspect citations and approve drafts. The same reviewed search functions are available to external clients through MCP.”

The personal use case is comparing a job with a resume and interview notes, preparing an evidence-based draft, and reviewing application updates. The same architecture can support professional document-assistance workflows. This implementation is a personal workspace with user-owned records; it is not an enterprise tenant system or a certified privacy product.

## Demo in five minutes

1. **Dashboard:** real SQL counts and an activity grid. Empty history stays empty; no demo metrics are invented.
2. **Documents:** upload a short synthetic policy, interview note or image of printed English text. Images are converted to text in the backend; check/correct extracted text first. Open **Review**, use **Suggest masking with Qwen** for text up to 1,800 characters, check the proposal, approve it and build its index.
3. **Assistant:** choose **AI model** above the chat. Ask “What is the retention period in my policy? Cite the evidence.” Open its source and tool-call details. Ask a follow-up to show conversation context.
4. **Resume draft:** choose this task in the chat or open Resume. Show that a proposed version does not replace the active version without approval.
5. **Privacy lab:** use the synthetic contact example. Run Qwen masking, review the result and run the protected workflow. Replay **How it works** using the completed trace. An illustration is explicitly labelled; replay itself makes no API calls.
6. **Connections:** open **AI models → Browse available models**. Every signed-in user can refresh the live Fireworks/OpenAI catalogue, search models, and **Test & use this model**. Test success saves a selectable configuration and this browser's user-specific choice without changing workspace primary/backup defaults. MCP keys remain user-owned.
   The shared catalogue uses the configured server-side key without revealing it. Tests re-check availability, validate both a short chat and a synthetic tool call, and have a persistent limit of 10 attempts per user per UTC day. Key editing and shared primary/backup activation remain owner-only. The chat toolbar and composer stay fixed within the viewport; only the conversation region scrolls, and the prompt grows with its text rather than manual resizing.

Optional: after real Google consent succeeds, demonstrate Drive import and Gmail **Sync inbox → review suggestion → approve**. A Google login alone grants neither mailbox nor file access.

## How the components connect

```mermaid
flowchart TD
    UI[Next.js website / sidebar / chat] --> Proxy[Same-origin API proxy]
    Proxy --> API[FastAPI routes and verified identity]
    API --> DB[(Supabase PostgreSQL)]
    API --> RAG[Python RAG service / local BGE embeddings]
    RAG --> DB
    API --> Planner[Bounded LLM tool loop]
    Planner --> Tools[Schema-checked Python tools]
    Tools --> RAG
    Tools --> DB
    API --> Masker[Authenticated Modal / fine-tuned Qwen]
    API --> Google[Google OAuth / Drive and Gmail APIs]
    MCP[External MCP client + scoped key] --> Server[Our MCP server inside FastAPI]
    Server --> Tools
```

| Feature | UI → endpoint | Python implementation |
|---|---|---|
| Dashboard | `GET /api/workspace/summary` | `routers/workspace.py`: user-scoped counts, 182 UTC activity days in a full-width 26-week grid; no profile creation |
| Google sign-in | `GET /api/auth/google/signin` → existing `/api/drive/callback` | `routers/google_login.py`: browser-bound state, PKCE, signed ID-token verification, nonce/audience/issuer/expiry checks |
| Link existing account | Connections → `POST /api/auth/google/link` | Authenticated linking; same verified email; preserves existing user ID and role; no automatic merge by email |
| Upload / review / index | `/api/documents/upload`, `/{id}/approve`, `/{id}/index` | `routers/documents.py`, `services/privacy.py`, `services/rag.py` |
| Image text correction | `PATCH /api/documents/{id}/image-text` | `services/ocr.py` extracts text during upload; corrections reset privacy approval and delete the stale index |
| Chat | `POST /api/agents/ask` | `routers/assistant.py` → `services/llm.py` → `services/tools.py` |
| Continue chat | `/api/conversations`, `/{id}` and `conversation_id` on ask | Encrypted `AssistantConversation`; owner checks and optimistic revision check |
| Masking demo | `POST /api/privacy/preview`, `/workflow` | `routers/lab.py`, `services/masking.py`, `services/privacy_workflow.py` |
| Model choice / tests | `GET /api/settings/llm`, `GET /catalogue`, `POST /test-selection`; owner credentials use `POST /catalogue`, `/{id}/test` | `routers/settings.py`, `services/llm.py`; keys stay server-side |
| Gmail review | `/api/applications/sync-inbox`, `/inbox-candidates/{id}/review` | `routers/inbox.py`; on-demand read, rules, explicit approval, SQL events |
| MCP | `/api/mcp` | `mcp_server.py`; real stateless MCP transport and hashed per-user bearer keys |

FastAPI uses **APIRouter** to organize HTTP routes, **Pydantic** to validate input, and **Depends** to supply a verified identity and a database **Session**. SQLAlchemy ORM classes map Python objects to SQL tables. HTTPX calls the fixed provider and Google endpoints. React updates the UI from returned JSON.

## Agents, tools and MCP: exact scope

There is **one bounded planner implementation**, with two task configurations:

- `assistant`: `search_jobs`, `get_job`, `search_documents`, `get_resume`, `application_summary`, `read_memory`.
- `resume_tailor`: `get_resume`, `get_job`, `search_jobs`, `search_documents`.

The loop allows at most five LLM iterations and four tool calls per iteration. Function names and JSON schemas are allowlisted, repeated calls are detected, and ownership comes from verified identity rather than model arguments. It cannot execute arbitrary Python or arbitrary SQL.

The Privacy Lab is a separate constrained workflow. Its `validate_contact` tool checks email syntax after resolving approved aliases. It does not verify mailbox existence or send email. If the LLM skips a required check, the workflow fails instead of presenting an unexecuted tool result.

**MCP exposes exactly two read tools:** `search_documents` and `search_jobs`. Our internal agent calls shared Python functions directly. Drive and Gmail use Google's APIs, not a third-party hosted Google MCP server. MCP is useful when another compatible client wants access to this reviewed knowledge; it is not the source of answer quality.

## RAG and the three models

1. Parse text → chunks of about **900 characters**, with **140-character overlap** and source offsets.
2. Run **BGE-small-en-v1.5** inside the backend: **384-dimensional** vectors. Text is not sent to Hugging Face inference to create embeddings.
3. Filter ownership in SQL. Agent/MCP document search also filters approval before ranking.
4. Rank with **85% cosine similarity + 15% keyword overlap**, apply a score threshold and retrieve a small evidence set. This is exact scoring for a capped personal collection, not an ANN index.
5. Render approved masked spans from the retrieved original passages, send them to the reasoning model and return citations.

The **fine-tuned Qwen3.5-4B GGUF** proposes masking spans; the **reasoning LLM** chooses tools and drafts answers. They have different jobs. Private model weights on Hugging Face are stored artifacts; the active masking runtime is Modal or the configured laptop fallback. For image ingestion, a small public **RapidOCR / PP-OCRv4 English** model runs on the backend CPU; about 12.4 MiB of ONNX weights are bundled and no image pixels are sent to the reasoning LLM.

The BGE adapter uses ONNX Runtime, the original tokenizer, CLS pooling and L2 normalization. It replaced a general-purpose embedding wrapper to reduce deployment dependencies. Lossless archives fit the current Vercel bundle limit; BGE expands into memory rather than exhausting temporary disk. The migration check found identical vectors for 16 representative passage/query inputs, including long truncated text. That verifies compatibility, not general retrieval accuracy.

## Exactly where the alias mapping lives

```mermaid
sequenceDiagram
    participant U as User
    participant P as Trusted Python
    participant Q as Fine-tuned Qwen
    participant D as Private database
    participant L as Reasoning LLM
    participant T as Approved function
    U->>P: Original text
    P->>Q: Masking request
    Q->>P: Masked proposal
    P->>P: Compare original and proposal; validate exact spans
    P->>D: Encrypt label ↔ original pairs
    P->>U: Masked text for review
    U->>P: Approve and run
    P->>L: Masked text + allowed tool schemas
    L->>P: validate_contact(email_alias="[EMAIL_1]")
    P->>P: Check schema, ownership, expiry and approved alias
    P->>T: Resolve original email and check its format
    T->>P: Private result
    P->>L: Result containing aliases and validation status
    L->>P: Final answer using aliases
    P->>U: Restore known aliases for the authorized user
```

Python has the original text and the masking proposal, so it reconstructs pairs by source alignment **immediately after masking**, before the reviewed text reaches the reasoning LLM. The LLM does not create or receive the private map. Alignment proves correspondence; it does not prove all sensitive entities were found.

| Scope | Storage and lifetime |
|---|---|
| Privacy Lab | `MaskingPreview.encrypted_payload`: original, proposal, validated masked text and mapping; access expires after 20 minutes; later previews remove expired rows |
| Documents | `Document.encrypted_mapping`: approved values and source spans, retained with the document; original text is in the private database |
| Conversations | `AssistantConversation.encrypted_payload`: alias map and last 12 exchanges; six exchanges are sent as masked history; access expires 24 hours after the last successful turn; a later new chat removes expired rows |
| Request execution | `AliasRegistry` holds decrypted approved values in trusted Python memory; unknown aliases fail validation |
| Activity traces | Masked prompts, masked answers, tool details, latency and model; no alias registry is sent to the reasoning model |

Different documents can both use `[EMAIL_1]` internally. When retrieved together, Python imports values into one conversation registry: different values get different labels; identical kind/value pairs reuse a label. Labels remain consistent across follow-up questions.

## Authentication, caching and boundaries

- Google sign-in requests identity scopes only. Existing signed-in password users can link their matching Google account directly from the Google button or Connections. A logged-out existing account enters its password once, then continues Google linking automatically. Google consent for Drive (`drive.file`) and Gmail (`gmail.readonly`) stays separate. People without a Google account can use email/password.
- App sessions use short-lived HttpOnly access cookies and rotating hashed refresh tokens. The browser caches verified identity for navigation, not credentials.
- Public jobs use an hourly database cache. The embedding model stays cached in a warm process. There is no Redis, Kafka, Airflow or Celery requirement.
- Light/dark preference is stored locally; sidebar and chat use the same theme tokens.
- Schema setup uses a PostgreSQL transaction-scoped advisory lock when tables or row-security settings need initialization. Ready schemas take a read-only fast path, avoiding duplicate table/type creation and repeated DDL during concurrent serverless cold starts.
- PDF, DOCX, TXT, Markdown, PNG, JPEG and WebP uploads are supported. Images use text extraction followed by correction, masking review and RAG; original image bytes are not retained in document storage. This supports questions about printed English text in screenshots, not arbitrary scene/chart interpretation. OCR may misread text. Uploads are capped at 3 MiB, images at 12 megapixels, with at most five OCR uploads per normal user per UTC day.
- Fine-tuned masking can miss entities. Human review and measured detection/answer-quality evaluation remain necessary. Feedback is reviewed evaluation data, not automatic retraining.
- Modal and the backend/database are trusted infrastructure that receive original values when needed. “Masked before the reasoning provider” does not mean “all data stays on the laptop.”

## What makes the project strong

Demonstrate one complete task with its source evidence, actual tool trace, privacy boundary and reviewed output. Then show test evidence and measured limitations. Avoid claiming a multi-agent swarm, enterprise compliance, perfect masking, arbitrary SQL generation, general visual reasoning or guaranteed multi-year free hosting.

For detailed revision, use [the architecture guide](BUILD_AND_INTERVIEW_GUIDE.md) and [50 interview questions with answers](INTERVIEW_50.md).

## Verified in this update

- 48 backend tests and 7 browser-session cache tests passed; frontend lint and production build passed.
- Hosted synthetic tests passed for cited RAG, follow-up context, normal-user model selection, MCP initialize/list/call and the actual Modal Qwen → alias-only LLM → `validate_contact` → restored-answer flow.
- Hosted image upload → English OCR → privacy approval → embedding/retrieval → cited answer passed. Test accounts were removed.
- Desktop light/dark layouts, mobile navigation and the visible normal-user model selector were inspected in the deployed browser.
- Actual Google account consent and Gmail inbox sync remain a separate live-user verification step. Automated login tests validate identity checks and linking rules; they do not replace real consent.

Evidence: `deployment/ui-refresh-check.json`, `deployment/image-upload-result.json`, and `deployment/embedding-native-check.json`. These contain synthetic check results, not credentials.
