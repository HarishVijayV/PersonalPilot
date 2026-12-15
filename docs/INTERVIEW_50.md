# 50 interview questions and answers

These describe implemented source behavior. Provider-mocked tests do not replace real consent and end-to-end connector verification. See [the code map](DEMO_AND_WIRING.md).

1. **What problem does PersonalPilot solve?**
   It brings private documents, resumes, applications and connected services into one assistant, with evidence and explicit action review.

2. **What is the central technical achievement?**
   A fine-tuned masking model proposes aliases; trusted Python validates source spans, stores encrypted mappings and uses aliases across reasoning and tool execution.

3. **Why have Standard and Protected modes?**
   Ordinary tasks can use original context by user choice. Privacy Lab demonstrates the same runner with reviewed masking, without forcing that cost into every task.

4. **How many agents are there?**
   One bounded planner implementation with General and Resume task configurations. Connected tools are added based on that user’s grants.

5. **Where does it run?**
   Next.js and FastAPI use separate Vercel projects, SQL data is in Supabase, and Qwen inference runs on authenticated Modal or a configured laptop fallback.

6. **How do the two Vercel URLs connect?**
   Frontend API_BACKEND_URL points to FastAPI. Backend FRONTEND_URL controls allowed browser origin and OAuth redirects. The browser uses a same-origin API proxy.

7. **Does GitHub connect the app to Supabase and Modal?**
   GitHub-to-Vercel deploys source. FastAPI code and server-side configuration make the actual database and model calls.

8. **Which three models are used?**
   BGE-small-en-v1.5 for embeddings, the supplied fine-tuned Qwen3.5-4B GGUF for masking, and the selected Fireworks/OpenAI model for reasoning.

9. **What is RAG here?**
   Parse or OCR files, chunk the text, embed it, retrieve relevant passages and provide evidence to the reasoning model with citations.

10. **What is the embedding size?**
   BGE-small-en-v1.5 produces 384-dimensional vectors through the local ONNX adapter.

11. **Does Hugging Face receive document text for embeddings?**
   No. Public weights are downloaded during packaging; inference runs inside FastAPI.

12. **How are chunks created?**
   Roughly 900 characters with 140-character overlap, preferring word boundaries and retaining original offsets.

13. **Why retain original offsets?**
   They let Python mask a private span accurately even when a retrieved chunk starts or ends inside that entity.

14. **How does retrieval rank results?**
   Vector mode combines 85% cosine similarity with 15% keyword overlap. Explicit keyword-only mode is available if embedding inference fails.

15. **Where are vectors stored?**
   JSON vectors on SQL document-chunk rows. This is simple for the bounded personal corpus; a dedicated vector index would be a scaling change.

16. **What prevents another user’s documents being retrieved?**
   Every query is filtered by verified user ID, and selected collection/document ownership is checked before tools execute.

17. **What happens when an empty collection is selected?**
   The resolved scope is an explicit empty list, so retrieval returns no evidence. It cannot silently search all files.

18. **How does /collection selection work?**
   The UI suggests existing collections and stores real IDs in removable chips. Python resolves memberships and enforces scope independently of the LLM.

19. **Why start a new chat when document selection changes?**
   Old conversation history may contain evidence outside the new scope. Mode/scope checks stop silent context mixing.

20. **How do images work?**
   RapidOCR 3.10.1 runs PP-OCRv4 English in Python through extract_image_text(). Extracted text is reviewed, chunked and embedded; raw pixels are not sent to the reasoning model.

21. **What image features are excluded?**
   Direct vision chat, general image understanding and scanned-PDF page OCR are not claimed. Normal PDF text extraction uses pypdf.

22. **When is the alias map created?**
   Immediately after Python validates Qwen’s masked proposal against the original text, before reasoning. The complete run registry is persisted before each reasoning call.

23. **Where is the map stored?**
   Encrypted SQL in MaskingPreview for Lab, encrypted approved spans on Document, and encrypted conversation payloads. Decrypted values exist only in trusted Python execution memory.

24. **How long does a protected map last?**
   Lab access expires after 20 minutes. Protected conversations expire with the reviewed preview; later preview requests clean expired records.

25. **What does the reasoning model see?**
   Original context in Standard mode. In protected runs it sees reviewed masked input, approved masked document excerpts, tool schemas and masked results/statuses, never the alias registry.

26. **Can users inspect their own map?**
   Yes, the authenticated Lab response can show it for the trace. It is not placed in browser storage or sent to the reasoning model.

27. **What if two documents both have EMAIL_1?**
   Python imports approved values into one run registry. Different values get distinct aliases; identical type/value pairs can reuse a label.

28. **What does source alignment prove?**
   That each proposed replacement maps to an exact source span without rewriting ordinary text. It does not prove all private entities were detected.

29. **Does masking give perfect privacy?**
   No. The model has missed entities. Coverage requires review, new external reads and active resume copies require separate review, and the project makes no compliance guarantee.

30. **How can the model calculate a masked salary?**
   It cannot infer a hidden number. Preserve non-private numeric facts or use a specific trusted aggregation tool; do not ask the model to guess.

31. **How are function calls controlled?**
   Allowlisted names, JSON schemas, verified ownership, repository/file scope, approved alias resolution, tool budgets and an immutable proposal step before writes.

32. **Can it execute arbitrary generated Python or SQL?**
   No. Tools invoke fixed Python functions and parameterized SQL operations. Code changes are proposed as repository file edits, not run inside FastAPI.

33. **How is model choice saved?**
   Integrations tests chat and tool calling, then stores a configuration ID in a per-user SQL AppSetting. All LLM pages resolve that choice server-side.

34. **How are retired Fireworks models handled?**
   Refresh the live catalogue, choose and test another model. A tested backup may be tried on failure, but a dropdown cannot guarantee future availability or credits.

35. **Who manages API keys?**
   The workspace owner manages encrypted server-side provider keys and shared primary/backup defaults. Every user can choose a tested model without seeing keys.

36. **What is MCP used for?**
   Our server exposes reviewed document/job search to external clients. Our outbound MCP client uses GitHub’s hosted repository tools. Internal Google tools call official HTTP APIs.

37. **What does GitHub repository assistance do?**
   List enabled repositories, search/read relevant files in bounded steps, cite paths/lines and prepare a reviewed file diff rather than sending the entire repository.

38. **How are GitHub writes applied?**
   Check current source SHA, create a new branch, push the approved text and open a draft PR through hosted MCP. No direct main-branch write or unverified build claim.

39. **How does repository rename work?**
   A separate validated GitHub REST proposal requires admin rights and approval, verifies repository identity and updates the app’s enabled list.

40. **Is Google login enough for Gmail or Drive?**
   No. Identity login and delegated service scopes are separate. Password users can also authorize service accounts.

41. **How does Drive file access stay limited?**
   The drive.file grant limits operations to files created or selected for the app. Official Picker enables access to an existing selected file.

42. **Can it edit Docs and Sheets?**
   Yes, through reviewed proposals. Docs use a required revision ID; Sheets recheck previewed cells before writing RAW values, with a documented race limitation.

43. **How does @contact work?**
   It queries the connected user’s actual Google Contacts through the People API after contacts.readonly consent, and displays real selectable addresses.

44. **How are email batches controlled?**
   Up to five reviewed recipients, separate messages, immutable sender/subject/body preview and per-recipient results. No email goes out just because an LLM requests it.

45. **What happens after a send timeout?**
   The delivery remains uncertain and the batch stops. The action cannot be automatically replayed, avoiding duplicate sends.

46. **How do reminders work?**
   Events use a dedicated app-created Google calendar. In-app reminders refresh while active/on focus, while Google delivers configured popup reminders when the website is closed.

47. **What analytics are shown?**
   Real SQL counts, application stages/outcomes, response cohorts, skill/location demand, data coverage and CSV exports. Canonical role aliases normalize case and spacing.

48. **What is cached?**
   Session identity and one in-flight token refresh in the browser, job feeds through persisted settings, and loaded embedding/OCR models within a warm backend instance. There is no Redis requirement.

49. **Do thumbs-down ratings automatically train the model?**
   No. Feedback is saved for reviewed evaluation. Training needs a curated, consented dataset and measured held-out improvements.

50. **Can the deployment stay free for three years?**
   No provider guarantees that here. It uses current free tiers within quotas, with Docker/local startup, database exports and model backups as migration options. External grants and provider policies still require maintenance.
