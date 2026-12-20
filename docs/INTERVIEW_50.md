# PersonalPilot — 50 interview questions

Use these short answers with the [application guide](BUILD_AND_INTERVIEW_GUIDE.md) and [demo cases](TEST_CASES_AND_TOOL_REPORT.md).

Revise in order: [HLD](BUILD_AND_INTERVIEW_GUIDE.md#hld) → [LLD](BUILD_AND_INTERVIEW_GUIDE.md#lld) → [OOP and patterns](BUILD_AND_INTERVIEW_GUIDE.md#oop-and-design-patterns) → [Backend essentials](BUILD_AND_INTERVIEW_GUIDE.md#backend-essentials). These map concepts to existing code and identify technologies this app does not use.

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
