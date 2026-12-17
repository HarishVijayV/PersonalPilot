# 50 interview questions and answers

Updated: 17 December 2026. These answers describe the implemented source, not guaranteed provider availability or perfect model accuracy. Read [the architecture guide](BUILD_AND_INTERVIEW_GUIDE.md) for diagrams and [the security section](BUILD_AND_INTERVIEW_GUIDE.md#11-security-controls-and-trust-boundaries) for limits.

## Product, architecture and agents

1. **What problem does PersonalPilot solve?**
   It helps a person use their documents and connected accounts with grounded answers and reviewed actions. Privacy Lab demonstrates how a reasoning model can use aliases instead of original private fields.

2. **What makes this more than a chatbot wrapper?**
   The engineering includes local ingestion/OCR/embeddings, scoped SQL retrieval, a bounded tool planner, delegated integrations, action approvals, encrypted alias remapping, evaluation feedback and deployed cost limits. A demo should show a complete tested task, not just name these components.

3. **Why separate Assistant, Resume and Privacy Lab?**
   Assistant handles normal document/connected-account tasks. Resume has focused instructions and version activation. Lab adds reviewed masking to the Assistant runner so the user can inspect the private boundary without adding that latency to every ordinary task.

4. **Is the backend a set of microservices?**
   No. It is one modular FastAPI application with routers and reusable services, plus a separate Qwen inference deployment. There is no Kafka/Airflow/Redis/Celery worker in the active web app.

5. **How do frontend and backend communicate?**
   Browser code calls same-origin `/api/...`; Next's catch-all route forwards to FastAPI using server-only `API_BACKEND_URL`. FastAPI uses approved frontend origins for browser checks and OAuth callbacks. They are two Vercel projects, not one process.

6. **How would you trace a Send button?**
   `AssistantWorkspace.tsx` calls `api.ask()` in `lib/api.ts`. The Next proxy forwards `POST /api/agents/ask`; `routers/assistant.py:ask()` verifies identity/scope, runs the planner, calls the selected model/tools, stores the encrypted conversation/trace and returns the answer for React to render.

7. **What do FastAPI, APIRouter, Depends and Pydantic do?**
   FastAPI is the HTTP app. APIRouter groups endpoints. Depends supplies verified claims and the SQL session. Pydantic validates typed request bodies. Async functions await provider I/O; synchronous CPU helpers can run in a thread pool.

8. **How is Python connected to SQL?**
   SQLAlchemy ORM classes define tables; `get_db()` supplies a session and queries bind parameters. Dashboard snapshots discard a broken connection and retry the read once; external actions are not replayed by that recovery. Supabase hosts PostgreSQL in deployment; local mode supports SQLite. User/collection filters remain necessary on every relevant query.

9. **Did you build the agents with LangChain or LangGraph?**
   No. The runtime uses direct Python chat/tool-call loops and JSON schemas. Technology Map lets each account choose Single flow or Agentic flow for both Assistant and Privacy Lab. Agentic flow has a coordinator plus on-demand GitHub, Google files, Gmail/Contacts and Calendar specialists; each has scoped tools and returns a report to the coordinator. They use the same selected model, not separate hosted services. Resume stays single. Privacy Lab adds masking/remapping in both modes; Assistant uses original context.

10. **Which internal tools can Assistant use?**
    `validate_contact`, `search_documents`, `search_jobs`, `get_job`, `application_summary` and Standard-only `read_memory`. Python executes them directly. `get_resume` and `edit_resume` are reserved for Resume. The Tools menu uses authenticated `GET /api/agents/tools?workspace=...`; all tools supported in that chat remain visible with service logos and connection status. Its `available` flags and chat execution share `planner_functions()`, so showing an unconnected tool does not grant access. Connect links open the matching service card. Choosing an available example fills the message without running a tool. GitHub requires one-time owner OAuth-app configuration before per-user authorization; PersonalPilot's optional MCP access keys serve external AI clients and are unrelated to that login.

11. **What tools does the Resume configuration have?**
    Five tools: `get_resume`, `edit_resume`, `get_job`, `search_jobs` and `search_documents`; no Google/GitHub tools. The assistant reads the selected editor version. Exact edits preserve untouched source and save an inactive draft for review; only the user activates it. Manual Save creates an active version. PDF-to-LaTeX reconstructs source, not the original layout. Native GPU `start-masker.bat` can also compile LaTeX with Tectonic in an offline, non-root Docker job through the authenticated tunnel. Choose Auto, Local LaTeX or Clean PDF in the Document view. The launcher updates the cached standard font sizes; offline/source failures are labelled, with a Unicode ReportLab fallback in Auto; `.tex` export remains available. Keep up to 30 versions. Resume allows 6,000 output tokens per call versus 1,800 for ordinary chat; changing models cannot fix every bad source or truncation.

12. **How do you stop uncontrolled agent loops?**
    Single/Resume allow five model turns; Agentic shares eight across the coordinator and specialists. Both cap total tool/delegation calls at 12 and four per response; Agentic allows three handoffs and three turns per specialist, with no recursive delegation. Final turns summarize evidence rather than start more tools. A tool ambiguity gets one clarification round; a vague follow-up uses safe optional defaults or stops if a required target is still missing. Recipients/files/private values are never guessed. Stop aborts the browser request immediately and requests backend cancellation; it cannot undo completed actions. Duplicate-call detection, scoped schemas and daily budgets also apply. More roles can cost more tokens/time; they are not automatically better. There is no arbitrary Python/shell/SQL execution tool.

13. **Does an LLM function call actually run the function?**
    The LLM returns a name and JSON arguments. Python checks the name, schema, user access and aliases, then calls the implementation. In Lab, approved aliases are restored only inside trusted code and results are masked again before further reasoning.

## MCP and Google integrations

14. **Why use MCP here?**
    It standardizes tool discovery, schemas and calls across an external client/server boundary. It is useful for GitHub's existing server and exposing our reviewed search to other clients. Internal Python calls do not benefit from an extra network hop merely to claim MCP usage.

15. **What does your own MCP server expose?**
    Only `search_documents` and `search_jobs` at `/api/mcp/`, inside FastAPI. A personal revocable bearer key is stored as a hash. Documents returned through this endpoint are approved/masked; private maps are not returned to the external client.

16. **Which external MCP server do you use?**
    GitHub hosts `https://api.githubcopilot.com/mcp/`. Our adapter initializes a session, checks tools and performs permitted file/search/branch/PR operations. Selected repository listing/revision/build checks and rename use GitHub REST. The user must connect and enable repositories first.

17. **Are Google Drive/Gmail tools hosted MCP tools?**
    No. We wrote Python adapters calling official Google REST APIs with delegated tokens. Our LLM-facing tool schemas wrap those adapters; calling a function a tool does not make its transport MCP. The adapter uses fixed official service hosts: Docs, Sheets and People do not share the older www.googleapis.com URL prefix. A wrong Contacts prefix caused a real 404 and was corrected. Contact suggestions now match the first 1,000 saved contacts by name/email, with a 120-second encrypted, account/credential-scoped SQL cache. Phone-only contacts and recent Gmail correspondents are excluded; up to 10 matches return.

18. **Why doesn't Google login connect every Google service?**
    Login proves identity through OpenID Connect. File/mail/contact/calendar access requires separate delegated OAuth scopes. One Google account can grant them all, but signing in is not blanket authorization.

19. **Why does one Gmail connection show three capabilities?**
    Connect Gmail requests `gmail.readonly`, `gmail.send` and `contacts.readonly` together in one Google consent flow. The three rows show inbox reading, approved sending and People API contact lookup. The callback requires all scopes, verifies the Google account and atomically updates three encrypted per-user records sharing that mail/contacts grant. Partial consent cannot falsely mark all three connected. Drive/Picker keeps its separate Drive-only token. Disconnect Gmail removes its three stored records without deleting Drive/Calendar connections. Legacy individual endpoints remain available for existing read-only flows.

20. **Can one registered app serve many users? Is access delegated?**
    The owner registers one application per provider/environment and stores its client ID/secret server-side. Every user then authorizes their own Google/GitHub account; they do not create another OAuth app. Their tokens and repository/file access remain separate. API activation in Google Cloud is also required; successful OAuth consent does not enable the Drive/Docs/Sheets/People/Calendar APIs. Google Testing mode needs intended test users, and public sensitive/restricted scopes can need verification. Google already has a registration here; GitHub requires its own OAuth App registration. This is delegated access, not Google Workspace domain-wide delegation. Drive uses `drive.file`: existing files are selected once, not before every question. Picker additionally needs a website/API-restricted browser key. Calendar is limited to an app-created calendar. Full registration links, exact callbacks and the user/token/approval flowchart are in guide section 15.

21. **Explain a Google Connect click through callback.**
    Backend creates expiring single-use state and PKCE, redirects to Google's consent page, receives the code at an exact registered callback, exchanges it and checks granted scopes. Tokens are encrypted in SQL against the signed-in user/purpose. An incorrect redirect URI is provider configuration, not a chat-model failure.

22. **Are the app refresh token and Google refresh token the same?**
    Our opaque hashed refresh token renews our 15-minute access JWT and rotates once used. Google's encrypted refresh token obtains short-lived Google API access tokens. Expiring GitHub tokens also have their own encrypted refresh token: the REST and hosted-MCP adapters renew near expiry and persist the rotation before the actual operation. A database lock/conditional update protects concurrent GitHub refreshes; failures never replay repository writes automatically. Provider revocation or refresh expiry requires reconnect, while website login can still work separately.

23. **Is connecting enough to use every tool?**
    The relevant grant makes those connector schemas available to Assistant; enabled Google APIs, valid provider access, file selection/repository allowlists and runtime checks still apply. Drive/Docs/Sheets share one card and file grant; their tools stay separately labelled. Disconnecting that shared grant affects all three. Lab withholds fresh external reads. Writes always need an exact proposal approval. The same grants also power explicit UI features such as Drive import and inbox sync.

24. **How do approved writes avoid duplicate or stale changes?**
    Proposals are immutable, encrypted, user/account scoped and expiring; approval uses a conditional SQL claim. Docs check revisions, Calendar uses ETags, GitHub checks source SHA and creates a branch/draft PR. Sheets compare previewed cells but are not atomic across other editors. Uncertain email delivery is not retried automatically.

## RAG, NLP and data

25. **What is your RAG pipeline?**
    Parse/OCR → store text → chunk with offsets → local embeddings → scope-filtered hybrid retrieval → original or approved masked excerpts → reasoning answer with citations. When a collection/document is attached, Python automatically retrieves it before reasoning, even for a general question. The first result counts toward the shared tool budget; it needs no extra LLM turn. Further search remains optional within the same scope. Lab sends only reviewed aliases, with the private map saved before reasoning.

26. **How do you chunk documents, and why overlap?**
    About 900 characters with 140 overlap, preferring word boundaries. Overlap reduces lost context around boundaries. Original start/end offsets support correct masking of spans that cross chunk edges. These are engineering defaults, not proven optimal for every dataset.

27. **Which embedding model and output size do you use?**
    BGE-small-en-v1.5 through our ONNX CPU adapter, with normalized 384-dimensional vectors. The same runtime embeds passages and queries. It is distinct from the Qwen masker and the hosted reasoning model.

28. **Do embeddings make unmasked data safe to send anywhere?**
    No. Vectors are not anonymization and can leak information. Our embedding/OCR inference runs within FastAPI; weights are packaged from public artifacts, so user text is not sent to Hugging Face inference. Originals and vectors are still private database data.

29. **How does retrieval rank passages?**
    Vector mode scores 85% cosine similarity plus 15% query-token overlap, accepts scores above 0.18 and returns a bounded top set. API keyword-only mode avoids embedding use when explicitly selected. A score is not a calibrated correctness probability.

30. **How do collections prevent accidental scope widening?**
    Python verifies owned collection/document IDs and resolves membership. An attachment requires a first scoped search; selecting an empty collection produces an explicit empty scope, not all files. The reasoning policy requires citations or a clear missing-evidence response. Changing scope starts a new conversation. Without selection, the existing API can search all owned ready documents.

31. **Why store vectors in SQL JSON rather than a vector database?**
    The personal corpus is bounded to 30 files/3,000 chunks per user, so simple SQL storage plus Python ranking keeps deployment small and portable. Resume history also has a 30-version cap, but originals still use SQL bytes. At larger scale I would measure latency and consider pgvector/indexed search, not claim the current scan scales indefinitely.

32. **How would you measure retrieval and answer quality?**
    Build a held-out set of questions with relevant chunks and expected facts/citations. Measure Recall@k/MRR for retrieval, then factual/citation correctness and abstention for answers. Current integration checks prove specific synthetic flows; they are not a published overall accuracy benchmark.

33. **How are images and PDFs processed?**
    `parse_upload()` extracts text from supported PDFs/DOCX/text. `extract_image_text()` wraps RapidOCR 3.10.1 with PP-OCRv4 English for PNG/JPEG/WebP. OCR text can be reviewed/corrected. Direct image chat and scanned-PDF OCR are outside this release; do not claim every provider model supports vision.

## Masking, storage and model behavior

34. **What is the fine-tuned model's job?**
    The supplied Qwen3.5-4B model replaces private spans with typed aliases while preserving ordinary text. The application integrates its GGUF artifact; this repository alone does not establish a training dataset, training method or accuracy score. Exact source validation and coverage review guard its use. Alignment proves unchanged text/valid spans, not complete detection: Qwen missed “vikram” in a short introduction. A narrow self-introduction guard now blocks selected misses until correction; it is not a general detector or accuracy benchmark.

35. **Where does the model run, and how can the deployed app use a laptop?**

    The configured local path now uses a fixed, free ngrok account-assigned address. Starting the BAT again reconnects the same address; it does not need pasting after each restart. Its token is protected with Windows DPAPI outside the project, its official executable signature is checked, and traffic inspection is disabled. Free limits include 1 GB outgoing traffic and 20,000 HTTP requests/month.

    `stop-masker.bat` stops this project's bridge, GPU worker and tunnel. Closing the completed start window keeps background services running; shutdown/sleep makes Local unavailable until restarted. The signed registration and authenticated-health checks below apply to both ngrok and the Cloudflare fallback.
    A private Hugging Face repository stores the approximately 2.71 GB Q4_K_M model weights. Authenticated Modal runs inference through llama.cpp on 2 CPU cores / 8 GiB, scaling to zero. The latest missed-name preview took 30.35 seconds server-side; earlier real requests took roughly 41–57 seconds including startup; the UI measures each request, and this small sample is not a reliable average. A model repository with no inference provider is not automatically a working endpoint. Privacy Lab offers Auto (Modal then enabled laptop on failure), Modal-only and Local-only. `start-masker.bat` starts just the local bridge/tunnel; `start-personalpilot.bat` starts the complete localhost app. Cloudflare Quick Tunnel is not SSH: its HTTPS URL can change on recreation, so the launcher registers the current origin with HMAC-SHA256 and a 120-second timestamp check. The backend probes bearer-authenticated health before saving the URL and encrypted bridge token. The launcher reuses only verified tunnels, replaces stale ones automatically and registers changed URLs without a Vercel environment edit or redeployment. Fresh DNS/routing gets bounded retries; the deployed backend can verify readiness even when laptop DNS is delayed. If automatic registration fails, the BAT prints its URL for Technology Map’s owner/operator-only manual pairing. The server verifies an allowlisted HTTPS origin and authenticated health, preserves existing settings on failure, and never sends the bridge token to the browser. This fallback cannot repair public DNS failure; the configured ngrok path avoids creating a new temporary address on each restart. Online pairing failure is shown separately from local bridge startup failure. The laptop must stay awake. Ngrok and the Cloudflare fallback are trusted transport intermediaries. Connection checks make no inference calls; GPU labels require a matching live NVIDIA compute-process PID/UUID and VRAM evidence. Windows WDDM needs the same PID’s dedicated GPU performance counter because NVML reports memory as N/A; installing an RTX card alone is insufficient. The bridge starts/closes the model per request; health can show last used compute, not a permanently loaded GPU model. A real deployed-to-laptop CPU preview took 24.56 seconds for one short synthetic contact sample after cloud quota was exhausted; this is not an average. The later Windows CUDA 12.4 path ran a real synthetic preview in 9.09 seconds on RTX 3060 with verified GPU metadata. Its binary/runtime downloads are SHA256-checked; no driver change was needed. Full local mode runs web/API in Docker and the GPU bridge on Windows loopback; the CPU option runs the bridge in Docker.

36. **Where is the alias map stored, and when?**
    `MaskingPreview.encrypted_payload` stores original/proposal/masked text and alias pairs after source validation, before reasoning. Python builds `AliasRegistry.values` in memory and saves `run_values` before each external reasoning call. The authenticated user may inspect it in Lab; the reasoning LLM never receives the map. Live previews expire after 20 minutes. Optional encrypted `PrivacyReplay` history keeps original/masked/tool/remapped details for 30 days from the latest archived reply. Continuing requires fresh masking/review; old previews and approvals keep their deadlines.

37. **What if two documents both contain PERSON_NAME_1?**
    Approved document spans are mapped through one run registry, which assigns consistent run aliases based on values/types. It does not concatenate independent per-document maps and assume labels are globally unique. Retained source offsets preserve exact text alignment.

38. **How does restoration work if the model doesn't repeat a label?**
    Python restores exact approved labels that actually occur in tool arguments/answers and rejects unknown labels. If a reply contains no labels, there is nothing to restore. For a clear demo, request a named introduction or contact-format check; do not fabricate tool calls or inject names merely to make the animation interesting.

39. **What if salary or another hidden number is needed for arithmetic?**
    An alias hides the quantity, so the model cannot calculate from it. Keep appropriate non-private quantities visible or add a specific authorized Python aggregate tool. The current project does not solve arbitrary computations over fully hidden values.

40. **Which protected workflows work, and what is restricted?**
    Reviewed task text/collections, contact syntax validation, cached jobs, application summary and reviewed write proposals use the protected runner. Fresh Drive/GitHub/Contacts/Calendar reads and raw saved memory stay hidden; Resume is separate. Five retained real Lab cases cover email sending, cited RAG/contact restoration, jobs/funnel, Doc/Sheet edits and a Calendar specialist update. All captured reasoning inputs/results used aliases; Python restored approved values. Three of five Qwen candidates needed review correction. One email was verified in sender Sent; recipient Inbox access was not tested. This proves those controlled cases, not perfect masking or arbitrary mailbox verification. File/event names can be restored and resolved inside trusted Python; this does not expose fresh file contents to the reasoning model.

41. **What memory and cache systems exist?**
    SQL notes, encrypted chat history, account-scoped browser memory, a shared refresh promise, 60-second model/tool metadata cache, warm OCR/BGE runtimes and hourly SQL job cache. No Redis or unlimited lifelong memory. In-app navigation preserves pending work; reload loses in-flight UI state; logout clears it. Every chat request sends **last 6 question–answer pairs + current message**, with **latest 12 pairs retained**. Ordinary history lasts 30 days. Saved chats use encrypted `KeptDemo` records with no timed expiry (30/account, 512 KB JSON each), normal composers and automatically saved follow-ups, even after source cleanup. Lab keeps masked reasoning context and requires fresh review for each new message. Viewing never executes tools or renews old approvals. Saved sources stay out of Recents; Unsave gives 30-day recent access in last-activity order. Years of access require preserving the database and encryption key.

42. **Where do job postings and initial results come from?**
    Public Arbeitnow and Remotive APIs, cached in SQL with deterministic IDs. The default page shows cached posts ordered by fetch recency; optional profile preferences are not automatically applied. Refresh respects the hourly cache; it is not LinkedIn scraping or a continuously running scheduler.

43. **How does Sync inbox work?**
    With Gmail read permission it reads up to 50 matching messages from the last 30 days, classifies stages with deterministic subject/snippet rules and stores encrypted candidates. The user reviews a match/stage before updating the tracker. It is not an LLM reading the entire mailbox or silently applying updates.

44. **What makes the analytics meaningful?**
    SQL-derived tracker counts, funnel/stage timing/activity and cached-job distributions, with normalized role/location filters and CSV export. Charts reflect actual available data. They are descriptive analytics, not a prediction model or proof of the complete job market.

## Security, reliability and next steps

45. **Do your JWTs use public/private keys?**
    Our own access JWT uses a long server-only HS256 shared secret, a fixed algorithm and required subject/type/issuer/audience/time claims. One backend issues/verifies it. Google identity uses RS256 with Google's public JWKS. Asymmetric keys/JWKS for our own JWT would become useful if independent services needed verification.

46. **What protects sessions and cross-user data?**
    HttpOnly/Secure production/SameSite cookies, signature/expiry checks, current active-user lookup, hashed refresh tokens with atomic rotation, SQL login/usage limits and ownership filters. Browser identity caching only improves navigation; it does not authorize backend calls. Logout revokes refresh; an already-issued access JWT can remain valid until its short expiry.

47. **What security claims would you avoid?**
    No perfect anonymization, zero trust in the database operator, per-user RLS policies, full WAF or independent audit is claimed. Schema setup enables table RLS, but the privileged SQL backend still requires ownership checks. Fernet encrypts maps/tokens/proposals/chat payloads, while original document columns remain usable SQL text. Source alignment cannot detect every missed private entity, and an approved provider must receive real values to perform an action.

48. **What happens when Fireworks removes a selected model?**
    Integrations lists the live catalogue; selection requires chat/tool tests and is saved per user. During failure the runner tries up to three previously tested configurations: same-provider/same-key candidates and explicitly configured backups. A successful fallback becomes that user's choice and is labelled. No automatic switch to an arbitrary untested or supposedly free model is promised.

49. **Do thumbs-down ratings automatically fine-tune the model?**
    No. Ratings/comments are review data. For improved span masking, curated source/span/alias examples and supervised tuning are the first practical experiment; preference tuning needs real ranked examples, while reinforcement learning is unnecessary without a justified reward/task. Measure a held-out masking/task set before deployment and never assume this describes the supplied model's unverified training recipe.

50. **What is tested, what is pending, and can it stay free?**
    Automated checks cover auth, ownership, tools, alias boundaries, replays and cache isolation. Real checks covered protected self-email delivery, GitHub branch/draft-PR edits, OCR/RAG and Resume conversion. The test PR was closed and its branch deleted. After owner API activation, real Google file edits/import/upload, Contacts lookup and Calendar create/update/readback passed. A real two-specialist Doc-to-email-proposal case also passed without sending. The user also verified Google Picker Ctrl-selection of two files; the UI showed both imported and searchable. One RAG response timed out; history recovered the answer and a fresh-session retry passed. After fixing optional-search wiring, ordinary questions with attached collections passed real DeepSeek/BGE checks in Assistant and Privacy Lab, in both flows, with citations and protected contact restoration. An empty collection correctly returned missing evidence. These are bounded synthetic cases, not a general accuracy score.

    Free tiers and model credits remain limited. Cloud previews, model tests, OCR and approved actions each allow 50/day; Local allows 50/100 for user/owner, with separate budgets. Assistant, Resume and Privacy Lab share 50 asks/day per account. Existing used counts are preserved. Model/flow switching does not reset counters. Check the dashboards and keep local recovery/backups. Inkling 2 Mini passed simple demos; the latest natural-prompt Saved runs use DeepSeek V4.1 Flash, which is the recommended first choice for these recordings; DeepSeek V4.1 Flash also completed the long fictional Resume with the new output ceiling. Technology Map has component cards, nine expandable flows and the account flow button; the full guide explains exact limits and security qualifications.


Latest checks also cover numbered citations, friendly approval cards, rejection, cancellation, branching, selected-version resume edits and encrypted structured logging. Natural GitHub Agentic inspection needed retries before success; one Google file read took 144 seconds. These are measured limits, not a promise of identical latency. Two requested demo contacts still need Google Contacts sign-in/import; the app has read-only Contacts consent.
