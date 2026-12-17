# PersonalPilot

A privacy-aware workspace for document questions, connected tools and career context.

- **Assistant:** scoped RAG, Current-resume/job-fit lookup and connected tools.
- **Privacy Lab:** reviewed Qwen masking, alias-only reasoning and trusted Python restoration.
- **Profile:** up to three PDF/Word resumes, one Current, download/delete and reviewed field extraction.
- **Connections:** Google REST adapters, selected GitHub repositories through hosted MCP/REST, and exact approvals for writes.
- **Chat history:** continuable Recent/Saved chats, bounded context and owned cancellation.

[Open application](https://personalpilot-hv.vercel.app)

## Documentation

| File | Purpose |
|---|---|
| [Build and interview guide](docs/BUILD_AND_INTERVIEW_GUIDE.md) | Screens, stack, architecture, OAuth registrations, security, data and deployment |
| [50 interview questions](docs/INTERVIEW_50.md) | Short answers for revision |
| [Demo cases and test report](docs/TEST_CASES_AND_TOOL_REPORT.md) | Natural prompts, tool coverage and verified limits |

## Run locally

Use `start-personalpilot.bat` for the full local app, `start-masker.bat` for the authenticated RTX model/tunnel, and `stop-masker.bat` to stop the latter. The website is on `localhost:3000`, API on `localhost:8000`, and model bridge on `localhost:8011`.

Private configuration and model weights stay outside Git. Cloud deployments use separate Vercel website/API projects, Supabase PostgreSQL and Modal or the registered local masker. Free quotas and provider credits remain finite.

## Checks

Backend: `backend/.venv312/Scripts/python.exe -m pytest backend/tests -q`.
Frontend, from `frontend/`: `npm run lint`, `npm run typecheck`, `npm run build`, and `node --experimental-strip-types --test tests/*.test.mjs`.

Use synthetic fixtures for demonstrations. Masking requires coverage review; standard chat can send original context to its configured reasoning provider. Read the guide before connecting private resources.
