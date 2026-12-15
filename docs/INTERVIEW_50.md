# 50 interview questions — short answers for this implementation

Use [the code-flow guide](BUILD_AND_INTERVIEW_GUIDE.md) to open the relevant files. These answers describe implemented behavior, with limitations stated plainly.

1. **What problem does this project solve?**
   It brings personal documents, resumes and application tracking into one assistant. Users can inspect the evidence and tool calls instead of trusting an unsupported chat answer.

2. **What is its main technical theme?**
   Controlled use of private context: retrieve evidence inside the trusted backend, mask reviewed fields before external reasoning, and resolve approved aliases only in trusted Python.

3. **Why reuse the existing application?**
   Authentication, resume versions, tracking and useful UI work already existed. Consolidation preserves useful behavior while removing infrastructure unnecessary for a personal deployment.

4. **Why a monolith instead of many microservices?**
   One FastAPI codebase is easier to deploy, test and explain at this scale. Model inference remains separate because its memory and runtime requirements differ.

5. **Where does each part run?**
   Next.js and FastAPI use separate Vercel projects; PostgreSQL is in Supabase. The GGUF masker runs on Modal, with an authenticated laptop fallback.

6. **What are the three models?**
   BGE-small creates retrieval embeddings. The supplied fine-tuned GGUF proposes masking. The selected reasoning LLM plans tools and writes answers; those roles are separate.

7. **Does Hugging Face receive user text for embeddings?**
   No HF inference API is called. Public embedding weights are bundled and executed inside our Python backend.

8. **What embedding model is used?**
   BGE-small-en-v1.5, with 384-dimensional output, through FastEmbed/ONNX Runtime. It is a practical English CPU baseline, not a universal retrieval-quality guarantee.

9. **What happens after document upload?**
   The backend parses text, stores an initial contact-masking preview and creates a user-owned document. Review/approval and embedding/indexing are explicit actions.

10. **How is chunking implemented?**
    It uses approximately 900 characters per chunk with 140-character overlap and tries to end at a word boundary. Original start/end offsets support precise masking later.

11. **Why overlap?**
    A useful fact can cross a chunk boundary. Overlap preserves nearby context, though it also increases storage and duplicate evidence.

12. **Where are vectors stored?**
    As JSON arrays on `DocumentChunk` rows in PostgreSQL, or SQLite locally. The small collection uses exact Python scoring; this implementation does not claim pgvector/ANN indexing.

13. **How does retrieval rank results?**
    SQL first restricts rows to the authenticated user and selected documents. Vector mode combines cosine similarity with keyword overlap; explicit keyword-only mode is also available.

14. **What does cosine similarity measure?**
    The angle between two vectors, normalized for their lengths. A high score suggests semantic similarity, not factual correctness or permission to reveal the passage.

15. **Why embed original text before masking?**
    Original terms can improve private retrieval, especially names or exact identifiers. This is acceptable only because embeddings run in trusted infrastructure; external reasoning receives reviewed masked excerpts.

16. **Are embedding vectors anonymous?**
    No. Vectors can retain information about the source and need private storage and access control alongside the original text.

17. **How do citations work?**
    Each excerpt carries a document ID and chunk ordinal. The LLM is instructed to use exact source IDs, and the UI exposes the retrieved excerpts for verification.

18. **How would you evaluate RAG quality?**
    Prepare representative questions with known supporting passages. Measure retrieval recall/ranking, citation correctness and answer faithfulness; include unanswerable questions and cross-user isolation tests.

19. **What retrieval testing has actually been done?**
    Real local embeddings ranked the correct policy ahead of an unrelated passage. A deployed upload/review/index/retrieve/answer flow produced a cited answer; this is smoke evidence, not a broad benchmark.

20. **What makes the assistant agentic?**
    The LLM can choose approved tools, inspect results and take another bounded step. Python validates each call, enforces ownership and limits iterations and tool counts.

21. **What does the planner actually do?**
    `assistant.py:ask` sends tool schemas and context to `llm.chat`. It executes permitted calls, adds tool results to the conversation, then requests the next step or final answer.

22. **Why limit tool calls?**
    Limits bound cost, latency and repeated actions. Duplicate calls are detected, and unsupported tools or malformed arguments are rejected.

23. **Can the model execute arbitrary SQL or code?**
    No. Tools call predefined Python functions and parameterized SQLAlchemy queries. There is no general code-execution sandbox or unrestricted SQL tool.

24. **What is MCP used for here?**
    It exposes read-only reviewed document search and public job search to compatible external clients. It uses an actual stateless Streamable HTTP MCP server.

25. **Does the internal agent call the MCP transport?**
    The internal planner calls the shared Python tool layer directly. MCP exposes those permission-checked capabilities to external clients; direct calls are not mislabeled as MCP network calls.

26. **Are Google APIs themselves MCP?**
    No. Our Python integration calls Google’s APIs using delegated OAuth. Imported Drive documents become available through our reviewed knowledge tools, including MCP search.

27. **How is an MCP client authenticated?**
    A user creates a read-only bearer key; only its hash is stored. Every request resolves that key’s user, and every query still filters ownership.

28. **What is an alias registry?**
    A trusted-Python map between approved values and labels such as `[EMAIL_1]`. Continued chats reload their encrypted user-owned map; a new request registry creates consistent labels and rejects unknown labels during restoration or tool argument resolution.

29. **How do you avoid label collisions across documents?**
    Stored document aliases are imported by their approved original values into one conversation registry. Two different values receive different labels even if each source document initially called something `[PERSON_NAME_1]`.

30. **When are original values restored?**
    Approved tool arguments are resolved only inside Python after validation and ownership checks. Tool results are re-masked before LLM use; final known aliases are restored for the authorized user.

31. **Why not ask the LLM to remember the mapping?**
    That would disclose the original values and make correctness depend on model memory. The mapping belongs to trusted application code, not the external prompt.

32. **What happens to a private span crossing a chunk boundary?**
    The stored source offsets identify the intersecting private span. Rendering replaces that visible portion with an approved alias instead of leaking a partial email or name.

33. **Does your masking model detect everything?**
    No. Tests found missed names and an email case. Deterministic known-contact coverage, exact alignment and human approval provide safeguards, but do not establish universal PII protection.

34. **What does source alignment validate?**
    It proves that non-masked source text was preserved and that proposed labels map to actual source spans. It cannot prove that all sensitive entities were detected.

35. **How is the fine-tuned masker wired into the lab?**
    Qwen proposes replacements, Python validates source alignment and stores the mapping encrypted for 20 minutes. The user reviews the masked text before the LLM receives it. The workflow reloads only that user’s unexpired mapping.

36. **What useful action does the lab demonstrate?**
    An alias-only contact-format check and answer/draft preparation. Python validates and resolves tool arguments locally, re-masks the tool result and restores the final answer. Syntax validity is not mailbox verification, and no email is sent.

37. **How do you control writes?**
    AI resume drafts are inactive proposals. Inbox suggestions need review, and follow-up drafts need a separate user approval; the commit route checks ownership and prevents repeated saves.

38. **What would you fine-tune a masking model for?**
    Typed sensitive-span replacement while preserving ordinary source text. Start with supervised examples, evaluate leakage/false positives and alignment, and split evaluation data to avoid repeated entities inflating results.

39. **Would reinforcement learning be necessary?**
    Not as a starting point for this bounded masking task. Supervised fine-tuning with a strong held-out evaluation is simpler; preference tuning requires reviewed preference data, and RL needs a trustworthy reward and a clear benefit.

40. **Do thumbs down automatically retrain the model?**
    No. Feedback is stored for review and evaluation. Training should use curated, de-identified examples with consent and a separate validation process.

41. **How does login work?**
    Passwords use SHA-256 pre-hashing plus bcrypt; a short-lived signed JWT is stored in an HttpOnly cookie. Hashed refresh tokens rotate in the database, and the frontend shares one refresh attempt across requests.

42. **Does logout immediately revoke every access JWT?**
    No. It removes cookies and revokes the refresh token; an already copied access JWT remains valid until its short expiry. This is a stated limitation of this implementation.

43. **How is superadmin enforced?**
    The backend verifies the token and reloads the active user’s role from SQL. UI hiding is convenience; spoofed user/role headers do not grant access.

44. **How are provider models configured?**
    Every signed-in user can browse the live catalogue, test chat/tool calling and choose a model. The backend uses an encrypted/shared provider key, checks current availability and limits tests to 10 per user per UTC day. A failed user test does not invalidate the workspace primary. Only the owner changes keys or shared primary/backup settings. Availability does not guarantee free credits.

45. **How does Google authorization work?**
    Identity login verifies Google's signed ID token, issuer, audience, nonce and expiry, using browser-bound state and PKCE. Existing password accounts link explicitly while signed in. Drive uses `drive.file`; Gmail uses a separate read-only grant and separate encrypted credential storage. Signing in does not grant either data permission automatically.

46. **What does inbox sync actually do?**
    It fetches up to 50 job-related messages from the last 30 days, uses deterministic status proposals, and stores encrypted review candidates. Snippets are not sent to the reasoning LLM, and users approve updates.

47. **Why are Redis, Kafka and Airflow unnecessary here?**
    This personal app has on-demand ingestion and small workloads. Database caching, a warm-process embedding cache and synchronous/threadpool work cover the current need without always-on infrastructure.

48. **What happens if Modal is unavailable?**
    The app reports the issue and can use its registered authenticated laptop tunnel. The launcher starts the local stack and registers its current URL; the laptop must remain awake and online.

49. **What are the major tests and remaining limits?**
    Tests cover auth/ownership, model-test gating, fallback, span boundaries, MCP, inbox review/deduplication and controlled writes. Real Google consent still needs user testing; masking accuracy and broader answer quality need more evaluation, and the current GPU image requires a newer driver than this laptop has.

50. **Can you guarantee three years of free deployment?**
    No. Free tiers can pause, hit quotas or change policy. The fallback is portable source/Docker, private weight backups, stable encryption-key backups and regular database exports, followed by migration when necessary.
