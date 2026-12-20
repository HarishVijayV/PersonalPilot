# 💬 PersonalPilot — interview questions and short answers

Use these short answers with the [application guide](BUILD_AND_INTERVIEW_GUIDE.md) and [demo cases](TEST_CASES_AND_TOOL_REPORT.md).

> [!TIP]
> Revise in order: [HLD](BUILD_AND_INTERVIEW_GUIDE.md#hld) → [LLD](BUILD_AND_INTERVIEW_GUIDE.md#lld) → [OOP and patterns](BUILD_AND_INTERVIEW_GUIDE.md#oop-and-design-patterns) → [Backend essentials](BUILD_AND_INTERVIEW_GUIDE.md#backend-essentials). These map concepts to existing code and identify technologies this app does not use.

| 🟦 Design round | 🟧 Backend round | 🟪 Project walkthrough |
|---|---|---|
| [HLD, LLD and OOP](#hld-lld-and-oop-practice) | [HTTP, SQL, sessions and operations](#backend-quick-checks) | [50 application questions](#50-application-questions) |

---

## HLD, LLD and OOP practice

🟦 **DESIGN PRACTICE** · Explain the boundary, then point to one real code example.

| Interview question | Short answer using this project |
|---|---|
| **What is your HLD?** | Next.js website → modular FastAPI → SQL, reasoning provider, masker and scoped service adapters. Explain data and trust boundaries. |
| **Why this architecture?** | One modular backend keeps a small deployment manageable; SQL persists state across instances. Hosting duration and provider budgets bound requests. |
| **Walk through an LLD example.** | Track job: validate/authenticate → account lock → owned-posting lookup → reuse 200 or create application/event 201 → commit. |
| **Which objects and relationships matter?** | User owns applications; application owns status events and has linked drafts. Profile owns resume uploads; one is Current. |
| **Show a class, instance and constructor.** | `AliasRegistry()` creates an object; `__init__` initializes its maps and counters for that request. |
| **Where is encapsulation?** | Registry state and alias/restore/resolve operations live together. Attributes are public; ownership rules enforce access to stored private data. |
| **Show abstraction and inheritance.** | API/tool contracts hide implementation details. `CalendarUpdate` inherits `CalendarEvent`; ORM entities inherit `Base`. |
| **Do you use polymorphism and composition?** | Injected planner callables are interchangeable. Applications own event objects; React pages compose AppShell and controls. No custom virtual-method hierarchy is claimed. |
| **Which patterns/SOLID examples really exist?** | FastAPI/callback dependency injection, adapter-style provider modules and focused responsibilities. No custom repository layer or class-based Factory/Strategy implementation. |

---

## Backend quick checks

🟧 **BACKEND PRACTICE** · Pair each concept with its implementation and limits.

| Interview question | Short answer using this project |
|---|---|
| **HTTP vs HTTPS?** | HTTPS adds TLS transport encryption. Hosted requests use HTTPS; local development uses HTTP. Stored-data encryption is separate. |
| **What are REST APIs and HTTP methods here?** | Resource-oriented JSON routes: GET reads, POST creates/actions, PUT sets configuration, PATCH updates fields, DELETE removes an owned record. |
| **Which status codes should you explain?** | 200/201 success; 401 login; 403 forbidden; 404 missing; 409 conflict; 410 expired; 413 size; 422 validation; 429 quota; 500 internal; 502 upstream. |
| **Authentication vs authorization?** | Identify the active user, then check ownership/role/grants. A valid login cannot delete another account's application. |
| **JWT, OAuth and sessions: same thing?** | JWT proves app access; OAuth delegates provider permissions; access/rotating refresh cookies maintain the app session. |
| **Middleware, validation and errors?** | Middleware checks origins/headers; dependencies authenticate; Pydantic validates bodies; tool schemas validate calls. Unexpected errors return a reference instead of a raw exception. |
| **How do SQL, joins and indexes appear?** | SQLAlchemy queries owned records; joins attach job links/events. Primary/user-ID indexes support lookups; constraints enforce selected uniqueness rules. |
| **What do transactions and locks solve?** | Delete history/drafts with the application atomically; serialize duplicate tracking and Saved capacity checks. Provider sends cannot be rolled back with SQL. |
| **Redis or another cache?** | No Redis. Browser metadata: 60 seconds; encrypted SQL contacts: 120 seconds; SQL job-feed cache: about one hour. |
| **How does pagination work?** | SQL limit/offset; 20 jobs per UI page, matching total returned, API maximum 100 per request. |
| **How is rate limiting shared across workers?** | Persistent SQL buckets and conditional increments; exhausted budgets return 429. Login has a separate 15-minute window. |
| **WebSockets, polling or long polling?** | Bell: short polling every 60 seconds while visible/on focus. Chat: ordinary HTTP. No chat WebSocket or long-poll service. |
| **What runs as a background job?** | No durable queue/worker. Agent/OCR/index/feed work runs in requests; browser navigation persistence is not a restart-proof job queue. |
| **What do logging and monitoring provide?** | SQL activity traces/feedback, sanitized error references, hosting logs and a shallow health endpoint. No end-to-end automated provider alerting is claimed. |
| **How do you test APIs and security?** | Verify status/body, owned side effects, foreign-account rejection, limits, duplicate guards and rollback behavior; use provider mocks plus bounded live checks. |

---

## 50 application questions

> [!NOTE]
> **Practice:** answer in your own words, then compare. Keep claims tied to the current implementation and the recorded evidence.

### 🟦 Product and architecture · 1–8

1. **What problem does PersonalPilot solve?**
   It brings document evidence, connected tools and career context into one workspace, with a reviewed privacy boundary for sensitive tasks.

2. **What makes it more than a chatbot wrapper?**
   Owned SQL data, scoped retrieval, real provider tools, exact write approvals, masking/remapping, bounded agents and continuable Saved chats.

3. **Why Assistant and Privacy Lab?**
   Assistant reasons over ordinary context. Lab first masks and reviews private values, then restores approved values in trusted Python.

4. **Is it a microservice system?**
   The website and modular FastAPI backend are separately deployed; the masker is separate compute. Each router is not another microservice.

5. **What does the frontend use?**
   Next.js App Router, React, TypeScript and Tailwind. A same-origin Next proxy forwards authenticated requests to FastAPI.

6. **How do you trace a Send click?**
   Component → `lib/api.ts` → Next proxy → authenticated assistant router → agent runtime → validated tool → SQL/provider → displayed result.

7. **What do FastAPI and Pydantic provide?**
   Routes, dependency-based authentication, typed validation and API schemas. Python still enforces ownership, grants and business rules.

8. **How does the backend access data?**
   SQLAlchemy ORM uses server-side SQL connections: PostgreSQL on Supabase, SQLite locally. Parameterized queries and user filters protect records.

### 🟪 Agents and tools · 9–17

9. **How do the two agent modes differ?**
   Single uses one planner. Agentic adds scoped service specialists, with reports returning to the coordinator. Both use the selected model.

10. **Did you use LangGraph?**
    The runtime is a direct Python chat/tool loop with JSON schemas. Roles and budgets are explicit; no recursive delegation is allowed.

11. **Where are resumes managed?**
    Profile stores up to three PDF/Word files, one Current. Its text supports job-fit lookup; profile field suggestions require review/save.

12. **How do you stop agent loops?**
    Single: five model turns. Agentic: eight shared turns, three handoffs. Both cap total tool/delegation calls at twelve.

13. **Does a model tool call execute code?**
    No. It proposes a name and JSON arguments. Python checks the schema, allowlist, current user, grants and approvals before execution.

14. **What is MCP?**
    A standard tool/resource transport between an AI client and server. It does not replace authentication or authorize provider operations.

15. **What does your MCP server expose?**
    Only `search_documents` and `search_jobs`, protected by a revocable personal bearer key. Our own chat calls their Python functions directly.

16. **Who hosts the GitHub tools?**
    GitHub hosts its MCP server. Our backend combines supported MCP calls with selected GitHub REST operations and repository allowlists.

17. **Are Google tools Python MCP servers?**
    Our Python adapters call Google REST APIs directly. Drive/Docs/Sheets/Gmail/People/Calendar remain Google-hosted services.

### 🟧 OAuth and permissions · 18–24

18. **Why is Google login not enough?**
    Identity login proves who the user is. Service consent grants separate scopes, and the owner must enable the corresponding Google APIs.

19. **Why does Gmail cover several functions?**
    One consent requests sending and contact lookup together. Each tool checks its required grant; Calendar and Drive remain separate.

20. **Can one app registration serve many accounts?**
    Yes. The owner registers once with Google/GitHub; each user grants delegated access to their own resources. Tokens remain account-scoped.

21. **What happens during OAuth callback?**
    Check single-use state, exact callback and provider response; exchange the code, validate identity/scopes and encrypt delegated credentials.

22. **Are app and Google refresh tokens the same?**
    No. The app refresh token renews the PersonalPilot session. Provider refresh credentials renew delegated service access and are encrypted separately.

23. **Why choose Drive files and GitHub repos?**
    Drive's `drive.file` grant covers selected/app-created files. GitHub tools use selected repositories; readable files inside those repos are not individually pinned.

24. **What prevents unintended writes?**
    Exact review cards, current grants/ownership, expiry/revision checks and an atomic approval claim. Timeout uncertainty is visible rather than blindly retried.

### 🟩 RAG, embeddings and OCR · 25–33

25. **What is your RAG pipeline?**
    Upload/import → parse or OCR → review → chunk → embed → scoped hybrid retrieval → bounded evidence → cited answer.

26. **Why chunk and overlap?**
    Around 900 characters with 140 overlap balance context and bounded input. Offsets preserve source alignment across boundaries; defaults need evaluation.

27. **Which embedding model is used?**
    BGE-small-en-v1.5 produces 384-dimensional vectors through local ONNX inference. Public model artifacts are packaged with the backend.

28. **Do embeddings make private data anonymous?**
    No. Vectors can retain sensitive information. Keep ownership and privacy boundaries; Lab retrieves reviewed masked evidence.

29. **How do you rank retrieved chunks?**
    85% cosine similarity plus 15% keyword overlap, a 0.18 threshold and bounded top results. Scores are not calibrated correctness probabilities.

30. **How do collections control context?**
    Attached collection chips define search scope. Required retrieval runs before reasoning; an empty selected scope never silently expands to all files.

31. **Why SQL vectors instead of a vector database?**
    A bounded personal corpus keeps deployment simple. Large-scale retrieval would need different indexing and measured capacity; it is not claimed here.

32. **How would you measure RAG quality?**
    Use labelled questions, expected passages and citation checks. Measure retrieval recall, answer support and latency; do not invent an accuracy percentage.

33. **How is OCR performed?**
    RapidOCR 3.10.1 with PP-OCRv4 English runs through ONNX Runtime in FastAPI. Users review text; no Google OCR consent is needed.

### 🟥 Masking and privacy · 34–40

34. **What does fine-tuned Qwen do?**
    It proposes typed PII labels, not general reasoning. Python validates alignment and humans review coverage. Feedback does not automatically retrain it.

35. **How can the hosted app use an RTX laptop?**
    An authenticated bridge and HTTPS ngrok tunnel connect it to FastAPI. Signed pairing registers the address; the PC must stay online.

36. **Where is the private alias map?**
    Encrypted in SQL before reasoning, accessible to trusted Python and its authenticated owner. It is not sent to the reasoning roles.

37. **How are alias collisions handled?**
    A request registry scopes labels and source spans; document mappings are combined under that registry rather than assuming every NAME_1 is identical.

38. **What if a label is not repeated?**
    Restoration replaces exact known labels only. If the model omits one, Python cannot invent or restore that missing part.

39. **Can an LLM calculate a hidden salary?**
    Not from a label alone. Private arithmetic needs an approved deterministic tool or reviewed disclosure; masking must not lead to guessed numbers.

40. **Which tools are restricted in Lab?**
    Fresh external reads, saved memory and raw Current-resume lookup are withheld. Reviewed collection evidence and approved alias-based actions remain available.

### 🟨 State, security and operations · 41–50

41. **How much context and memory exist?**
    Last six Q&A pairs plus the message are sent; latest twelve pairs are stored. Saved has no timed expiry but remains size/count bounded.

42. **What caches are used?**
    Account-scoped browser metadata: 60 seconds. Encrypted SQL contacts: 120 seconds. Public job feeds: about one hour; refresh invalidates relevant state.

43. **Where do jobs come from?**
    Public Arbeitnow/Remotive feeds are cached on demand. Default search uses fetch recency; optional Profile preferences are not automatic search filters.

44. **How do applications and notifications work?**
    Applications and stages are updated manually. Approved tool results, saved follow-up drafts and Calendar reminders appear in the bell. The visible app polls every minute; Calendar also owns its provider reminders.

45. **Do your JWTs use public/private signing keys?**
    App sessions use HS256 with a shared secret. Google identity uses RS256/JWKS. Signing protects integrity; it is separate from encryption.

46. **How do access and refresh tokens work?**
    Short-lived access JWTs use HttpOnly cookies. Opaque hashed refresh tokens rotate once; logout revokes refresh access and expired grants require login.

47. **What security claims would you avoid?**
    Perfect masking, complete field encryption, end-to-end secrecy from the operator or an independent security audit. Provider credentials and platform limits still matter.

48. **What if a selected model disappears?**
    Refresh the catalogue and choose a currently tested configuration. A configured fallback can help; changing models does not reset app quotas.

49. **What does Stop do?**
    It releases the browser composer and requests backend cancellation. Late results are ignored; a completed provider write cannot be undone by Stop.

50. **Can everything remain free and always work?**
    No guarantee. App quotas, provider credit, storage, tunnel traffic and hosting limits are separate. Use bounded live cases and Saved evidence honestly.
