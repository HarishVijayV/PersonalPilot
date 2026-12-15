# Release verification — 15 December 2026

[Production](https://personalpilot-hv.vercel.app) · [Source](https://github.com/HarishVijayV/PersonalPilot) · [Windows preview](https://github.com/HarishVijayV/PersonalPilot/releases/tag/desktop-v1.0.0)

## Current source checks

- 95 Python tests and four subtests passed. Ruff critical-error scan passed.
- Frontend lint, typecheck and production build passed; seven session-cache and two workspace-cache tests passed. Three desktop URL/callback/cookie tests passed. CI includes these checks.
- Local browser verification: pending masking survived a route change to Documents and back; the completed proposal and review were retained. This used a deliberately delayed synthetic test fixture, not a claim about live Qwen latency. Account epochs isolate stale completions after logout/account switches.
- Focus rings are consistently accent-colored, preserve rounded controls and use inset outlines for fields. Resume stayed within a 720 px viewport with internal scrolling. Technology Map category/logo selection worked in light/dark themes, with no broken images or horizontal page overflow.
- The Windows x64 NSIS installer built successfully, about 99.7 MB. It is unsigned. SHA-256: `c21e777549faa446f54cd63b4d5dd9d05eaae24ac70a176844485f1e32f85389`.
- Desktop HTTP tests cover proof mismatch, approval requirement, account rebinding rejection, expiry, one-use exchange and preservation of the Google return destination. No JWT/refresh token appears in the deep link.

## Masking accuracy and latency

Qwen missed the name in “hi im vikram call mt nam epls” and returned no aliases. Source alignment is not a coverage guarantee. The new narrow introduction guard blocks selected unchanged names until corrected; human coverage review remains essential. Lab now says source-aligned proposal, warns on empty alias maps and reports measured request time. Earlier real samples took roughly 41–57 seconds including startup; this is not a reliable average or accuracy benchmark. The current service uses 2 CPU cores/8 GiB and scales to zero.

## Previously verified live flows

Runtime source `5cd6cd6` passed hosted synthetic checks for SQL model preference, collection membership/empty-scope isolation, local BGE indexing/retrieval, cited Standard/protected answers, alias restoration and account isolation. A real Modal Qwen proposal passed source alignment; the protected planner called both `search_documents` and `validate_contact`. Approved email restoration happened only inside Python, with a remasked tool result. Another wording needed reviewed correction. These examples do not establish perfect detection or overall RAG accuracy.

A real image upload extracted a synthetic 45-day policy using bundled PP-OCRv4 English; retrieval scored 0.7686 and produced a cited answer. No raw image vision call was used. A normal user's Integrations view showed 19 Fireworks catalogue models at that time. A read-only GitHub hosted MCP probe discovered schemas and retrieved README content. Disposable cloud test accounts were removed; no external write was executed.

## Hosting capacity snapshot

- Supabase SQL size: 16,619,187 bytes (15.85 MiB), about 16.6 MB of the 500 MB Free database allowance; about 483 MB nominal headroom before growth.
- Vercel Hobby CLI, rolling 30 days: 0.195/4 active CPU-hours (4.88%), 5.20/360 GB-hours memory (1.45%), 3,816/1,000,000 invocations, 0.047/100 GB transfer. Team totals, not reserved project quotas; values change with use.
- Backend Python bundle is already close to the 500 MB limit. Build-only pruning and lossless OCR/BGE asset archives preserve the actual runtime assets.
- Modal remaining credits/renewal are not verified. Public Starter pricing is not proof that this no-card account receives its advertised allowance. See [deployment details and official links](../DEPLOYMENT.md).

## Explicit verification limits

Automatic approval review rejected launching the new Electron app with only “blocked by policy.” Native installation, actual window behavior and desktop Google login remain unverified; the installer is a preview. The browser application and HTTP/protocol tests were checked separately. No native auto-updater is configured.

Google/Contacts/Calendar/Gmail-send and per-user GitHub OAuth still require provider setup/consent. Write tests use mocked providers; no real email, document edit, event, repo rename or PR was created for release verification. GitHub-to-Vercel automatic deployment still needs repository installation access; CLI deployment works and project commit/PR comments are disabled. No free host guarantees three years of availability.

## Preserved source and current documentation

The active folder/repository contains the current application, tests, deployment/local fallback, new desktop shell and current guides. Obsolete `docs/history`, archive script, unused development Dockerfile and starter assets were removed. The original `electron-careerlens` folder is unchanged and clean; its local/remote main both equal `83bdac3c78393d2ec5ef6dd724ea6d3fb1b1c96c`. The retained `3)careerlens` migration backup was not deleted; it contains local-only data/settings requiring separate preservation before removal.

[Architecture and diagrams](BUILD_AND_INTERVIEW_GUIDE.md), [button/endpoint map](DEMO_AND_WIRING.md), [50 answers](INTERVIEW_50.md), [security](SECURITY.md), [connector setup](CONNECTOR_SETUP.md) and [desktop details](../desktop/README.md) describe the current source. RLS is enabled on tables, but there are no per-user policies; the privileged Python connection still needs ownership checks.

## Publication

Current source is locally verified. The release upload and the new frontend/backend production deployment are the next steps; completion evidence will replace this paragraph after those checks.
