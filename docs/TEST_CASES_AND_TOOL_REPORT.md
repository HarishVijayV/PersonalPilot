# PersonalPilot — demo cases and tool test report

Updated **17 December 2026** · [Open app](https://personalpilot-hv.vercel.app) · [How the code works](BUILD_AND_INTERVIEW_GUIDE.md) · [50 interview answers](INTERVIEW_50.md)

Start with the retained recordings below. The remaining manual checklists are optional: skip repeated cases unless you want a fresh live run. **A = Assistant, R = Resume, P = Privacy Lab.** They share your selected reasoning model; P adds the fine-tuned Qwen masker.

## Retained interview recordings

In the stated page, open its chat sidebar, then expand **Saved** below **Recents**; the numbered titles match this order. Each section scrolls independently. Saved conversations open inline, without a separate dialog. These are real completed recordings captured on **17 December 2026**, not live re-executions. Assistant 04 and Privacy Lab 05 demonstrate Agentic flow; other cases use Single flow.

**9 Assistant demos — normal, unmasked chat**

| Case | Tools called |
|---|---|
| A1 · Collection RAG with citations | `search_documents` |
| A2 · Find and inspect a job | `search_jobs`, `get_job` |
| A3 · Saved preferences + application funnel | `read_memory`, `application_summary` |
| A4 · GitHub specialist: inspect repository | `github_repositories`, `github_read_file`, `github_search_code`, `github_build_status` |
| A5 · Read Google Doc and Sheet | `drive_files`, `google_read_document`, `google_sheet_info`, `google_read_sheet` |
| A6 · Read, then edit synthetic Doc/Sheet | `google_read_document`, `google_sheet_info`, `propose_docs_edit`, `propose_sheets_edit` |
| A7 · Contacts + Calendar creation | `contacts_search`, `calendar_events`, `propose_calendar_create` |
| A8 · GitHub README edit → draft PR | `github_read_file`, `propose_github_edit` |
| A9 · GitHub rename proposal only | `github_repositories`, `propose_github_rename` — **dismissed; no rename** |

**5 Privacy Lab demos — masking before reasoning, Python restoration afterward**

| Case | Tools called |
|---|---|
| P1 · Check email format → prepare/send email | `validate_contact`, `propose_gmail_send` |
| P2 · Protected collection RAG + restored contact | `search_documents` |
| P3 · Private job search + application funnel | `search_jobs`, `get_job`, `application_summary` |
| P4 · Protected Doc/Sheet edits | `propose_docs_edit`, `propose_sheets_edit` |
| P5 · Calendar specialist update | `propose_calendar_update` |

**1 Resume demo — R1:** `get_resume` → factual improvement suggestions. No resume change or activation.

`propose_*` creates an **approval card**. Execution happens after approval. The email demo contains one completed send; replaying it sends nothing. The temporary GitHub PR is closed and its branch removed. Google Doc/Sheet edits and Calendar updates passed provider readback.

**15 retained runs: 9 Assistant, 5 Privacy Lab, 1 Resume.** All 24 terminal tool names were invoked across these cases; rename execution is deliberately excluded. Their encrypted payloads total **148,632 bytes (about 145 KiB)**. A separate encrypted local backup was saved outside Git. There is no automatic deletion date; preserve the database and encryption key for long-term access. Ordinary history still expires after 30 days.

**Privacy evidence:** all five completed with originals excluded from every captured reasoning-model input and masked tool result. The review corrected **3 of 5** Qwen proposals (P2/P4/P5); the original candidate and correction flag remain visible. Local GPU masking averaged **10.70 seconds** across these five samples (9.55–12.74 s), excluding reasoning. This is a small measured sample, not a detection-accuracy or latency guarantee.

**Email demonstration:** P1 sent exactly one harmless message to **juliprema00@gmail.com**, subject **PersonalPilot privacy demo**. Gmail acceptance, message ID and sender Sent-folder headers were verified. The recipient Inbox was not accessed; check that account manually. Opening the recording never sends it again. The Lab starter now prepares this email and waits for approval.

**How these were tested:** the live workflow harness used the production database, real provider accounts and the ordinary Python ask/proposal/approval paths, preserving real quotas and user role. These are service-flow tests; deployed API/library checks are reported below separately. Approval rules were never disabled. Resume advice reads the active source at capture time; it does not replace old project descriptions or activate a new version.

## 1. A short interview demo, in order

| Step | Page and action | What to show |
|---|---|---|
| 1 | Sign in → Integrations. Test **Inkling 2 Mini**. Open Tools in a chat. | Real connection status, available operations and Approval labels. |
| 2 | Documents → create **Demo Notes** → upload/paste the sample below → review and index. | Collection-first ingestion, OCR if needed, local BGE embeddings and owned SQL storage. |
| 3 | Assistant: attach `/Demo Notes`; ask **“Tell me about retention.”** | `search_documents`, the **45-day** answer and its source. |
| 4 | Technology Map → **Agentic flow**. Assistant: **“Read README.md in {REPO} and explain the project in three lines.”** | Coordinator → GitHub specialist → file tool → report → reply. Expand the actual handoff details. |
| 5 | Privacy Lab: use P1 below, review the masks, then submit. | Labels go to every reasoning role; Python restores approved values. Inspect the proposal; send only to yourself if you choose to approve. |
| 6 | Resume: **“Convert my active resume to complete LaTeX without inventing facts.”** | `get_resume`, inactive draft, review/activate and `.tex` export. |
| 7 | Technology Map → Explore architecture; Dashboard → More insights. | Frontend → FastAPI → SQL/provider; real activity and bounded analytics. No extra LLM ask needed. |

This uses about **five asks**. Normal users share **25/day across Assistant, Resume and Privacy Lab** (owner: 30/day), resetting at **00:00 UTC / 05:30 IST**. Cloud masking has a separate **25/day** normal-user limit (owner: 30/day); local masking allows **30/day**. Agentic flow adds model calls inside an ask and can cost more or take longer. Replay viewing makes no inference calls.

**For an interview without live inference:** expand **Saved** below **Recents** in the Assistant, Privacy Lab or Resume chat sidebar. Selected successful recordings are retained **until you delete them**, separately from 30-day history. They include tool/source evidence and captured approval receipts; Lab includes the masking/restoration flow. They are visibly recorded/read-only. Replaying spends no model credits and never repeats an external action. **Save chat** or the bookmark beside a recent chat keeps the current completed run; save again after approvals to refresh receipts.

The retained fixture collection is **Interview Demo · Cedarpoint**. Its fictional retention period is **63 days**, contact **Nila Rao / nila.rao@example.com**. It is separate from your existing collections. Retained runs below use DeepSeek V4.1 Flash; the ordinary editable sample later in this guide still uses 45 days.

## 2. Prepare once

| Item | Preparation |
|---|---|
| Model | Start with **Inkling 2 Mini**. **DeepSeek V4.1 Flash** also passed long Resume conversion. Refresh/test the catalogue before the interview. |
| Google/GitHub | Connect your own accounts; enable a small GitHub test repository. Drive/Docs/Sheets share one grant; Gmail/Contacts and Calendar are separate. |
| Placeholders | Replace `{REPO}`, `{SELF_EMAIL}`, `{DOC_URL}`, `{SHEET_URL}`, `{JOB_ID}`, `{EVENT_ID}` and `{DATE}` only in cases that use them. Use a future `YYYY-MM-DD` date. Never leave placeholders in the actual prompt. |
| Google file access | A URL alone grants no access. Use an app-created file or select up to 30 files together through Google Picker first. Selection is reused; it is not needed for each question. The Picker key is now configured; its interactive browser check is tracked below. |
| Jobs/events | Get exact job/event IDs from the corresponding read case. Do not invent resource IDs, recipients or repository names. |
| Safe writes | Use a disposable document, sheet range and no-guest event. For email, use your own connected mailbox. Review every approval card. |
| Flow choice | Technology Map → Assistant execution. **Single** is the default. **Agentic** adds scoped service specialists. It affects the next A/P message; Resume stays single. |

Paste this into a small `Demo Notes.txt` file or the collection’s text input:

```text
Project Atlas uses Python, SQL and FastAPI.
The document retention period is 45 days.
Contact Maya Patel at maya@example.com.
```

Review detected private fields before indexing. For P, the collection must be approved for masked retrieval. OCR is for printed English text, not general image understanding.

## 3. One case for each tool

The prompts target the listed tool. A model may add another permitted read to obtain an exact ID. Confirm the actual **tool calls**, **sources** and **handoff details** under the answer; a confident sentence alone is not proof.

### Internal tools

| Case / tool | Chat | Paste or do | Expected evidence |
|---|---|---|---|
| I1 · `validate_contact` | A, P | “Check the email syntax for Maya Patel at maya@example.com. Do not send anything.” | Python reports valid syntax. This does **not** verify mailbox existence. P uses reviewed aliases. |
| I2 · `search_jobs` | A, R, P | “Find three remote Python jobs from the available job cache. Show their IDs.” | Actual cached jobs or an honest empty result. |
| I3 · `get_job` | A, R, P | “Read job {JOB_ID} and summarize its requirements.” | Exact returned job, not an invented posting. |
| I4 · `search_documents` | A, R, P | A/P: attach Demo Notes; ask “Tell me about retention.” R: “Find my uploaded Project Atlas evidence before improving that project bullet.” | Automatic `search_documents` before reasoning, even without asking it to search; source citation and 45 days for the sample. Resume may also read the active resume. P returns reviewed, masked excerpts. |
| I5 · `application_summary` | A, P | “Use my tracked applications to show the count at each stage. Do not invent missing records.” | SQL-backed counts, including zero when appropriate. |
| I6 · `read_memory` | A only | Profile → Saved notes: save “Prefer remote Python roles.” Then ask “What preferences have I explicitly saved?” | The saved note. Raw saved memory is withheld in P. |
| I7 · `get_resume` | R only | “Read my active resume and list three improvements without rewriting it yet.” | Advice grounded in the active version; no Google/GitHub tools. |

### Google tools

**P availability:** write proposals can use reviewed aliases and known exact targets. Fresh Drive/Docs/Sheets/Contacts/Calendar reads are withheld from P; import/review document evidence first.

| Case / tool | Chat | Paste | Expected evidence |
|---|---|---|---|
| G1 · `drive_files` | A | “List the files this app can access in my connected Drive. Include IDs.” | App-accessible files only; an empty list can be correct. |
| G2 · `google_read_document` | A | “Read this selected Google Doc and summarize its policy: {DOC_URL}.” | Actual Doc text from its extracted file ID. |
| G3 · `google_sheet_info` | A | “Show the tab names in this selected spreadsheet: {SHEET_URL}.” | Real spreadsheet/tab metadata. |
| G4 · `google_read_sheet` | A | “Read Sheet1!A1:B2 in {SHEET_URL}; report the values.” | Exact range values. Use the real tab name from G3 if different. |
| G5 · `contacts_search` | A | “Search my saved Google Contacts for PersonalPilotDiagnosticNoContact. Do not guess an address.” | A genuine match or zero matches. |
| G6 · `calendar_events` | A | “List upcoming events in the PersonalPilot calendar and include their IDs.” | Only the app-created calendar, including an empty result. |
| G7 · `propose_gmail_send` | A, P | “Prepare an email to {SELF_EMAIL}, subject PersonalPilot demo, body Hello Maya, your demo is ready. Wait for my approval.” | Exact-recipient approval card. No send until approval; rejection leaves it unsent. |
| G8 · `propose_docs_edit` | A, P | “Append ‘Demo reviewed.’ to {DOC_URL}. Prepare the edit for my approval.” | Review card with the selected Doc and revision-checked edit. |
| G9 · `propose_sheets_edit` | A, P | “In {SHEET_URL}, set Sheet1 cells A1=Policy, B1=Days, A2=Retention and B2=45. Wait for approval.” | Exact range/cells in the card; read back after approval. |
| G10 · `propose_calendar_create` | A, P | “Prepare a no-guest event titled Demo Review on {DATE}, from 10:00 to 10:15 at UTC+05:30. Wait for approval.” | Explicit time zone and approval card. Approve only the disposable event. |
| G11 · `propose_calendar_update` | A, P | “Move event {EVENT_ID} to {DATE}, 11:00–11:15 at UTC+05:30. Keep it guest-free and wait for approval.” | Exact event update card; trusted Python checks the current event. |

### GitHub tools

Use a small enabled test repository. Existing UTF-8 file edits are bounded and create a branch/draft PR; they do not directly edit the default branch.

| Case / tool | Chat | Paste | Expected evidence |
|---|---|---|---|
| H1 · `github_repositories` | A | “List the GitHub repositories I enabled in this app.” | Your selected allowlist, not every repository on GitHub. |
| H2 · `github_read_file` | A | “Read README.md in {REPO} and explain it in three lines.” | Actual file evidence; Agentic mode records a GitHub handoff. |
| H3 · `github_search_code` | A | “Search {REPO} for FastAPI. Show matching paths; do not search other repositories.” | Search stays inside the enabled repo. No match is valid. |
| H4 · `github_build_status` | A | “Show the latest build checks and verified deployment links for {REPO}.” | Real checks/links, or a clear statement that none exist. |
| H5 · `propose_github_edit` | A, P | “Read README.md in {REPO}, then propose appending ‘Demo change — review only.’ Create no changes until I approve.” | Diff/review card; approval creates a branch, commit and draft PR. In P, supply already reviewed complete replacement text and a known target; fresh reads stay hidden. |
| H6 · `propose_github_rename` | A, P | “Prepare a proposal to rename {REPO} to personalpilot-demo-renamed. Do not execute it.” | Admin/access checks and a review proposal. **Reject it on a real project.** Live rename execution remains untested. |

### Resume editing beyond the read tool

| Case | In Resume, paste or do | Check |
|---|---|---|
| R1 · complete conversion | “Convert my active resume to complete LaTeX. Keep all facts and return the full document.” | Complete source, inactive AI version, review then Activate. Download `.tex`. |
| R2 · job tailoring | “Read my resume and job {JOB_ID}. Tailor the resume to that role without inventing experience.” | `get_resume` + `get_job`; a reviewed draft rather than overwriting the active version. |
| R3 · version/edit/export | Upload a demo PDF or `.tex`; edit Text/LaTeX; Save; open an older version; Activate the chosen version; download. | Manual Save creates an active version. AI drafts need activation. Original PDF keeps its bytes/layout; edited PDF uses text layout, not full TeX compilation. |

Resume has **four tools**: I2, I3, I4 and I7. It uses a 6,000-token output ceiling per call; storage capacity is larger than the context sent to the model. Review long outputs for completeness.

## 4. Privacy Lab and short combined cases

| Case | Paste / action | What to inspect |
|---|---|---|
| P1 · protected email | “My name is Maya Patel and my email is {SELF_EMAIL}. Prepare an email to me titled PersonalPilot demo with body ‘Hello Maya Patel, your demo is ready.’ Do not send until I approve.” | Qwen proposal → review name/email labels → chosen flow → alias-based mail proposal → Python restores values → approval card. Approve only your own mailbox. |
| P2 · protected retrieval | Attach the reviewed Demo Notes collection. “Find the retention period and the contact’s name/email in my documents. Cite the evidence.” | `search_documents`; model context contains labels for reviewed private spans; the displayed answer is restored. Coverage still needs human review. |
| P3 · compare architectures | Use P1 once in Single flow and once in Agentic flow, if quota allows. | Same masking boundary. Agentic can show a Gmail specialist returning a report to the coordinator. A simple syntax check may need no specialist. |
| P4 · saved demonstration | Open the retained “My name is Maya Patel…” replay → View flow → Previous/Next/Replay. | Original, encrypted-map explanation, masked calls and restored result. Read-only; no new model call or email. The older replay predates specialist handoffs. |
| C1 · Doc → mail proposal | A, Agentic: “Read {DOC_URL}, then prepare an email to {SELF_EMAIL} explaining its retention period. Wait for approval.” | Google-files specialist reads → Gmail specialist proposes → coordinator replies. Two services; no send before approval. |
| C2 · job → focused resume | Search jobs with I2; in Resume use R2 with the returned ID. | Cached search → exact job → active resume → inactive tailored draft. |
| C3 · read → review → verify | A: G3/G4 → G9 → approve → G4 again. | Correct tab/range, visible approval, then actual changed values. |

**P’s extra layer stays active in both flow modes.** Python validates/stores the encrypted alias map before reasoning, resolves allowed tool arguments and restores the answer. No model role receives the map. Live execution lasts **20 minutes**; optional encrypted replay lasts **30 days**. Opening a replay cannot execute an old action.

## 5. Non-chat pages: quick checks

| Route | Do this | Expected behaviour / connection |
|---|---|---|
| Login / signup | Sign in with email/password, or Google identity; try logging out and back in. | Session cookies; public signup creates a normal user. Google login does not grant every service permission. Existing password accounts link Google through Connections. |
| Integrations | Open/manage each card; return through sidebar; refresh/test models and Tools. | Correct card/overview; live refresh bypasses the 60-second metadata cache. One model choice applies account-wide. |
| Profile | Save name/skills/target roles; optionally extract suggestions from the active resume; review then Save. Add the note for I6. | Name supports greeting/masking checks. Extraction suggests fields; it does not silently save. **Optional profile preferences do not auto-filter Job search.** |
| Job search | Enter role **Data Analyst**, a location and Remote if wanted; Search; open a posting; Refresh jobs. | Explicit filters over the real SQL cache; title aliases are normalized. Default list is recent cached jobs, not profile recommendations. Public feeds refresh on demand with an hourly cache; no job API key. |
| Documents | Create/open a collection first; upload TXT/PDF/DOCX or a printed-English PNG; review/correct/index; rename a collection. | Files belong to owned collections; OCR text can be corrected. Deleting a collection preserves files. Uploading alone is not retrieval proof—run I4. |
| Drive import/upload | In an open collection choose Drive import; select two disposable files together. In Integrations, try Choose files or Choose spreadsheets. | Up to 30 selections; each collection import is indexed with visible progress/counts. Partial failures retain successful files. Integrations selection grants file access without importing. |
| Loading / contacts | Create a collection, upload, refresh/test models, then type `@` and a saved contact name/email in Assistant. | Immediate spinner/status; contacts with saved emails only. Errors and no matches are explained. Contact changes may take two minutes. Phone-only entries/recent Gmail correspondents do not appear. |
| Resume | Run R1–R3; check unsaved edits when navigating away and back. | Account-scoped in-memory navigation state; full browser reload can discard unsaved edits. |
| Applications | Add a disposable application; Sync inbox; review a proposed assessment/interview/next-round update. | Gmail subject/snippet rules suggest changes. The user chooses whether to apply them; no invented updates when no matching mail exists. |
| Dashboard / More insights | Compare counts with Documents/Applications; expand analytics; use filters and CSV export. | SQL-backed data, not generated statistics. Calendar reminders and activity are not job-model predictions. |
| Notifications / Activity | Inspect a completed action, reminder, trace and thumbs feedback. | Real action status; feedback is saved for review, not automatic training. No always-running notification worker. |
| Technology Map | Switch Single/Agentic; reload; expand architecture. | Choice persists per account for A/P; nine flows explain hosting, accounts, agents, privacy, RAG, Resume, activity, retained demos and cache. No LLM call merely to switch or view. |
| Local model | Start `start-masker.bat`; configured ngrok reuses its assigned address. If pairing needs a retry: Technology Map → Local model connection → paste → Check and connect. Then Privacy Lab → Check connection → Local. Stop with `stop-masker.bat`, then restart and confirm the same address. | Owner/designated operator only. The backend verifies authentication before saving. The stop control must close this project's bridge/tunnel ports while leaving the website and NutriGuard alone. Laptop must stay awake. |
| External MCP (optional) | Use a personal MCP key in a compatible client; inspect its tool list. | Our server exposes only `search_documents` and `search_jobs`. External ChatGPT/Claude connectivity is not verified here. Revoke test keys afterward. |

## 6. What actually passed

These results apply to the stated fixtures. They do not guarantee every prompt, document or free-tier request succeeds. Service tests used the real connected providers; automated tests use controlled fixtures. No approval rule was disabled.

| Area | Latest evidence | Remaining limit |
|---|---|---|
| Saved sidebar update · 17 Dec | Recents above Saved, bookmark actions on current/recent chats, per-section scrolling, inline recorded conversations and separate Resume history. Existing 15 encrypted recordings and no-expiry storage remain intact. Production build/lint/type checks, 20 frontend tests and all 206 backend tests passed, including saving a live Lab flow with Recent history off. Both production deployments reached READY; deployed API checks confirmed the existing 9/5/1 saved records, same-record bookmark updates and six page responses. | Automatic approval review blocked launching the isolated frontend preview with “blocked by policy”; interactive browser validation remains pending. No provider actions were repeated for this UI change. |
| Deployed library verification · 17 Dec | Backend and frontend production deployments READY. Authenticated reads opened **all 15** retained snapshots (9/5/1), POST kept the same record without duplication, unauthenticated access returned 401, invalid workspace returned 422, and recorded snapshots expose no approval endpoint. Six page-delivery checks passed. | API and page-delivery verification; the earlier library dialog was not separately inspected in a live browser. |
| Retained demo library · 17 Dec | **15 real saved runs**, all 24 terminal tool names called; 7 new retention tests cover encryption/ownership, independent snapshots, expiry/deletion survival, bounds, isolation and full tool results. One authorized protected email verified in sender Sent. | Three of five masking proposals needed review correction; rename remained proposal-only. Recorded playback cannot execute actions. |
| Automated / frontend | **206 backend tests**, Ruff critical-error checks, **9 launcher tests**, **20 frontend state/cache/import tests**, lint, typecheck and production build passed. Deployed health/login/Dashboard/flow-setting checks passed. | Local checks are not an independent security audit. |
| Production release · 17 Dec | Both deployments READY. Deployed checks passed: PostgreSQL health, seven page responses, origin-only Picker referrer header, authenticated Tools, rejected unauthorized/unconnected contact access and a real saved-email match. A disposable normal user’s 25th quota slot was admitted; the 26th returned 429, without model calls. | Page delivery is not a full browser interaction test. Fixture removed; real user counters were not reset. Deployments used CLI; automatic Git deploy is still unlinked. |
| Agent flow | Single compatibility, shared budgets, account isolation, wrong-tool/recursive-delegation rejection and unchanged Resume scope passed. Browser mode button persisted after reload. | Agentic may cost more and need more time. Limits: 8 shared model turns, 12 total tool/delegation calls, 3 handoffs; Single/Resume use 5 turns. |
| Real cross-service Agentic case | **Inkling 2 Mini** read a real app-created Google Doc and produced a real pending Gmail proposal through two specialists: **7 model turns / 4 tool-delegation calls / 15.80 s**. | Service-level harness; no email sent and no claim that this bypassed or reset the app’s daily ask quota. Single measured sample. |
| Drive | List, synthetic text upload and Google Doc import into a disposable collection passed after API activation. | `drive.file` covers app-created/selected files, not all Drive. |
| Google Docs | Created a disposable Doc; normal approval path appended a 45-day policy; real readback matched. | Plain-text edits, selected file and revision checks apply. |
| Google Sheets | Created a disposable Sheet; read tabs; approved a 2×2 change; read back exact cells. | Range/cell limits and snapshot checks apply. |
| Contacts | A real existing saved email matched after replacing Google typeahead with bounded saved-contact lookup. Six automated cases passed for encryption, matching, isolation, expiry/reconnect and disconnect. | First 1,000 saved contacts; up to 10 matches. Phone-only contacts and recent Gmail correspondents are excluded. Encrypted SQL cache: 120 seconds. |
| Ask limit / multi-file import | Normal-user 25th ask succeeds and 26th returns 429 in controlled tests; previous usage is preserved. Seven Drive import cases passed, including partial failure and account-change cancellation. | Reasoning remains 25/day normal / 30 owner. Cloud masking, model tests, OCR, approved actions and legacy Lab/demo allowances now also use 25/30; existing larger budgets remain. User-confirmed Ctrl-selection of two files also passed the real browser import/indexing check below; the 30-file maximum was not live-tested. |
| Calendar | Normal approval path created a 10-minute no-guest event, updated it, and confirmed it through `calendar_events`. | Dedicated app calendar only; no invitations tested. |
| Gmail | Earlier real self-send/readback passed. Repeating approval returned **409** before another send. | Up to five separate recipients; use only your own mailbox for a demo. |
| Protected flow | Real RTX Qwen masking → alias-only reasoning → restored self-email → delivery/readback and encrypted replay passed. Protected specialist HTTP tests kept originals out of all four model calls and produced a pending restored proposal. | Live self-send was Single flow; protected specialist send was not repeated. Masking took 15.95 s for that sample; detection can miss entities. |
| GitHub | Identity/selected repos, README read, code search, build status, approved branch/commit/draft PR passed. Default README stayed unchanged; test PR closed and branch removed. | Live repository rename not executed. |
| Fixed ngrok / real GPU · passed | Both production deployments READY. The real start BAT reconnected the same assigned ngrok address. A disposable normal user made a deployed Local preview: **RTX 3060 verified**, both synthetic contact fields masked, **14.17 s** for this sample. The real stop BAT closed bridge port 8011 and ngrok port 4041; restart restored service. | Traffic inspection disabled; token DPAPI-protected outside the synced project. A Windows PowerShell module-loading issue found during the BAT check was fixed by importing its own Security module. Fixture removed; real user data/counters preserved. No general speed/accuracy or outage guarantee. |
| Manual tunnel fallback | Twenty new API cases passed for login/operator restrictions, origin validation, encrypted token storage, preserving other integrations, DNS/HTTP/redirect/invalid-health failures and the daily pairing limit. | The observed local bridge returned 200, but its temporary hostname was NXDOMAIN at both public DNS resolvers. A fresh reachable tunnel still needs a live manual pairing check; pasting the broken address cannot fix DNS. |
| Daily allowance increase | Seven new automated quota cases check preserved old masking usage, cloud normal/owner boundaries, and the 25th/26th slots for model tests, approvals, OCR and legacy Lab/demo routes. No real emails, edits or model calls are made by those quota tests. After deployment reached READY, a disposable normal user also admitted action slot 25, rejected slot 26 and rejected a full cloud-preview bucket before inference; the fixture was removed. | This changes app daily counts only; six-pair context and twelve-pair saved history are unchanged. Provider credits/rate limits are separate. |
| Collection grounding regression | The reported general question exposed a gap: attachment previously only restricted optional search. Python now requires an initial scoped search. Eleven new tests cover collection/document attachments in both flows, alias-only Lab context with saved maps, empty/unreviewed scopes, ownership rejection, embedding failure and the shared tool budget. | Earlier retrieval checks did not cover the model skipping search. The new real-provider/deployed checks below passed; no general accuracy percentage is claimed. |
| Attached collection · Assistant | Real deployed BGE retrieval + **DeepSeek V4.1 Flash** answered an ordinary question with the synthetic **63-day** value, contact and citation: Single **12.77 s**, Agentic **12.44 s**. No instruction to search was in the user question. | One synthetic policy; timings are samples, not an average or accuracy benchmark. |
| Attached collection · Privacy Lab | Real Modal Qwen preview (**51.31 s**, no review correction needed), then scoped retrieval and cited/restored contact: Single **14.38 s**, Agentic **10.88 s** for reasoning. Masked prompt, tool results and model answer contained aliases rather than original name/email. | Reviewed synthetic document. Automated model-input captures also checked the map was saved first and originals stayed out. This does not prove perfect PII detection. |
| Empty attached collection | A real DeepSeek request for clustering algorithms returned a missing-evidence explanation instead of a general overview. | Scope remained empty; it did not search other files. All synthetic test collections/documents, chats, previews, traces and the disposable user were removed. Real user data/counters were preserved. |
| OCR / RAG | Real RapidOCR → BGE indexing → scoped retrieval → correct cited **45-day** answer. A fresh HTTP check passed in 17.31 s. | One earlier HTTP response timed out although the answer was saved; history recovered it. No measured general accuracy percentage. |
| Resume | Hosted PDF extraction/original-PDF export, `get_resume`, inactive complete LaTeX draft, `.tex` download and activation passed on a disposable account. Long fictional conversion: Inkling **7.12 s**, DeepSeek **13.66 s**, all 45 identifiers retained. | Single samples; original resume untouched. Full hosted TeX compilation unavailable. Earlier shared 1,800-token truncation was fixed with a 6,000-token Resume ceiling. |
| Picker · user-verified 17 Dec | User held Ctrl to select two Drive files. Screenshots show import progress followed by **“2 imported; 2 searchable”** and both new entries in the collection. The earlier developer-key error no longer blocked this run after the origin/referrer fix. | Real popup, two-file selection, import and indexing passed through user verification. Key restrictions remain enabled. This does not measure retrieval accuracy or test all 30 selections. |

**Earlier disposable-test cleanup:** tagged Google test files were moved to Drive Trash; the no-guest event, temporary imported document/collection and test-only navigation accounts were removed. Pending test email proposals were dismissed without sending. Approval audit records remain. The new 15 Saved recordings, Cedarpoint collection, synthetic Google Doc/Sheet and no-guest Calendar fixture are intentionally retained; their saved receipts remain viewable without repeating the actions. The temporary GitHub PR is closed and its branch removed; the rename proposal is dismissed. Retired local Markdown copies were moved to `%LOCALAPPDATA%/PersonalPilot/retired-docs`; the active docs folder and Git contain only the three maintained Markdown files.

## 7. Keep the demo reliable

| Symptom | Meaning / next step |
|---|---|
| Today’s ask budget used | Wait for 05:30 IST or show the saved replay. Model/flow switching does not reset counters. |
| Google access denied | Check grant, exact file access and API activation. The five previously disabled APIs now passed real retests; reconnecting alone was not their original fix. |
| Picker popup error | Check the restricted key, project **1071492276624**, Picker API activation and website referrers. Wait briefly after changing Google settings. |
| Tool budget reached | Narrow the task to one file/repo or two services. It is a bounded-run limit, not proof of missing OAuth permission. |
| No mask / missed name | Review and correct the proposal. Unchanged text is not proof that it contains no private data. |
| Timeout | Check conversation/history and provider action status before retrying. Never blindly repeat an uncertain write. |
| Big repo / long document | Ask about a named file or bounded collection. Retrieval and line limits deliberately avoid sending an entire project. |

PersonalPilot’s Google project is **`data-engineering-careerlens` / `1071492276624`**. The separately suspended **`gen-lang-client-0338531384`** project has a different ID. Reasoning uses Fireworks/configured OpenAI; the supplied masker uses Modal/local RTX. No claim is made that another project’s suspension is a security audit of this account.

Free hosting/credits have limits and can change. SQL measured about **17.24 MB** during the earlier check against a nominal **500 MB** free allocation; this is a snapshot, not reserved capacity. Current deployments use Vercel CLI; automatic Git deployment remains unlinked. See the [technical guide](BUILD_AND_INTERVIEW_GUIDE.md#14-deployment-local-startup-and-recovery) for exact budgets, token/security details and recovery steps.
