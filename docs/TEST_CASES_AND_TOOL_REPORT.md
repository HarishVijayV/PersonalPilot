# PersonalPilot — demo cases and tool test report

Updated **17 December 2026** · [Open app](https://personalpilot-hv.vercel.app) · [How the code works](BUILD_AND_INTERVIEW_GUIDE.md) · [50 interview answers](INTERVIEW_50.md)

Start with the retained recordings below. The remaining manual checklists are optional: skip repeated cases unless you want a fresh live run. **A = Assistant, R = Resume, P = Privacy Lab.** They share your selected reasoning model; P adds the fine-tuned Qwen masker.

## Retained interview recordings

In the stated page, open its chat sidebar, then expand **Saved** below **Recents**; the numbered titles identify the cases below; the sidebar itself is ordered by last chat activity. Each section scrolls independently. Saved conversations open inline, without a separate dialog. These are real completed recordings captured on **17 December 2026**, not live re-executions. Assistant 04 and Privacy Lab 05 demonstrate Agentic flow; other cases use Single flow.

**9 Assistant demos — normal, unmasked chat**

| Case | Tools called |
|---|---|
| A1 · Collection RAG with citations | `search_documents` |
| A2 · Find and inspect a job | `search_jobs`, `get_job` |
| A3 · Saved preferences + application funnel | `read_memory`, `application_summary` |
| A4 · Inspect a GitHub repository | `github_repositories`, `github_read_file`, `github_search_code`, `github_build_status` |
| A5 · Read Google Doc and Sheet | `drive_files`, `google_read_document`, `google_sheet_info`, `google_read_sheet` |
| A6 · Read, then edit synthetic Doc/Sheet | `drive_files`, `google_sheet_info`, `google_read_sheet`, `propose_docs_edit`, `propose_sheets_edit` |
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

**1 Resume demo — R1:** `get_resume` → `edit_resume`: correct synthetic Word CGPA 8.96 → 8.95, retain other text/formatting, save an inactive draft and give factual advice. Downloaded DOCX readback passed; your real active resume stayed unchanged.

`propose_*` creates an **approval card**. Execution happens after approval. The email demo contains one completed send; replaying it sends nothing. The temporary GitHub PR is closed and its branch removed. Google Doc/Sheet edits and Calendar updates passed provider readback.

**15 retained runs: 9 Assistant, 5 Privacy Lab, 1 Resume.** All 25 terminal tool names were invoked across these cases; rename execution is deliberately excluded. Their current encrypted payloads total **425,756 bytes (about 416 KiB)**. A separate encrypted local backup was saved outside Git. There is no automatic deletion date; preserve the database and encryption key for long-term access. Ordinary history still expires after 30 days.

**Privacy evidence:** all five retained Lab cases excluded original names/emails from captured reasoning inputs and masked tool results. Two current proposals (P4/P5) required review corrections. Their five GPU masking samples averaged **11.10 seconds** (9.56–12.74 s), separate from reasoning. This is not a general accuracy or speed benchmark.

**Email demonstration:** P1 sent exactly one harmless message to **juliprema00@gmail.com**, subject **PersonalPilot privacy demo**. Gmail acceptance, message ID and sender Sent-folder headers were verified. The recipient Inbox was not accessed; check that account manually. Opening the recording never sends it again. The Lab starter now prepares this email and waits for approval.

**How these were tested:** the live workflow harness used the production database, real provider accounts and ordinary Python ask/proposal/approval paths, preserving quotas and user role. These are service-flow tests; deployed API/browser checks are separate below. Approval rules were never disabled. R1 now uses a synthetic inactive Jack Smith Word resume, with native DOCX readback verified. It did not change your real active resume.

### A simple live Drive demonstration

> Read my Google Doc named **Demo policy** and my spreadsheet named **Demo tracker**. Show the spreadsheet tabs, read its first two rows, and compare the retention values. Do not edit anything.

These distinctive words resolve the existing PersonalPilot interview demo policy/tracker fixtures. Titles ignore case and punctuation; partial words must identify one accessible file. For your own files, choose them in Integrations once if this app has no access yet, then refer to them by name. Duplicate titles require a choice. Internal tool traces may still show IDs for debugging; user prompts do not need them. Saved recordings contain the exact successful requests/results that ran; all affected recordings now use natural prompts without function or specialist names. Original encrypted versions were backed up separately.

**Retest policy:** the original sent-email receipt stays preserved. Its fresh natural-prompt retest prepared a draft and rejected it; no second email was sent. Other affected recordings were replaced under their existing Saved IDs.

## 1. A short interview demo, in order

| Step | Page and action | What to show |
|---|---|---|
| 1 | Sign in → Integrations. Test **DeepSeek V4.1 Flash**. Open Tools in a chat. | Real connection status, available operations and Approval labels. |
| 2 | Documents → create **Demo Notes** → upload/paste the sample below → review and index. | Collection-first ingestion, OCR if needed, local BGE embeddings and owned SQL storage. |
| 3 | Assistant: attach `/Demo Notes`; ask **“Tell me about retention.”** | `search_documents`, the **45-day** answer and its source. |
| 4 | Technology Map → **Agentic flow**. Assistant: **“Explain my portfolio repository in three lines using its README.”** | Coordinator → GitHub specialist → file tool → report → reply. Expand the actual handoff details. |
| 5 | Privacy Lab: use P1 below, review the masks, then submit. | Labels go to every reasoning role; Python restores approved values. Inspect the proposal; send only to yourself if you choose to approve. |
| 6 | Resume: open the synthetic Word version, then ask **“Correct my CGPA from 8.96 to 8.95. Keep all other wording and formatting. Save a separate draft; do not activate it.”** | Selected version read → inactive Word edit → review/download `.docx`. |
| 7 | Technology Map → Explore architecture; Dashboard → More insights. | Frontend → FastAPI → SQL/provider; real activity and bounded analytics. No extra LLM ask needed. |

This uses about **five asks**. Accounts share **50 asks/day across Assistant, Resume and Privacy Lab**, resetting at **00:00 UTC / 05:30 IST**. Cloud masking has a separate **50/day** limit; local masking allows **50/day** (owner: 100). Agentic flow adds model calls inside an ask and can cost more or take longer. Replay viewing makes no inference calls.

**For an interview without live inference:** expand **Saved** below **Recents** in Assistant, Privacy Lab or Resume. Opening a saved chat or its recorded flow spends no model credits and repeats no actions. These are **normal chats with a message box**: send a follow-up to continue, with replies automatically kept in the same bookmark until deleted. Each request uses the last **6 question–answer pairs + new message**; the latest **12 pairs** are retained. Lab follow-ups require fresh masking/review. Old action receipts remain recorded; new writes need approval. **Save chat** or the bookmark beside a Recent keeps a completed chat; approvals also refresh captured receipts.

**Saved continuation check:** open a Saved entry → confirm the usual message box → ask “Summarize your previous answer in one sentence” → reopen the same entry and verify the new pair. In Lab, mask/review that follow-up before sending. The chat stays only in Saved, ordered by its new activity. Use a copied/disposable case when preserving an exact interview recording matters: continued chats retain the latest 12 pairs rather than every message forever.

The retained fixture collection is **Interview Demo · Cedarpoint**. Its fictional retention period is **63 days**, contact **Nila Rao / nila.rao@example.com**. It is separate from your existing collections. Retained runs use DeepSeek V4.1 Flash; the ordinary editable sample later in this guide still uses 45 days.

## 2. Prepare once

| Item | Preparation |
|---|---|
| Model | Use **DeepSeek V4.1 Flash** first for these saved natural-prompt cases. **Inkling 2 Mini** also passed simple tools and long synthetic Resume conversion. Refresh/test the catalogue before the interview. |
| Google/GitHub | Connect your own accounts; enable a small GitHub test repository. Drive/Docs/Sheets share one grant; Gmail/Contacts and Calendar are separate. |
| Names, not IDs | Use the demo titles below, or replace them with your own visible file/repository names. The assistant/Python resolve internal IDs. If names collide, choose the intended file or clarify its title; never guess. |
| Google file access | A URL alone grants no access. Use an app-created file or select up to 30 files together through Google Picker first. Selection is reused; it is not needed for each question. The Picker key is now configured; its interactive browser check is tracked below. |
| Jobs/events | Ask for the first matching job or name the event. The app resolves the target internally. Create the future event with G10 before trying G11. |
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

The prompts target the listed tool. A model may add a permitted read to resolve a name internally; you do not need to copy the returned reference. Confirm the actual **tool calls**, **sources** and **handoff details** under the answer; a confident sentence alone is not proof.

### Internal tools

| Case / tool | Chat | Paste or do | Expected evidence |
|---|---|---|---|
| I1 · `validate_contact` | A, P | “Check the email syntax for Maya Patel at maya@example.com. Do not send anything.” | Python reports valid syntax. This does **not** verify mailbox existence. P uses reviewed aliases. |
| I2 · `search_jobs` | A, R, P | “Find three analyst jobs and summarize their requirements.” | Actual cached jobs or an honest empty result. |
| I3 · `get_job` | A, R, P | “Find analyst jobs, then read the first result and explain its requirements.” | Search supplies the real job reference internally; no copy/paste step. |
| I4 · `search_documents` | A, R, P | A/P: attach Demo Notes; ask “Tell me about retention.” R: “Find my uploaded Project Atlas evidence before improving that project bullet.” | Automatic `search_documents` before reasoning, even without asking it to search; source citation and 45 days for the sample. Resume reads the selected editor version, otherwise active. P returns reviewed, masked excerpts. |
| I5 · `application_summary` | A, P | “Use my tracked applications to show the count at each stage. Do not invent missing records.” | SQL-backed counts, including zero when appropriate. |
| I6 · `read_memory` | A only | Profile → Saved notes: save “Prefer remote Python roles.” Then ask “What preferences have I explicitly saved?” | The saved note. Raw saved memory is withheld in P. |
| I7 · `get_resume` | R only | “Read the resume open in my editor and list three factual improvements. Do not rewrite it yet.” | Selected-version evidence; no Google/GitHub tools. |
| I8 · `edit_resume` | R only | Open a synthetic Word resume containing CGPA 8.96. “Correct my CGPA from 8.96 to 8.95. Keep all other wording and formatting, and save a separate draft.” | Exact Word correction, inactive draft, original selected version unchanged. |

### Google tools

**P availability:** write proposals accept reviewed file/event names; trusted Python resolves the unique authorized target without exposing fresh file contents to reasoning. Fresh Drive/Docs/Sheets/Contacts/Calendar reads are withheld from P; import/review document evidence first.

| Case / tool | Chat | Paste | Expected evidence |
|---|---|---|---|
| G1 · `drive_files` | A | “Show the names of the Drive files available to this app.” | App-accessible names; an empty list can be correct. |
| G2 · `google_read_document` | A | “Read my Google Doc named Demo policy and summarize its policy.” | Python resolves its unique accessible name; no file ID required. |
| G3 · `google_sheet_info` | A | “Show the tabs in my spreadsheet named Demo tracker.” | Real spreadsheet/tab metadata. |
| G4 · `google_read_sheet` | A | “Read the first two rows of Demo tracker and explain the values.” | The assistant chooses the first tab and translates rows into a bounded range internally. |
| G5 · `contacts_search` | A | “Search my saved Google Contacts for PersonalPilotDiagnosticNoContact. Do not guess an address.” | A genuine match or zero matches. |
| G6 · `calendar_events` | A | “Show upcoming events in my PersonalPilot calendar.” | Event titles and times; internal IDs stay behind the scenes. |
| G7 · `propose_gmail_send` | A, P | “Prepare an email to juliprema00@gmail.com, subject PersonalPilot demo, body Hello Maya, your demo is ready. Wait for my approval.” | Exact-recipient review card; nothing sends before approval. |
| G8 · `propose_docs_edit` | A, P | “Append Demo reviewed. to my Google Doc named Demo policy. Show the change for approval.” | Trusted Python resolves the title; revision-checked edit remains pending until approval. |
| G9 · `propose_sheets_edit` | A, P | “In Demo tracker, replace the first two rows with headers Policy and Days, then Retention and 63. Show the proposal first.” | Python resolves the title; the assistant builds the range. Exact cells appear for review. |
| G10 · `propose_calendar_create` | A, P | “Prepare a no-guest event named Demo Review tomorrow, 10 to 10:15 am IST. Wait for approval.” | The model has the current date; review the resolved date/time before approving. Keep public demo scheduling details visible during Lab review. |
| G11 · `propose_calendar_update` | A, P | “Move the event named Demo Review to tomorrow, 11 to 11:15 am IST. Keep it guest-free and wait for approval.” | Trusted Python resolves one matching upcoming event; no event ID to copy. |

### GitHub tools

Use a small enabled test repository. Existing UTF-8 file edits are bounded and create a branch/draft PR; they do not directly edit the default branch.

| Case / tool | Chat | Paste | Expected evidence |
|---|---|---|---|
| H1 · `github_repositories` | A | “List the GitHub repositories I enabled in this app.” | Your selected allowlist, not every repository on GitHub. |
| H2 · `github_read_file` | A | “Read the README in my portfolio repository and explain the project in three lines.” | Assistant lists enabled repos first and resolves the unique portfolio name. Clarify if several match. |
| H3 · `github_search_code` | A | “Search my portfolio repository for FastAPI and show matching paths.” | Search remains inside the enabled repository. No match is valid. |
| H4 · `github_build_status` | A | “Show build checks and verified deployment links for my portfolio repository.” | Real checks/links, or a clear statement that none exist. |
| H5 · `propose_github_edit` | A, P | “Propose appending Demo change — review only. to the README in my portfolio repository. Wait for approval.” | A reads the current README first. P needs reviewed replacement content; fresh repo reads remain hidden. A short enabled repo name also works. |
| H6 · `propose_github_rename` | A, P | “Prepare a proposal to rename my enabled portfolio repository to personalpilot-demo-renamed. Do not execute it.” | A resolves the enabled name. In P, use its exact visible short repository name. **Do not approve on a real project.** |

### Resume editing beyond the read tool

| Case | In Resume, paste or do | Check |
|---|---|---|
| R1 · exact Word edit | Open a synthetic Word resume. “Correct my CGPA from 8.96 to 8.95. Keep all other wording and formatting. Save a separate draft for review; do not activate it.” | Read selected version, inactive Word draft, download `.docx` and check correction/formatting. |
| R2 · job tailoring | With a Word resume open: “Find analyst jobs, read the first matching job and tailor this resume without inventing experience.” | Jobs/read evidence → inactive Word draft; review facts and download. |
| R3 · version/edit/export | Upload demo Word → Preview → Expand / Two pages / 100%. Edit Word → change text → Save → check refreshed Preview → download. Open older versions without activation. Upload a demo PDF separately. | Word formatting appears in Preview; manual Save creates an active version and refreshes it. AI drafts require activation. PDF is view/download only. No local renderer or BAT required. |

Resume has **five tools**: I2, I3, I4, I7 and I8. It uses a 6,000-token output ceiling per call; storage capacity is larger than the context sent to the model. Review long outputs for completeness.

## 4. Privacy Lab and short combined cases

| Case | Paste / action | What to inspect |
|---|---|---|
| P1 · protected email | “My name is Maya Patel. Check whether juliprema00@gmail.com has valid email format, then prepare a message to it titled PersonalPilot privacy demo, body Hi, this is Maya Patel. This is a harmless privacy demonstration. Wait for approval.” | Qwen proposal → review name/email labels → chosen flow → alias-based mail proposal → Python restores values → approval card. Approve only your own mailbox. |
| P2 · protected retrieval | Attach the reviewed Demo Notes collection. “Find the retention period and the contact’s name/email in my documents. Cite the evidence.” | `search_documents`; model context contains labels for reviewed private spans; the displayed answer is restored. Coverage still needs human review. |
| P3 · compare architectures | Use P1 once in Single flow and once in Agentic flow, if quota allows. | Same masking boundary. Agentic can show a Gmail specialist returning a report to the coordinator. A simple syntax check may need no specialist. |
| P4 · saved demonstration | Open the retained “My name is Maya Patel…” replay → View flow → Previous/Next/Replay. | Original, encrypted-map explanation, masked calls and restored result. Viewing is read-only; no new model call or email. Return to its normal chat composer to continue with a freshly reviewed follow-up. |
| C1 · Doc → mail proposal | A, Agentic: “Read Demo policy, then prepare an email to juliprema00@gmail.com explaining its retention period. Wait for approval.” | File-name resolution → Google-files specialist → Gmail proposal → coordinator. No send before approval. |
| C2 · job → focused resume | In Resume: “Find analyst jobs, read the first result and suggest changes to my active resume for that role.” | Search → exact result internally → active resume → advice/draft. |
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

These are bounded synthetic cases with real connected providers and ordinary approval rules. Automated checks use controlled fixtures. No usage counter or role was changed to make tests pass.

| Area | Latest result | Practical limit |
|---|---|---|
| Saved library | **15 entries, stable Saved IDs:** 9 Assistant / 5 Lab / 1 Resume. All **25 terminal tools** invoked. | No expiry while saved; latest 12 pairs retained, 6 pairs sent per ask. Database/key must survive. |
| Natural prompts | A1–A9, P2–P5 and R1 retaken without tool/specialist names; P1 retested as draft/reject while preserving its original sent receipt. | P3 made extra document searches; models can make unnecessary calls. No guarantee for every combination. |
| Assistant RAG | Ordinary attached-collection question returned fictional **63 days**, contact and citation. Latest reasoning sample **7.26 s**. | Earlier optional-search bug fixed with required scoped retrieval. No general accuracy percentage measured. |
| Lab RAG | Reviewed aliases → protected search → cited/restored contact passed. Latest reasoning **19.25 s**, masking **11.17 s**. Both flow modes passed earlier scoped RAG checks. | Detection needs review; fresh Google/GitHub reads remain withheld in Lab. |
| Jobs / applications / notes | Cached search, exact job details, owned funnel and saved-preference lookup passed. Honest zero counts/empty notes when absent. | Public feeds are cached; profile preferences do not auto-filter Job search. |
| Google files | Real list/read/import/upload; named Doc/Sheet reads, tabs/ranges and approved edits passed provider readback. | Selected/app-created files only. One latest combined read took **144.44 s**; latency varies. |
| Google Picker | User Ctrl-selected two files; both imported and became searchable. | Up to 30 supported; full 30-file batch not live-tested. |
| Calendar | Real guest-free create/update/readback. Agentic P5 updated the protected event through a specialist. | Dedicated app calendar; no attendee invites tested. |
| Gmail | Exactly **one** retained harmless send to juliprema00@gmail.com. Acceptance and sender Sent headers verified. New test draft was rejected. | Recipient Inbox not accessed. Format validation does not verify mailbox existence. |
| Contacts | Existing saved-contact lookup passed. Latest requested-email search returned zero matches. | **Adding the two requested demo contacts is pending Google Contacts sign-in/import.** Current OAuth scope is read-only; no fake contacts were inserted. |
| GitHub | Real repository/file/code/build reads and approved separate branch/draft PR passed. Test PR #4 was closed and its branch deleted; default branch unchanged. | Agentic A4 first exhausted its budget, then had invalid arguments; after evidence-reuse improvements it passed in **7 model calls / 50.84 s**. Rename was proposed and rejected, never executed. |
| Resume | Selected synthetic Jack Smith Word read; exact CGPA edit saved inactive. Downloaded `.docx` retained other text, bold/italic, table and link. **3 calls / 13.55 s**, DeepSeek V4.1 Flash. Real active PDF unchanged; original Saved ID preserved. | Larger rewrites can alter layout; formatted browser preview can differ from Microsoft Word pagination. PDFs are view-only. |
| Resume file handling | PDF exact original bytes retained; PDF edit/conversion rejected. Word manual and AI edits export native `.docx`. | LaTeX rendering was removed. Check final Word pagination in Word. |
| Flow architecture | Single and Agentic tested; same selected model, scoped specialists, bounded handoffs, protected labels in every Lab reasoning role. | Single/Resume 5 model turns; Agentic 8 total; 12 tool/delegation calls. 50/day does not increase these per-request budgets. |
| Chat UI / cache | Numbered sources; friendly cards/rejection; actual tool details; copy/edit branches; owned Stop; 60-second, 32-entry metadata cache. | Stop cannot undo completed writes. Source code inside fenced blocks remains unchanged. |
| Automated checks | **258 backend tests** from the Word release; **30 frontend tests** now pass, including unsafe Word-link cases. Frontend lint/types/build and dependency audit passed. Earlier 9 pairing/launcher and critical Ruff checks passed. | Preview changes are frontend-only; the backend and masker were not modified in this update. These checks are not an independent security audit. |
| Production release · 17 December | Both deployments reached **READY**. Live Word upload → manual save → AI exact edit → `.docx` readback passed; deployed DeepSeek sample **17.89 s**. PDF exact bytes, edit/conversion rejection, removed renderer route and rejected `.tex` upload passed. Browser Word save/preview/download link, PDF view-only and updated Technology details/flow passed. Disposable normal account removed. | Real active PDF and existing Saved IDs preserved; no real usage counter reset. An extra CLI inspection command was blocked by automatic review; the existing deployment jobs independently reported READY and live checks passed. |
| Browser presentation | Light/dark login illustration and pause passed; mobile had no horizontal overflow. Saved chat opened with its composer, numbered source/file type, actual Single-flow tools, editable user message/Cancel, document text, cell grids, Calendar card and clear rejection. Source target was a new tab. | Cards used explicitly labelled synthetic UI fixtures; real provider actions were checked separately above. |
| Continuous login flow | Large messages now travel into/out of service boxes; icon controls pause or step through all eight stages. The masked final reply appears before Python restores it. The landing illustration now uses Jack / jack@example.com. On production, all eight desktop steps kept identical hero/form coordinates; **1366×768 fit without page scrolling**. Mobile **390 px** had no horizontal overflow; light/dark and pause passed. | Fictional animation only, no inference or email. Small screens scroll vertically; paused messages stay full-size. |
| Allowances | Current quota tests admit slot **50** and reject **51**; prior usage preserved. Most feature buckets are separate; asks are shared across the three chats. | Local owner allowance remains 100. Provider credits, traffic/rate limits and storage are separate. No unlimited free service claim. |

**Latest focused fixes and checks:**

| Check | Result |
|---|---|
| Word workflow | PDF/Word uploads only. Manual Word save and AI inactive drafts; `.docx` downloads. Formatted browser preview, zoom and an expanded two-page view replace the plain-text preview. Small corrections preserve existing native styles where possible. |
| Formatted preview retest | Live synthetic two-page DOCX showed headings, spacing, table and links. Expanded two-page layout, 100% zoom and mobile Fit passed. Typing a correction → Save refreshed the formatted preview; downloaded styles and link relationships were unchanged. Unsafe link disabled; ordinary link opens a new tab. No model calls. Disposable account removed; real active resume and 15 Saved chats preserved. |
| PDF safety | Original view/download unchanged. PDF edits and Word conversion requests return a clear refusal. |
| Resume simplification | LaTeX controls, compiler endpoint, Docker image/build and BAT preparation removed. Historical stored versions remain accessible as Word copies. |
| Masker launcher | Actual Stop → Start → authenticated hosted registration passed using the same fixed ngrok address. Fresh synthetic masking passed in **10.94 s**, with actual GPU offload verified on **NVIDIA GeForce RTX 3060 Laptop GPU**. No LaTeX/Docker preparation ran in RTX masker-only mode. |
| Clarification | Two-turn ambiguous-edit regression stops after one clarification; missing required recipients/targets are never guessed. |
| Repeated demo Doc text | Three normal and three private approved review appends came from repeated demo captures, not an autonomous loop; audit evidence left intact. |
| Landing | Logo stays at **32 px** on the 1366 px desktop check. Final observed positions: diagram **51 px**, form heading **860 px** from the left. The last adjustment moves form right/diagram left 24 px from the preceding layout. Light/dark and 390 px mobile checks passed without horizontal overflow. Transparent form and Jack animation retained. |

Only the intended synthetic collection, Doc/Sheet, no-guest event and Saved runs remain for demos. Disposable retest chats, browser-test account and its settings were removed. Encrypted pre-replacement backups live outside Git. Opening a recording repeats no actions. Approvals remain required for new writes.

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

Temporary local conversion packages remain outside the repository in `%LOCALAPPDATA%/PersonalPilot/resume-conversion-tools`: automatic approval review rejected their deletion with “blocked by policy.” They are not deployed or required by the application. The comparison files stay private outside Git.
