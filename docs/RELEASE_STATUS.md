# Release verification — 15 December 2026

[Production](https://personalpilot-hv.vercel.app) · [Source](https://github.com/HarishVijayV/PersonalPilot)

## Scope

PersonalPilot is web-only. The new Electron preview, browser-to-desktop session exchange and download controls have been removed from active Git source/runtime wiring. Its published GitHub release was withdrawn into a private draft; the public installer link returns 404. The separately preserved `electron-careerlens` folder/repository is unchanged.

Automatic approval review blocked physical deletion of the local migration backup and desktop folder, reporting only “blocked by policy.” Those local files remain. Desktop leftovers are untracked/ignored and excluded from web/Docker deployment inputs; the retained local test/route are inert. The installed preview can be removed through Windows Apps settings. No preserved repository was deleted.

## Current changes and verification

- Assistant and Privacy Lab have separate collapsible histories. Account/mode-scoped memory retains pending work and review across in-app route changes; reload loses in-flight UI state. Logout/account changes clear it and reject stale completions.
- Local browser verification used a deliberately delayed fixture to confirm masking survived Documents → Lab navigation. Focus outlines preserve control radii and use inset accent outlines for fields. Resume stayed within a 720 px viewport with internal scrolling.
- Technology Map is in Account menu/Profile. Category/logo selection worked locally in light/dark themes, with no broken images or horizontal page overflow. The production category/model detail and private history views were checked too. Current web-only metadata lists 39 components.
- Final web-only checks passed 90 Python tests and four subtests; frontend lint and production build (including TypeScript) and critical-error Ruff passed. Seven session and two workspace tests also passed for the unchanged cache code.
- The Git-staged secret scan passed. GitHub Actions passed for the final web-only runtime source `0f68d15`.

## Masking result and measured timing

Production was tested with the exact screenshot input “hi im vikram call mt nam epls”. Modal Qwen returned the name unchanged. The masking request took **30.35 seconds** server-side and **34.26 seconds** client-observed. The new self-introduction guard rejected it; the protected ask returned 409 before reasoning, and a source-aligned alias correction succeeded. An empty mapping is not a privacy guarantee.

Lab now says source-aligned proposal, shows measured duration and warns when no aliases were found. Alignment checks unchanged text/spans; it does not certify all sensitive fields were detected. The narrow introduction heuristic can miss or overflag other wording, so human coverage review remains required. Earlier real examples took 41–57 seconds including startup; no reliable average or accuracy percentage is claimed. The current Modal service is 2 CPU cores/8 GiB and scales to zero.

## Previously verified live flows

Hosted synthetic checks passed SQL model preference, collection/empty-scope isolation, local BGE indexing/retrieval, cited Standard/protected answers, alias restoration and account isolation. The protected runner used `search_documents` and `validate_contact`; email restoration occurred only inside Python and the tool result returned to the LLM was masked. These checks establish specific flows, not overall RAG/masking accuracy.

A real image upload extracted a synthetic 45-day policy using bundled PP-OCRv4 English; retrieval scored 0.7686 and produced a citation. No raw image vision call was used. Integrations showed 19 live catalogue models at that time. A read-only GitHub hosted MCP probe discovered schemas and retrieved README content. Disposable cloud test accounts were removed; no real external write was executed. Sanitized current evidence is in `deployment/polish-release-check.json`.

## Capacity snapshot

- Supabase: 16,619,187 bytes (15.85 MiB), about 16.6 MB of its 500 MB Free database allowance; about 483 MB nominal headroom.
- Vercel Hobby rolling 30 days: 0.195/4 active CPU-hours (4.88%), 5.20/360 GB-hours memory (1.45%), 3,816/1,000,000 invocations and 0.047/100 GB transfer. Team usage, not reserved project capacity.
- The Python bundle is close to the 500 MB cap. Lossless OCR/BGE archives and build-only pruning preserve the actual runtime assets. Avoid heavy dependencies.
- Modal remaining credits and renewal were not verified. Published Starter pricing does not establish this no-card account's allowance. See [deployment and official links](../DEPLOYMENT.md).

Google/Contacts/Calendar/Gmail-send and per-user GitHub OAuth still need provider setup/consent. Write tests use mocked providers; no email, document edit, event, repo rename or PR was created for verification. GitHub-to-Vercel automatic deployment still needs repository installation access; CLI works and commit/PR comments are disabled. No free host guarantees three years.

## Source and learning guides

Obsolete history guides, archive script, development Dockerfile and starter assets were removed. The old `electron-careerlens` is clean; local/remote main both equal `83bdac3c78393d2ec5ef6dd724ea6d3fb1b1c96c`.

[Architecture and diagrams](BUILD_AND_INTERVIEW_GUIDE.md), [button/endpoint map](DEMO_AND_WIRING.md), [50 answers](INTERVIEW_50.md), [security](SECURITY.md) and [connector setup](CONNECTOR_SETUP.md) describe the current web application. Table RLS is enabled, with no per-user policies; the privileged backend connection must still enforce ownership in Python.

## Publication

Both replacement deployments are READY for runtime source `0f68d15`: frontend `dpl_DMenznRSQ8D7tywf8oNhkRSmRFhT`, backend `dpl_JC5P5f73fT4AUKYWYfgkyQZ8GUf2`. Public login and same-origin/backend health returned 200. The login HTML has no desktop download; `/desktop/connect` and `/api/auth/desktop/start` returned 404. The withdrawn public installer link also returned 404. Source and updated guides are pushed to PersonalPilot; the original Electron repository remains unchanged.
