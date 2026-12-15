# Architecture and interview guide

Start with [the demo and endpoint map](DEMO_AND_WIRING.md). It describes the current flow, SQL models, code files, limits and tested boundaries.

## Read the code in this order

1. `frontend/src/components/AssistantWorkspace.tsx`: Standard/Protected chat UI, collection chips, contacts, real trace and action-review cards.
2. `frontend/src/lib/api.ts` and `frontend/src/app/api/[...path]/route.ts`: browser request → same-origin proxy → FastAPI. Cookies are HttpOnly; refresh requests share one in-flight promise.
3. `backend/app/main.py`, `deps.py`, `db.py`: route registration, origin checks, verified identity, SQLAlchemy sessions and additive schema initialization.
4. `backend/app/routers/assistant.py`: scope and conversation-mode checks, selected account model, bounded planner, tool execution and encrypted history.
5. `backend/app/services/tools.py`: internal resume, jobs, documents, memory and SQL summary tools.
6. `backend/app/services/connector_tools.py` and `connectors.py`: per-user tool availability, real Google/GitHub adapters, encrypted proposals and explicit approval execution.
7. `backend/app/services/rag.py`, `embedding_runtime.py`, `ocr.py`: parsing/OCR, chunking, local ONNX embeddings and hybrid retrieval.
8. `backend/app/services/privacy.py`, `masking.py`, `routers/lab.py`: Qwen calls, exact source alignment, alias registry, encrypted mapping and expiry.
9. `backend/app/routers/documents.py`, `services/collections.py`, `workspace_models.py`: collection membership, ownership, document review and SQL tables.
10. `backend/app/routers/analytics.py`, `services/roles.py`: SQL metrics and normalized role filtering. Frontend `DashboardInsights.tsx` is loaded on expansion.

## Important distinctions

- RAG retrieves source evidence; an agent chooses tools; MCP is a tool transport. They solve different parts of the workflow.
- Standard sends original context by user choice. Privacy Lab demonstrates a reviewed masking boundary; it does not certify complete entity detection.
- Google sign-in establishes identity. Separate delegated scopes authorize Drive, Gmail, Contacts and Calendar operations.
- GitHub OAuth for a user's repositories is separate from the GitHub installation used by Vercel to deploy PersonalPilot.
- Hugging Face stores source/private weights; Modal executes Qwen. Vercel executes lightweight application, OCR and embedding code.
- Encrypted alias maps remain on the backend. Displaying a user's own mapping in Lab does not give it to the reasoning provider.
- Feedback is saved evaluation data; it does not automatically retrain a model.
- A proposal is not an executed action. A branch/draft PR is not a successful build or preview.

## Validation

Automated checks cover authentication/session handling, ownership, collection scope (including empty collections), model preference, protected payloads, encrypted maps, expiry, revision/account checks, duplicate approval, uncertain delivery, GitHub allowlists and branch-only changes. External writes use mocked providers so tests do not send email or modify real files.

The release also needs real provider consent and selected end-to-end connector tests. Read the recorded deployment verification before calling a feature live-verified. Public demos should use synthetic data.

## Explain the value

Use one concrete scenario: collect a resume and interview notes, retrieve relevant evidence, prepare a grounded draft, then review an email/calendar action. Repeat the protected variant to show which values the model sees and which remain in Python. This explains the masking achievement without forcing it into ordinary tasks.

[Full wiring and data flow](DEMO_AND_WIRING.md) · [50 questions and answers](INTERVIEW_50.md) · [Authorization checklist](CONNECTOR_SETUP.md)
