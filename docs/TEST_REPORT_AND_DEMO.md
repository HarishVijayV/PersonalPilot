# PersonalPilot — test report and interview demo

Checked: **16 December 2026**. This is the release report: what changed, what really worked, what still needs setup, and how to demonstrate it. Read the [application guide](BUILD_AND_INTERVIEW_GUIDE.md) for code, endpoints, security and architecture; use [50 interview questions](INTERVIEW_50.md) to practise.

## 1. What is ready

- **Website:** [personalpilot-hv.vercel.app](https://personalpilot-hv.vercel.app).
- **API:** [careerlens-api-hv.vercel.app/docs](https://careerlens-api-hv.vercel.app/docs). The established backend hostname is retained for compatibility.
- **Source:** [HarishVijayV/PersonalPilot](https://github.com/HarishVijayV/PersonalPilot), branch `main`, local folder `3)PersonalPilot`.
- Frontend and backend production deployments both reached **READY** with application code through `0ca1738`. Final health, password login, authenticated Dashboard summary and flow-setting read/write checks passed through the deployed website. Unauthenticated flow access returned **401**.
- The preserved `electron-careerlens` application is separate. PersonalPilot is the web application; no new Electron download is part of this release.

**Remaining owner setup:** enable five Google APIs in the existing Cloud project. Those services are not fully verified yet. The current release was deployed using the Vercel CLI; GitHub-to-Vercel automatic deployment is still not linked.

## 2. Fixes in this release

| Problem | Change and resulting behaviour |
|---|---|
| Drive and Sheets appeared independent but disconnected together | One **Drive, Docs & Sheets** card, one Connect/Disconnect pair and separate capability rows/logos. They share the `drive.file` grant. |
| Sidebar Integrations left the old detail view open | Sidebar/account-menu navigation now clears detail state. Browser Back/Forward restores the correct card or overview. |
| Reopening models/tools felt slow | Account-scoped **60-second memory cache**, shared in-flight requests and explicit Refresh. Connection/model/account changes invalidate it. No Redis, tokens or document content in this cache. |
| Google operations used the wrong API root | Fixed official Docs, Sheets and People hosts. API-disabled responses now explain the required owner setup. |
| Resume-to-LaTeX stopped early even after changing models | Raised Resume output allowance from **1,800 to 6,000 tokens per model call**. Truncated output is still rejected; AI drafts remain inactive until explicitly activated. |
| Dashboard occasionally showed a generic failure | Production logs identified a lost SQL connection. Its read-only summary discards that connection and retries **once**. Writes are not automatically replayed. |
| Technology Map missed recent work | Updated to **41 components and eight expandable flows**, including agent execution, catalogue caching, OCR, Resume/LaTeX, shared Google grants and Dashboard recovery. |

The broader application retains collection-first uploads, separate Assistant/Privacy histories, focused Resume editing, tool capability menus, approval cards, the enlarged Privacy example/replay and Modal/local-masker selection. The guide explains their wiring.

## 3. What was actually tested

“Passed” below applies to the stated fixture and operation. It is not a promise that every prompt or provider operation succeeds.

| Area | Result and evidence |
|---|---|
| Maintained automated checks | **152 backend tests** passed across the maintained suite and final added coverage; Ruff passed. **13 frontend state/cache tests** passed: seven session, two workspace and four catalogue tests. Frontend lint, typecheck and production build passed. |
| Navigation and UI | All nine main sidebar routes; Profile, Notifications, Privacy Example, Technology Map and Analytics redirect checked. Sidebar/account-menu return from integration details and Back/Forward worked. Models reopened from cache; Models/Tools Refresh fetched again. |
| Final production smoke check | Website-proxied health, login and Dashboard summary: **200**. A navigation-only test account had zero owned documents/applications and no active resume; all 182 activity days were empty. Shared public jobs are intentionally global. |
| Gmail | Real mailbox read and **one email to the same connected mailbox** passed. Readback contained the restored name. Duplicate approval returned **409** before another send. No outside recipient was used. |
| Privacy Lab | Real local RTX masking, alias-only reasoning, restored email proposal, approved send and encrypted 30-day replay passed. See section 4. |
| GitHub | Identity, selected-repo listing, hosted-MCP README read/code search and build-status adapter passed. A small README edit on a temporary branch produced a commit and draft PR. Contents were verified; PR closed without merge and branch removed. Default README stayed unchanged. |
| Ordinary Assistant | Inkling 2 Mini read the permitted repository README and explained it in three lines. The conversation was kept in the connected account's history. |
| OCR and RAG | A fictional PNG was read by **RapidOCR 3.10.1 / PP-OCRv4 English**, reviewed, indexed with local BGE ONNX embeddings and retrieved within its collection. The model returned the correct cited **45-day retention** answer. |
| Resume | On a disposable account: hosted PDF extraction, original-PDF byte export, `get_resume`, complete inactive LaTeX draft, `.tex` download and explicit activation passed. Long conversion results are below. The real account's resume was not changed. |
| Google files, contacts and calendar | **Blocked by API activation.** Real provider responses reported Drive, Docs, Sheets, People and Calendar disabled. Live file/event writes, Picker and contact reads remain unverified. Saved OAuth consent alone does not enable these APIs. |
| Repository rename | **Not executed against a real repository.** Automated coverage exists. The connected token lacked `delete_repo`, so testing did not create an unremovable repository or rename the user's project. |

One OCR/RAG diagnostic HTTP response timed out even though the backend completed and saved the answer. History recovered it; a fresh-session HTTP recheck passed in **17.31 seconds**. The delivery failure was not reproduced. Check history before repeating a costly request.

Approval safeguards were **never disabled**. The maintenance harness invoked the normal approval function for the exact test actions the user explicitly authorized. This does not bypass approvals for subsequent users or requests.

## 4. A useful privacy workflow that worked

The task was to prepare a short email using a fictional person's name and the connected mailbox as recipient. The reasoning model needed to compose the message and choose a tool, but did not need the original name or email address.

```mermaid
flowchart LR
    A[Original task in trusted backend] --> B[Qwen masks name and email]
    B --> C[Python validates spans and saves encrypted map]
    C --> D[User reviews masked task]
    D --> E[Reasoning LLM sees aliases]
    E --> F[Alias-based email proposal]
    F --> G[Python restores approved arguments]
    G --> H[User approval]
    H --> I[Gmail sends real values]
```

1. **Local · RTX 3060** masking took **15.95 seconds** for this sample.
2. The test checked all **three reasoning calls**: neither the original name nor recipient email appeared in their prompts.
3. The LLM requested `propose_gmail_send` with aliases. Python remapped the permitted fields to actual values.
4. The approved action sent one self-email; Gmail readback confirmed the restored name in its body.
5. Privacy Lab saved an encrypted replay containing original, masked and restored demo details. In **Privacy Lab → History**, look for the title beginning **“My name is Maya Patel…”**. Its saved expiry is **15 January 2027, 14:19 UTC**.

The replay shows the proposal flow; actual delivery status is in the action record. A replay is read-only and uses no new model calls. The live execution map expires after **20 minutes**; the separately saved encrypted replay lasts **30 days**. Viewing history does not reactivate an expired proposal.

**Where the mapping lives:** Python builds the alias-to-original registry after validating the masker output and before reasoning. Its encrypted per-run SQL storage is available only to the trusted backend. A saved replay stores a separate encrypted snapshot. The reasoning provider receives aliases, not the registry. See [Privacy Lab ordering and map location](BUILD_AND_INTERVIEW_GUIDE.md#9-privacy-lab-exact-order-and-map-location).

This proves the controlled workflow. It does not prove perfect PII detection or complete privacy for arbitrary documents. Review coverage with synthetic data before a demo. `validate_contact` checks **email syntax**; it does not verify that a mailbox exists or belongs to someone.

## 5. Model choice for the interview

Use **Inkling 2 Mini** as the tested baseline. It completed the protected email proposal, permitted GitHub README summary, cited RAG example and Resume conversion. **DeepSeek V4.1 Flash** also completed the long Resume test after the output-budget fix.

| Long fictional Resume conversion | Measured time | Result |
|---|---:|---|
| Inkling 2 Mini | **7.12 s** | 4,944 LaTeX characters; all 45 task identifiers retained; no fallback |
| DeepSeek V4.1 Flash | **13.66 s** | 5,285 LaTeX characters; all 45 task identifiers retained; no fallback |

Input was **4,242 characters**, with Task01–Task45 identifiers. These are single samples from a server-side route harness using real SQL/provider calls, not averages or a benchmark. Hosted upload/editor/activation were tested separately. No model preference was changed on the user's account by these comparisons.

Qwen4 Max previously passed a connection/tool probe but was **not retested through the full updated Resume workflow**. It is separate from the fine-tuned Qwen masking model. Catalogue availability and provider credits can change: test the chosen model in Integrations shortly before the interview.

Changing models can affect tool reliability, but does not reset the daily app quota or remove planner limits. An “assistant reached its tool budget” response means the bounded run ran out of steps/calls; it is not proof of a missing GitHub permission. Ask for a specific repo/file and check the permitted repository list.

## 6. Tools, connections and MCP in plain English

At the time of testing, the connected account's catalogue showed **23 Assistant tools, 12 Privacy Lab tools and four Resume tools**. A saved grant makes a service eligible; the API must also be enabled, the resource permitted and the provider healthy. Open each chat's **Tools** menu for current operation names, read/write capabilities and approval labels.

| Workspace or transport | What it receives |
|---|---|
| Assistant | Internal job/document/profile tools and permitted connected-service operations. Standard mode can send original context to the chosen reasoning provider. |
| Privacy Lab | Restricted Assistant configuration with reviewed masked context. Unreviewed external reads and saved memory are withheld. Supported writes restore approved arguments in Python and still need approval. |
| Resume | Four focused Resume tools. It does not receive the general connected-account tool catalogue. |
| Our external MCP endpoint | **Only `search_documents` and `search_jobs`.** Its token lets a compatible external AI client call these two read-only tools. It does not expose Gmail, resume editing or all integrations. |
| Google integration | Our Python adapters call **Google REST APIs directly**. This is not a Google-hosted or Python MCP server. |
| GitHub integration | Our outbound client uses **GitHub-hosted MCP** for supported repository operations, plus selected REST adapters. OAuth and repository selection control access. |

Own chats call internal Python tools directly. Serving two tools over our MCP endpoint does not mean every internal function runs through MCP. The default is one planner; optional Agentic flow adds scoped service specialists. There is no LangGraph/LangChain dependency. Specialists run on demand in the existing backend and use the selected model, not additional always-running deployments.

Google identity login is separate from service authorization. **Drive/Docs/Sheets** share one grant and disconnect together. **Gmail/Contacts** have a separate card/consent, and **Calendar** is separate. GitHub is separate again. OAuth app registration is a one-time owner responsibility; other users authorize their own accounts through it, subject to provider testing/access restrictions.

## 7. Limits and remaining setup

| Limit | Current application setting |
|---|---|
| AI asks | Normal user **10/day**, owner **30/day**; resets at **00:00 UTC / 05:30 IST** |
| Masking previews | Modal **3/10** per day and local **30/100** per day, normal user/owner respectively |
| Planner | Single/Resume: **5 model turns**. Agentic: **8 shared turns**, **3 handoffs**, **3 turns/specialist**. Both: **12 total tool/delegation calls**, up to **4 per response**, no recursive delegation |
| Email | Up to **five recipients**, separate sends, body at most **12,000 characters** |
| Docs / Sheets | Docs read 16,000 characters, plain-text edit 30,000 with revision guard. Sheets edits up to 100 rows × 26 columns; 2,000 characters/cell. |
| Calendar | App-created calendar only, no guests; event duration under one week |
| GitHub | Up to 20 selected repos; reads up to 160 lines/call; existing UTF-8 edits up to 40 KB; branch/draft PR rather than direct main-branch edits |
| Documents / Resume | 30 files and 3,000 chunks/user; uploads up to 3 MB. Resume: 30 versions, 50,000 text / 100,000 LaTeX characters. |

The connected normal user's AI-ask counter reached **10/10** during the session, including user attempts and two main-account test tasks. It was not reset and the role was not promoted. Replay viewing does not use inference.

Supabase's nominal free database allocation is **500 MB**; a test-time SQL snapshot was about **17.24 MB**. Provider dashboards are authoritative. Free Vercel/Modal quotas can change and are shared account limits; future usage is not guaranteed to remain free. This session used reasoning-provider credits but did not run Modal inference. Do not add heavy packages without checking Vercel's bundle limit. See [hosting and quotas](BUILD_AND_INTERVIEW_GUIDE.md#14-deployment-local-startup-and-recovery).

**Google owner action:** sign into Cloud project **`1071492276624`** and enable:

- [Google Drive API](https://console.cloud.google.com/apis/library/drive.googleapis.com?project=1071492276624)
- [Google Docs API](https://console.cloud.google.com/apis/library/docs.googleapis.com?project=1071492276624)
- [Google Sheets API](https://console.cloud.google.com/apis/library/sheets.googleapis.com?project=1071492276624)
- [People API](https://console.cloud.google.com/apis/library/people.googleapis.com?project=1071492276624)
- [Google Calendar API](https://console.cloud.google.com/apis/library/calendar-json.googleapis.com?project=1071492276624)

API activation is separate from OAuth registration. It does not require a new scope or billing upgrade for this setup. After activation, recheck file/contact/calendar operations; reconnect only if the grant itself is missing, revoked or expired.

**LaTeX limitation:** source editing, AI conversion, versions and `.tex` export work. A full TeX compiler is not installed in the hosted app. Original PDFs preserve their uploaded bytes/layout; edited-source PDF preview/export uses ReportLab text layout and will not reproduce every LaTeX design. Export `.tex` to a TeX editor for exact rendering.

## 8. A short, honest demonstration

1. **Preflight:** open Integrations, Refresh models and test Inkling 2 Mini. Check Tools and quota. Start `start-masker.bat` if demonstrating Local · RTX 3060; keep the laptop awake. Browser buttons cannot start the BAT.
2. **RAG:** create/open a collection, add a small fictional policy file, review/index it, then attach `/collection` in Assistant. Ask for a cited fact. Explain chunking → local embedding → scoped retrieval → cited answer.
3. **Privacy:** open the saved self-email replay or run a new fictional sample. Use **View flow / Example flow** to explain original → mask → encrypted map → alias-only LLM → Python remap → approval. Show the action record for actual delivery. Never imply the animation itself sends email.
4. **Tools:** ask for a three-line README explanation from an explicitly permitted repo. Show that a write first produces an approval proposal; avoid editing a real project just to demonstrate it.
5. **Resume:** convert a short fictional resume to LaTeX, inspect the inactive draft and activate only when satisfied. Show `.tex` download and state the PDF compiler limitation.
6. **Architecture:** open Technology Map → Explore architecture. Explain the two Vercel projects, one modular FastAPI app, Supabase SQL and the separate Modal/local masking service.

Interview pitch: **“I built a workspace that retrieves document evidence and uses connected tools. The protected path keeps reviewed private values out of reasoning prompts, then restores approved function arguments in Python. I tested that with a real self-email and retained an encrypted replay. It is a controlled privacy workflow with human review, not a claim of perfect automatic masking.”**

## 9. Safety and cleanup record

- The real resume, account role, connected grants, repository allowlist and model preference were preserved.
- The successful Privacy replay and ordinary GitHub-summary conversation were kept for the user's demo. The self-email and action/audit record were intentionally retained.
- The temporary GitHub PR was closed without merge; its branch was deleted. Synthetic document/Resume fixtures were deleted. The navigation-only account was removed after the final production check.
- No approval rule was relaxed. No daily counters were reset. No real repository was renamed.
- Browser catalogue caching contains metadata only. Credentials stay server-side; private env files and temporary test harnesses are excluded from Git.
- **Local cleanup still has a limitation:** retired desktop files and six older Markdown copies remain locally under ignore rules. They are absent from the maintained Git source; the local `docs/` directory therefore still contains more than these three maintained files. The existing cleanup record says automatic approval review blocked their physical removal. Do not mistake ignored copies for active application features or delete model/configuration files to save space.
- See [security controls](BUILD_AND_INTERVIEW_GUIDE.md#11-security-controls-and-trust-boundaries) and [login, refresh and browser state](BUILD_AND_INTERVIEW_GUIDE.md#13-login-refresh-tokens-and-browser-state) for signing, encryption, rotating sessions, ownership checks and cache boundaries. These controls do not replace model-output review or provider setup.

The two technical documents explain the stable implementation. This third document records observed results and the next owner actions; update its date when those results change.

## 10. Added: switchable coordinator and specialists

**Where:** Account menu → Technology Map → Assistant execution → **Single flow / Agentic flow**. The button saves your own account setting in SQL via `GET/PUT /api/agents/flow`. Single is the default. It applies to the next Assistant or Privacy Lab message, including the next turn of an existing chat, without changing history or a request already running. Resume always keeps one focused planner.

- **Single:** one planner → permitted tools → reply.
- **Agentic:** coordinator → needed GitHub / Drive-Docs-Sheets / Gmail-Contacts / Calendar specialist → permitted Python tools → specialist report → coordinator reply. Internal collection retrieval/jobs/validation stay direct coordinator tools.
- **Assistant:** original context in either mode.
- **Privacy Lab:** reviewed aliases in either mode; encrypted map remains only in Python/SQL. Every model role preserves the same masking, permission and write-approval boundary.

Each role is a real separate model/tool loop, using the selected model with a narrower tool schema. It is not just a renamed function. Specialists cannot recursively delegate or execute approvals. Disconnected/withheld operations are never assigned. Selecting Agentic flow does not create new Google permissions or enable disabled APIs.

One ask shares the limits in section 7; no specialist receives its own fresh eight-turn allowance. More calls can increase cost and latency; compare using the same small prompt, rather than claiming multi-agent is always faster or better. The app shows total model turns, not a dollar-accurate token bill.

New answers show expandable **Agentic flow** details with the actual task, specialist, tools and returned report. These records survive in encrypted chat history and new 30-day Lab replays. The Privacy Example page also has a clearly labelled synthetic agentic illustration; playback never performs a real action. The earlier retained self-email replay predates specialists and is not rewritten to pretend that a handoff happened.

Automated tests cover real coordinator/specialist routing, Google-file-to-email chaining with synthetic tool results, cross-specialist/recursive-tool rejection, shared budgets, account-setting isolation, single-flow compatibility and unchanged Resume scope. The protected HTTP test asserts that all four coordinator/specialist calls contain aliases only, verifies the encrypted map before each call, and creates a **pending** email proposal with restored values. It does not send mail or prove Google file APIs are enabled. Earlier live provider results in section 3 remain scoped to those tested operations.

A **live reasoning-provider check** also completed a fictional Google-document → Gmail-proposal task through two specialists: **7 model turns**, **4 tool/delegation calls**, **21.51 seconds** for this single sample. It began with Inkling 2 Mini; the configured tested fallback chain also used DeepSeek V4.1 Flash. Tool results were synthetic and no Google service write or real email happened. This verifies model-driven handoff behaviour, not activation of the blocked Google APIs. It consumed provider credits; it is not a speed benchmark or a guarantee that one model always completes the task alone.

**Final deployed verification:** a disposable normal account switched both modes through the authenticated API. Browser checks then selected Agentic flow, reloaded the page and confirmed it stayed selected. The coordinator/specialist architecture disclosure and synthetic Privacy illustration opened correctly. The test account was logged out and removed, including its flow-setting row. The connected user's account choice was not changed. Single remains the default until that user chooses Agentic flow.
