# Personal workspace implementation plan

The latest user instruction is to modify this existing copy, retain useful resume,
job-search, profile and application functionality, simplify its infrastructure, and
deploy a usable personal assistant. The earlier fresh-project-only preference is
superseded. The model service is already deployed as `private-masker/mask_text`.

## Deployment shape

- Vercel: existing Next.js website, with a same-origin API proxy.
- Modal: one consolidated FastAPI web backend; the existing masking function stays
  separate. All functions have zero minimum workers and bounded maximum workers.
- Supabase Free PostgreSQL: persistent accounts, resume versions, jobs, documents,
  embeddings, explicit saved memory, settings and redacted traces.
- SQLite is for local development/tests, not a stateless hosted database.

## Useful features

1. Retain account login, profiles, resume upload/edit/version/export, applications.
2. Refresh and cache real public job feeds on demand; retain provenance and links.
3. Superadmin configures Fireworks/OpenAI-compatible providers, refreshes the model
   catalogue, tests responses and tool calling, and saves primary/approved backup.
   All chats use the same tested configuration; ordinary users cannot edit keys.
4. Documents: ingestion, chunking, self-hosted embeddings, permission-filtered
   retrieval, citations and abstention when evidence is missing.
5. Bounded agent tools for search/read/application statistics/draft proposals.
6. Actual authenticated MCP interface sharing the approved tool implementations.
7. Explicit user-managed memory; no knowledge graph or autonomous broad actions.
8. User-owned Google Drive selected-file import through delegated OAuth. Live
   connection depends on Google project configuration and the user's consent.
9. Redacted per-user traces and feedback; system/provider controls for superadmin.

## Privacy and fallback

- The deployed local 2.78 GB model is not the 2.71 GB Hugging Face artifact. Its
  synthetic test misses a first person-name occurrence; do not claim full coverage.
- Model suggestions require validated source alignment to reconstruct aliases.
  Prove a limited contact-masking/restore flow; show unverified cases honestly.
- Mask all context crossing the external LLM boundary, including tool results and
  chat history. Never use raw input as the fallback after masking failure.
- Trusted self-hosted embedding computation can retrieve original private text;
  vectors remain private data. External reasoning LLMs receive masked context.
- A hosted backend cannot reach the laptop's localhost. Optional laptop fallback
  needs an explicitly enabled authenticated HTTPS tunnel and an awake laptop.
  A provider-wide backend outage requires running the complete local application.
- Provide scoped Windows startup/stop scripts; never kill unrelated model processes.

## Simplification

Remove Kafka, Airflow, Spark/Hadoop, Celery/Redis, Electron and redundant service
processes from the web runtime. Preserve reusable Python logic while consolidating
the backend. Avoid deleting old source until replacement paths work and tests pass.

## Verification and account dependencies

- Test auth isolation, owner controls, provider fallback, source permissions,
  retrieval/citations, alias validation, denied tools, and privacy failures.
- Build/typecheck the frontend and check the main flows through the real UI.
- Verify deployed calls and zero idle workers; report actual limits and unconfigured
  features. Do not claim live OAuth works before real consent succeeds.
- User can sign into Vercel and is willing to create Supabase. Modal CLI is already
  authenticated. A private `deployment/.env` collects persistent DB/secrets.
- Free plans/LLM promotional credits can change. Supabase may pause on inactivity;
  provide exports, redeployment instructions, and local fallback.
