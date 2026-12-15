# PersonalPilot redesign plan

Updated 2026-12-15. This is the agreed scope behind the current implementation.
For actual test/deployment evidence and pending provider consent, read RELEASE_STATUS.md.

Active source: `3)PersonalPilot`, GitHub `HarishVijayV/PersonalPilot`.
Preserve the separate `electron-careerlens` folder and repository unchanged.

## Product and navigation

- One personal assistant, document collections, resume workspace, job search and
  application tracking. Connected services supply the tools each user authorizes.
- Integrations becomes a compact card grid. Each card shows the actual account,
  connection status and a Connect or Manage action. Avoid setup forms on first view.
- Cards: AI Models, Google Drive & Docs, Google Sheets, Gmail, Google Contacts,
  Google Calendar and GitHub. Contacts may be grouped into the Gmail card to keep
  the page small. Display Google identity above the service cards.
- Leave LinkedIn out: general profile/job-history editing and inbox access are
  unavailable through ordinary self-service access. No placeholder Connect card.
- Move the application's existing MCP-access configuration into Advanced settings.
- Email/password users can authorize Google services. Google identity sign-in
  and Drive, Gmail, Contacts and Calendar grants remain distinct.
- Show Connected only after a valid token and supported provider operation work.

## One account-level model choice

- AI Models card opens a focused panel: provider, refresh live models,
  choose, test and save. Available to every signed-in user.
- Persist the preferred tested configuration against the user in PostgreSQL.
  Apply it to Assistant, Resume, Privacy Lab and other LLM-backed operations.
- Remove model dropdowns from individual pages. A small model-name badge can
  link back to the one configuration panel.
- Keep provider credentials encrypted/server-side. Workspace key management and
  shared primary/backup defaults retain their appropriate owner permissions.
- A test is a real provider call, uses credits, and checks chat and tool calling.
  Model availability can change after a successful test.

## Collections and document experience

- Documents opens as a collection library: create/name collection, Upload or
  Import from Drive, then a compact file list inside the chosen collection.
- Use user-facing states: Processing, Review private details, Ready, Needs attention.
- Hide chunking parameters, scores and technical diagnostics inside optional details.
- Automatic titles come from filenames. Keep rename/paste-text as secondary actions.
- Assistant supports `/collection-name` autocomplete. Selecting a result stores a
  real collection ID and displays a removable collection chip beside the prompt.
- Show selected files and collections explicitly; removing a chat chip changes
  context selection and does not delete a document.
- Enforce collection/document ownership and selected retrieval scope in Python,
  including tools requested by the LLM. Citations open the actual source.
- Use short contextual hints instead of long instructions or extra chat forms.

## Standard and protected workflows

- General Assistant and Resume use Standard mode with original context, clearly
  labelled so the user understands what is sent to the selected reasoning provider.
- Privacy Lab reuses the same task/tool implementation with a protected context
  layer and visible trace. Do not duplicate a separate collection of fake tools.
- Protected flow: original input -> fine-tuned Qwen masking proposal -> source-span
  validation/review -> encrypted alias map -> masked reasoning context -> validated
  tool call -> resolve only required approved aliases -> execute -> mask tool output
  before another LLM turn -> restore permitted values in the user's final answer.
- Python constructs the alias map from the original and validated masked text,
  and encrypts/persists it in Supabase before the reasoning call. Bind it to the
  user and run; protected Lab runs expire after 20 minutes. Reject expired or
  unknown aliases. Maps are never sent to the reasoning model or put in browser storage.
- Embeddings and retrieval remain in the trusted backend. Preserve useful
  non-sensitive context and retrieved evidence rather than masking every fact.
- Reuse approved document mappings with a run-level registry to avoid alias
  collisions across multiple documents. Qwen suggestions still require validation;
  source alignment does not prove every private entity was detected.
- Lab shows actual intermediate masked text, masked tool arguments, execution and
  restored result. Feedback buttons save a rating/comment; they do not auto-train.
- Existing contact-validation demo remains accurately labelled until broader tools
  are wired. Successful execution must not be simulated by an animation.

## Google documents and spreadsheets

- Support reading and editing explicitly selected/created Google Docs and Sheets,
  using the user's grant and actual file permissions.
- Docs editing uses the Docs API; spreadsheet changes use the Sheets API.
  Both can accept `drive.file` access for files available to this application.
- Preview changes and affected file/range before an approved write. Use provider
  revision controls where available and report stale-source conflicts.
- Enable the corresponding APIs in the owner's Google Cloud project. Wider public
  distribution can require OAuth verification; Google sign-in alone grants no file access.

## Gmail, contact autocomplete and selected-recipient batches

- Preserve existing read-only application-update review. Add a separate optional
  `gmail.send` grant for sending; current read-only consent cannot send mail.
- `@name` searches the connected user's Google Contacts through the People API
  with `contacts.readonly`. Show actual matching names/emails as selectable chips.
  Do not invent an address or promise a global company/internet directory search.
- Support composing/drafting one email and selecting several known recipients.
  Default a personalized batch to separate messages so recipients are not exposed
  to one another. User-selected To/Cc/Bcc remains explicit.
- Before sending, show the account, exact recipients/count, subject and body and
  require approval of that particular payload. A later content/recipient change
  requires a new approval.
- Keep batches small and within Gmail account limits, API quotas, app budgets and
  the serverless request duration. Record per-recipient results and distinguish a
  confirmed send, failure and uncertain delivery; avoid automatic duplicate retries.
- Do not claim unrestricted high-volume campaign delivery on the free deployment.

## Calendar and notifications

- Read authorized calendars and create/update approved events with reminders.
  Start with a dedicated PersonalPilot calendar; request broader reading only when needed.
- Add a Notifications page, reachable from the bell, for event confirmations,
  upcoming/due reminders, inbox-review updates and action results.
- Refresh in-app reminders while the app is active and on return/focus. Use
  Google Calendar's own configured popup/email reminders when PersonalPilot is closed.
- Calendar webhooks describe calendar changes, not scheduled reminder firing.
  Free Vercel Hobby cron is once daily and has imprecise timing; do not promise
  reliable minute-level background alerts from this host.
- Invitations/attendee notifications are explicit write/send actions reviewed by the user.

## GitHub through MCP and controlled writes

- Each user connects their GitHub account and chooses permitted repositories.
  This app connection is separate from Vercel's access to the PersonalPilot source repository.
- Add an outbound MCP client in FastAPI for GitHub's hosted MCP service. Discover
  and expose only the authorized, enabled tools to the planner.
- Support repository/file/issue reading, README drafts, approved file updates,
  branch commits and pull requests. Repository rename can use a validated GitHub
  API adapter if the chosen MCP toolset lacks that operation.
- Code changes such as dashboard colours require source context, a proposed diff,
  an approved branch commit and real build/check results. Do not run arbitrary
  generated programs inside the production FastAPI service.
- Open deployed/preview URLs with results. Embed only when the destination permits
  framing; otherwise open the link normally. Git-triggered previews require the
  user's deployment integration and successful builds.
- Protected Lab passes through the same tool permission, alias and approval checks.

## Dashboard, analytics and small UI changes

- Put analytics below Dashboard behind More insights and remove the separate
  Analytics navigation item. Fetch heavier analytics only when expanded.
- Improve useful views: application funnel/outcomes, response trends, skill demand,
  location/remote distribution and data-quality coverage, with filters and CSV export.
- Role selection uses a dropdown with canonical names and aliases. Normalize
  casing, whitespace and camelCase; handle common role variants without requiring
  exact user typing or mixing unrelated roles indiscriminately.
- Preserve honest empty states, sample counts and actual data. No fabricated metrics.
- Resume upload becomes a file icon + Choose file + selected filename.
- Keep the shared light/dark theme, compact labels and clear action/result feedback.

## Delivery order and verification

1. Shared model preference, card-based Integrations, collections and slash selection,
   clear attachments, simplified Resume, expanded Dashboard and role normalization.
2. Shared Standard/Protected task runner and real Lab trace; Google Docs/Sheets
   editing, Contacts, Gmail sending and Calendar/Notifications with separate grants.
3. GitHub OAuth/MCP read tools, then reviewed writes, code changes and previews.

Verify account isolation, selected collection scope, global model choice, protected
LLM payloads, mapping expiry, exact write approvals, provider failure handling and
real external operations after the user completes provider consent. Free hosting,
provider quotas and the near-limit Python bundle remain constraints; prefer the
existing HTTP/MCP dependencies over heavy new services.

## Repository presentation and source cleanup

- Remove tracked development-agent instructions such as `frontend/AGENTS.md` from
  PersonalPilot's published source. Keep an ignored local copy when development
  tools require it so automatic regeneration does not reintroduce it into Git.
- Disable Vercel's automatic pull-request comments when its Git integration is
  authorized. Keep useful build/test status checks.
- Review unwanted bot/authorship boilerplate before removing actual comments.
  Read-only inspection found zero issue/PR-conversation comments, inline PR comments
  and commit comments in PersonalPilot at this review; this does not describe all
  repositories on the user's account.
- The screenshot displays GitHub achievement badges. These are separate from
  repository comments and agent instruction files; profile visibility is a separate choice.
- Preserve existing commit history and the old Electron project during this cleanup.

## Repository questions and image input

- GitHub questions use repository listing/tree inspection, code search and selected
  file/line retrieval. Large repositories are explored in bounded steps instead of
  sending the entire repository in a single prompt. Answers should cite files and lines.
- Edits require source inspection, a concrete diff, an approved branch commit and
  provider build/preview verification. A large coding request may need several steps.
- The live Fireworks catalogue checked on 2026-12-15 advertises image input for,
  among others, Inkling 2 Mini, DeepSeek V4.1 Flash and Kimi K3. This metadata is not
  an end-to-end vision test or a free-use guarantee. Our current chat API is text-only.
- Add image capability metadata and explicit vision testing to model configuration.
  Standard chat can then use direct image input when the selected model supports it.
- Protected Lab uses OCR text followed by reviewed Qwen masking. Do not send the
  original image to the reasoning provider while claiming its private content is masked.
- Existing image RAG: `POST /api/documents/upload` runs
  `backend/app/services/ocr.py:extract_image_text` in the backend thread pool.
  RapidOCR 3.10.1 with PP-OCRv4 English produces reviewable text, which is chunked,
  embedded with local BGE and retrieved with citations. Raw image pixels are not
  sent to the reasoning provider by this pipeline. Scanned PDF page OCR is separate
  future work; normal PDF text extraction currently uses pypdf.

## Official capability references

- Docs edits: https://developers.google.com/workspace/docs/api/reference/rest/v1/documents/batchUpdate
- Sheets edits: https://developers.google.com/workspace/sheets/api/reference/rest/v4/spreadsheets.values/update
- Gmail send: https://developers.google.com/workspace/gmail/api/reference/rest/v1/users.messages/send
- Contacts lookup: https://developers.google.com/people/api/rest/v1/people/searchContacts
- Calendar reminders: https://developers.google.com/workspace/calendar/api/concepts/reminders
- GitHub hosted MCP: https://github.com/github/github-mcp-server
- LinkedIn access: https://learn.microsoft.com/en-us/linkedin/shared/authentication/getting-access
- Free cron limits: https://vercel.com/docs/cron-jobs/usage-and-pricing


## Final scope and verification

- Keep only the active application, current docs, tests, model runtime/local fallback and new PersonalPilot desktop shell. The old Electron/data-engineering app remains unchanged in its separate folder/repository; obsolete history guides and unused starter assets were removed here.
- Account menu/Profile opens Technology Map with logos and host/code explanations. No heavy 3D dependency.
- Assistant and Lab have distinct collapsible histories. Account-scoped in-memory state preserves pending masking during route changes, not a full reload; logout/account changes clear it.
- Masking proposals show real request time and source-alignment wording. A narrow missed-introduction guard supplements, and never replaces, human coverage review.
- Windows preview uses the same backend and a proof-bound browser login. Build/protocol tests passed; native launch was policy-blocked. No automatic native updater, general vision chat, arbitrary coding sandbox or blanket Google authorization is promised.
