# 🧪 PersonalPilot — demo cases and tool test report

[Guide](BUILD_AND_INTERVIEW_GUIDE.md) · [Interview questions](INTERVIEW_50.md)

> [!TIP]
> Use **Single flow** and a currently tool-tested model for the simplest live demo. DeepSeek V4.1 Flash has passed bounded tool cases; provider availability/credit can change. Prompts below use names, not copied IDs. An ambiguous name should trigger one clarification.

| 🟦 Present | 🟪 Explore | 🟩 Check the evidence |
|---|---|---|
| [Six-step demo](#1-a-short-interview-demo-in-order) · [Saved chats](#2-saved-evidence) | [All 24 tools](#3-one-case-for-each-tool) · [Screen checks](#4-other-screens-and-permissions) | [Permissions / limits](#5-permission-and-limit-checks) · [Actual results](#6-what-actually-passed) |

---

## 1. A short interview demo, in order

🟦 **LIVE WALKTHROUGH** · Follow these six steps; inspect the actual result at each stop.

| Step | Screen / action | What to show |
|---|---|---|
| **1** | Profile: upload PDF/Word, or select an existing file → **Make Current** | Up to 3 files; exactly one Current; reviewed profile suggestions |
| **2** | Assistant: attach the Cedarpoint demo collection. “What is the retention period and policy contact?” | Retrieval, **63 days**, citation and source filename |
| **3** | Assistant: “What skills does my Current resume show, and which analyst requirements should I compare?” | Owned Current-resume lookup; no edits |
| **4** | Assistant: read the named demo Doc/Sheet, then propose a harmless change | Human-readable preview; Approve or Reject; actual provider receipt |
| **5** | Privacy Lab: use the protected email case below | Reviewed masking, alias-only reasoning/call, Python restoration and approval |
| **6** | Technology: show Single / Agentic and expand architecture | Same model; coordinator/specialist roles and bounded handoffs |

> [!NOTE]
> **Privacy email prompt:** “My name is Maya Patel. Check the email format for juliprema00@gmail.com. Prepare an email to it, subject PersonalPilot privacy demo, body Hi, this is Maya Patel. This is a harmless demonstration. Keep my name and address private from reasoning and wait for approval.”

Mask → inspect/correct aliases → Review → send the reviewed request. Approve only an intended harmless message. Syntax validation does **not** prove mailbox existence; repeated approval/replay must not resend an old action.

---

## 2. Saved evidence

🟪 **REPLAY LIBRARY** · Open a retained chat before repeating a live test.

Open the corresponding chat sidebar: **Recents above Saved**, with independent scrolling. Saved opens as a normal continuable chat. Viewing makes no tool/model call. New Lab messages require fresh masking/review.

| Assistant Saved title | Evidence |
|---|---|
| **01 · Collection evidence** | Scoped RAG, retention/contact and citations |
| **02 · Cached job** | Search plus exact job details |
| **03 · Preferences and funnel** | Saved notes and application summary |
| **04 · GitHub repository** | Agentic repository/file/code/build reads |
| **05 · Google files** | Named Doc/Sheet reads, tabs and cells |
| **06 · Doc and Sheet edits** | Approved synthetic edits with readback |
| **07 · Contacts and Calendar** | Actual contact lookup and guest-free event creation |
| **08 · GitHub draft PR** | Reviewed branch/PR operation; test PR subsequently closed |
| **09 · Rename proposal** | Proposal rejected; repository not renamed |

> [!IMPORTANT]
> **Privacy Saved 01–05:** email masking/send receipt; protected collection RAG; jobs/funnel; protected Doc/Sheet edits; Agentic Calendar update. The library contains **9 Assistant + 5 Lab** recordings. Their masking examples need coverage review; a retained success is not a guarantee for every prompt/model.

---

## 3. One case for each tool

🟪 **TOOL CHECKLIST** · Natural prompts beside the tool and the result to inspect.

**A = Assistant, P = Privacy Lab.** Use exact visible fixture names or your own uniquely named accessible files. External writes create proposals; only approving executes them. P requires reviewed aliases and does not expose fresh service reads. Tests below are optional live checks; skip repeats if Saved evidence is sufficient.

### 🟩 Internal evidence and validation

| Tool | Page | Natural prompt / action | Check |
|---|---|---|---|
| `search_documents` | A, P | Attach Cedarpoint collection. “What is this policy's retention period?” | 63 days and a numbered source |
| `search_jobs` | A, P | “Find cached analyst jobs.” | Real cache results; no invented postings |
| `get_job` | A, P | “Read the first analyst result and give two requirements.” | Exact result/source after search |
| `application_summary` | A, P | “How are my applications progressing?” | Owned funnel; honest zero counts |
| `read_memory` | A | “What preferences have I saved?” | Actual notes, or no saved notes |
| `get_resume` | A | “What skills are in my Current resume?” | File marked Current in Profile |
| `validate_contact` | A, P | “Check the email syntax of jack@example.com.” | Syntax only, not mailbox verification |

### 🟦 Google reads

| Tool | Page | Natural prompt / action | Check |
|---|---|---|---|
| `drive_files` | A | “List the Drive files this app can access.” | Selected/app-created files only |
| `google_read_document` | A | “Read my PersonalPilot interview demo policy Doc.” | Actual named document text |
| `google_sheet_info` | A | “Show the tabs in my interview demo tracker.” | Real spreadsheet tab titles |
| `google_read_sheet` | A | “Read the first two rows of my demo tracker.” | Actual cells; clarify if needed |
| `contacts_search` | A | “Find saved Google contacts matching Juliprema.” | Actual contacts; zero matches is valid |
| `calendar_events` | A | “Show my upcoming PersonalPilot calendar events.” | App-calendar events |

### 🟧 Google write proposals

| Tool | Page | Natural prompt / action | Check |
|---|---|---|---|
| `propose_gmail_send` | A, P | “Prepare a harmless demo email to juliprema00@gmail.com; wait for approval.” | Recipient/subject/body card; no premature send |
| `propose_docs_edit` | A, P | “Append Demo reviewed. to my interview demo policy Doc. Wait for approval.” | Exact text/target; P uses reviewed targets |
| `propose_sheets_edit` | A, P | “In my demo tracker, set A1 to Reviewed. Wait for approval.” | Cell grid and target |
| `propose_calendar_create` | A, P | “Prepare a guest-free Demo review tomorrow, 11–11:10 am IST. No reminder. Wait for approval.” | Resolved dates/timezone and event card |
| `propose_calendar_update` | A, P | “Move Demo review to Friday, 11–11:10 am IST. Keep its title. Wait for approval.” | Correct event; clarify ambiguous names/dates |

### 🟪 GitHub reads and proposals

| Tool | Page | Natural prompt / action | Check |
|---|---|---|---|
| `github_repositories` | A | “Which repositories have I enabled?” | Repository allowlist |
| `github_read_file` | A | “Read the README in my enabled portfolio project.” | Actual file, bounded excerpt |
| `github_search_code` | A | “Where is React used in my portfolio repository?” | Scoped code search |
| `github_build_status` | A | “Show the latest build result for my portfolio.” | Verified status/links, or no build found |
| `propose_github_edit` | A, P | “Propose appending a demo-only HTML comment to my portfolio README. Wait for approval.” | Reviewed content; separate branch/draft PR |
| `propose_github_rename` | A, P | “Prepare a proposal to rename my portfolio to personalpilot-demo-example. Do not execute it.” | **Reject** on a real project; proposal only |

---

## 4. Other screens and permissions

🟦 **UI CHECKLIST** · Routes, loading states, ownership and normal user actions.

| Screen | Check |
|---|---|
| **Welcome** | Open `/`; try Sign in / Create account, Back, dark/light and narrow screen. The diagram stays interactive while the form opens. No model usage. |
| **Login / Integrations** | Identity login is separate from service consent. Connect each required card; Google APIs must be enabled by the owner. |
| **Drive chooser** | Ctrl-select multiple files; import, review and index. Selection grants file access, not the entire Drive. |
| **Documents** | Upload printed-English image → inspect/correct OCR → approve → index → attach collection. Empty scope must not broaden. |
| **Profile** | Upload 3 files; fourth rejected. Make another Current; verify lookup. Current deletion protected; delete inactive file and replace it. |
| **Job search** | Refresh public cache; open source. Track a posting twice/from two tabs → one application, existing stage preserved. Profile preferences are not automatic filters. |
| **Applications** | Add/track → update stage → Open job in a new tab. Try Delete → Cancel, then confirm on a disposable entry; its history/drafts disappear and counts refresh. |
| **Chat controls** | Navigate while thinking, Stop, hover Copy/Edit, save/continue, Unsave and clear rejection/approval status. |
| **Technology / cache** | Switch next-request flow; expand diagrams; Refresh model/tool/collection metadata. No inference just to open a diagram. |

---

## 5. Permission and limit checks

🟧 **ACCESS & BUDGETS** · Consent, resource selection and quotas are separate checks.

Drive tools cover selected/app-created files. GitHub covers selected repositories, including readable files inside them. These are different allowlists. Disconnected tools can be visible in the menu but are not executable. New writes always need approval. Lab hides fresh external reads, saved notes and raw Current resumes.

App asks are 50/day, shared across chats/models; cloud/local masks and approved actions have separate buckets. Six previous Q&A pairs are sent, twelve retained. Ordinary history lasts 30 days; Saved has no timed expiry but has size/count limits. A tool-budget error is different from a daily quota, provider credit or disabled API.

---

## 6. What actually passed

🟩 **TEST EVIDENCE** · Read each result together with its practical limit.

| Area | Evidence / practical limit |
|---|---|
| **RAG** | Normal and reviewed Lab collection cases returned 63 days and sources; both agent modes exercised. No general accuracy percentage. |
| **Google** | Real Drive list/upload/import, Doc/Sheet read/edit/readback, Contacts lookup and Calendar create/update/readback passed. Picker multi-selection was user-verified. |
| **Gmail** | One retained harmless send to juliprema00@gmail.com; Gmail acceptance and sender Sent verified. Recipient Inbox not accessed. |
| **GitHub** | Real reads and reviewed branch/draft PR passed. Rename execution was not tested; its proposal was rejected. |
| **Masking** | GPU samples around 11 seconds for small examples. Some names required review corrections; not a general detection benchmark. |
| **Profile** | Production: 3 uploads, fourth rejected; Current switch, extraction, original download and inactive delete/replacement passed. A natural DeepSeek V4.1 Flash prompt read Current via `get_resume` in 12.7 seconds. Suggestions remain reviewable. |
| **Current connections** | Eight bounded read checks passed: Drive list, Doc read, Sheet tabs/cells, Contacts, Calendar, GitHub README and Gmail account access. No extra mail sent. |
| **Applications / Gmail consent** | Live manual add, stage update and funnel passed. Inbox sync/review endpoints are blocked; Applications has no sync controls. New Gmail consent requests sending and contacts only; existing connections are preserved. |
| **Job tracking** | Five simultaneous requests produced one owned application; repeat tracking preserved Assessment. Tracked stayed disabled after reload. Applications returned the original HTTPS source and Open job used a new tab. Existing duplicate records were not deleted. |
| **Application deletion** | Cancel kept the test entry; Confirm deleted only that entry and refreshed the count. Live API checks removed related events/drafts; tests rejected unauthenticated/other-account deletes and allowed tracking the job again. |
| **Chat saving** | Encrypted six-turn synthetic flow retained its mapping; saving/viewing made no model calls. UI confirmed Saving → Saved. Live samples were approximately 2–3 seconds with network variation; fewer SQL reads do not guarantee an instant save. |
| **Interface** | Welcome → Sign in/Create account, persistent illustration, light/dark, desktop/mobile, login, Profile controls, delete-dialog Cancel, tool menus and Technology architecture verified. |
| **Existing safety** | Backend and frontend regression checks passed, plus lint, typecheck and production build. Coverage includes sessions, ownership, scopes, RAG, privacy, approvals, duplicate writes and agent budgets. |
| **Limits** | Live free providers can throttle/fail or remove models. Scanned-PDF OCR, automatic inbox scheduling and general image understanding are not included. |

> [!WARNING]
> Use the actual tool details and provider receipts as evidence. Do not claim every combination, model or future free-tier state is guaranteed.
