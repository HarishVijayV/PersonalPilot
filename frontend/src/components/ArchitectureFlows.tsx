"use client";
import { useState } from "react";

const flows = [
  {
    title: "Website, backend and database", label: "Hosting", 
    steps: [
      ["Browser", "Next.js pages and React controls"],
      ["Website · Vercel", "Same-origin /api proxy"],
      ["FastAPI · Vercel", "JWT check → router → Python service"],
      ["Supabase", "Owned PostgreSQL records through SQLAlchemy"],
    ],
    notes: ["FastAPI also calls the reasoning provider, masker and connected services. Database credentials stay in the backend. Dashboard reads discard a broken connection and retry once.", "One modular backend, not a separate service per route. GitHub stores source; it does not route app traffic. Current deployments use the Vercel CLI; automatic Git deployment still needs linking."],
    code: "page.tsx → lib/api.ts → app/api/[...path]/route.ts → app/main.py → routers/ → services/ → db.py",
  },
  {
    title: "Google and GitHub authorization", label: "Accounts",
    steps: [
      ["Owner sets up app", "Register OAuth and enable required APIs"],
      ["User clicks Connect", "Authorize their own Google or GitHub account"],
      ["Provider callback", "Check state, code and granted permissions"],
      ["Encrypted SQL tokens", "Account-scoped access and refresh credentials"],
      ["Permitted tools", "Python checks grants and selected files/repos"],
    ],
    notes: ["Google sign-in proves identity. Gmail grants inbox, sending and contacts together. Drive, Docs & Sheets share one card and file grant; Calendar stays separate. Google APIs must be enabled in the registered project as well as authorized by the user.", "Our direct REST adapters use the official service hosts, including docs.googleapis.com, sheets.googleapis.com and people.googleapis.com. GitHub uses its hosted MCP plus selected REST operations. An external write still needs exact proposal approval."],
    code: "routers/google_login.py · routers/connectors.py · routers/drive.py → services/connectors.py / connector_tools.py",
  },
  {
    title: "Single planner or coordinator and specialists", label: "Agent execution",
    steps: [
      ["Choose in Technology Map", "Single flow or Agentic flow, saved per account"],
      ["Assistant / Privacy Lab", "Same runtime; Lab adds reviewed masking"],
      ["Coordinator", "Internal tools or a focused service handoff"],
      ["Service specialist", "GitHub / Google files / Gmail / Calendar"],
      ["Checked Python tool", "Current grants, scope and approval proposals"],
      ["Report → coordinator", "Evidence comes back before the final reply"],
    ],
    notes: ["Single flow skips specialist handoffs and lets one planner call the permitted tools. Agentic flow uses the same selected model in separate scoped role calls, with no recursive delegation. Specialists only exist when needed and connected; personal collection search stays a direct coordinator tool.", "The choice applies to the next message, not work already running. Shared agentic limits: 8 model turns, 12 total tool/delegation calls and 3 handoffs; each specialist has at most 3 turns. Single/Resume use at most 5 model turns. Additional calls can increase tokens and latency. Both paths preserve Privacy Lab masking and write approval. Actual handoffs are saved under each answer and in new Lab replays."],
    code: "AgentFlowControl → GET/PUT /api/agents/flow → AppSetting · routers/assistant.py → services/agent_runtime.py → scoped tools → coordinator",
  },
  {
    title: "Privacy Lab and model fallback", label: "Protected flow",
    steps: [
      ["Original input", "Sent to the trusted masking service"],
      ["Fine-tuned Qwen", "Modal or paired Local · RTX 3060"],
      ["Review + private map", "Encrypted in SQL before reasoning"],
      ["Selected agent flow", "Every reasoning role sees aliases only"],
      ["Python restores", "Validate and remap approved values"],
      ["Reply or action", "External writes need your approval"],
    ],
    notes: ["Single and Agentic flow preserve the same masking boundary. Neither the coordinator nor specialists receive the private map. Tool results stay masked before further reasoning; fresh external reads remain withheld. Detection needs coverage review; encryption does not make detection perfect.", "start-masker.bat starts the local GPU model and configured fixed ngrok tunnel; Cloudflare is the no-account fallback. Signed registration and authenticated health connect the hosted app without editing Vercel variables. stop-masker.bat stops this project's model and tunnel. Your laptop must stay awake. Live execution lasts 20 minutes; optional encrypted replay lasts 30 days and cannot execute old actions."],
    code: "MaskerSourceControl → routers/lab.py → services/masking.py → services/privacy.py → routers/assistant.py → ActionReview",
  },
  {
    title: "Documents, OCR and cited retrieval", label: "RAG",
    steps: [
      ["Collection upload", "PDF, DOCX, text or supported images"],
      ["Parse / RapidOCR", "3.10.1 · PP-OCRv4 English; review text"],
      ["Chunk + embed", "900 chars / 140 overlap; BGE 384-D"],
      ["Automatic scoped search", "Attached collection → Python retrieval before reasoning"],
      ["Cited answer", "Standard originals or Lab-reviewed excerpts"],
    ],
    notes: ["OCR and BGE ONNX inference run inside FastAPI. User text is not sent to Hugging Face inference; public model artifacts are packaged with the backend.", "Selecting /collection automatically retrieves its evidence before the first model call in both Single and Agentic flow. Lab still requires reviewed, masked excerpts; empty results do not widen the scope. Our own chats call Python search directly. External MCP clients can call our two read-only tools at /api/mcp/ with a revocable personal key. Large-corpus vector indexing is outside this bounded personal deployment."],
    code: "routers/documents.py → core/resume_parser.py / services/ocr.py → services/rag.py → services/tools.py",
  },
  {
    title: "Resume editing and version history", label: "Resume",
    steps: [
      ["Upload", "PDF for viewing; Word (.docx) for editing"],
      ["Focused assistant", "Selected editor version; up to 6,000 output tokens"],
      ["Inactive AI draft", "Review Word changes before activating"],
      ["Active version", "Earlier versions remain available"],
      ["Preview / download", "Original PDF; formatted Word pages and .docx download"],
    ],
    notes: ["The assistant reads the version open in the editor; get_resume falls back to active only when no version is selected. Small Word corrections save a separate inactive draft and preserve existing formatting where possible. Manual saves create an active version; AI drafts need explicit activation. Resume has five tools and a 6,000-token output ceiling; ordinary chat uses 1,800.", "PDF uploads remain view-only, with their original bytes. Upload Word to edit manually or with AI, then download .docx. docx-preview renders Word formatting in a script-free, sandboxed browser iframe, with zoom and an expanded two-page view. Saved/manual page breaks are respected; fonts and pagination can differ from Word. No extra SQL copy or model call is needed. Python retains styles, tables and hyperlinks for small edits; larger rewrites can change layout. Keep up to 30 versions. No local renderer, Docker or masker BAT is required for Resume."],
    code: "app/resume/page.tsx → routers/resume.py / assistant.py → services/resume_word.py / resume_editor.py → ResumeVersion + UserProfile",
  },
  {
    title: "Inbox updates and notifications", label: "Activity",
    steps: [
      ["Sync inbox", "Explicit user action; Gmail read consent"],
      ["Classify candidates", "Rules inspect recent subject/snippet text"],
      ["User reviews", "Confirm application and interview stage"],
      ["SQL tracker", "Application history and app notifications"],
    ],
    notes: ["Calendar reads also create app reminder notifications. The visible website checks the bell about every 60 seconds and on focus/open. Google Calendar can deliver its own configured reminders when the app is closed.", "No always-on scheduler, Kafka, Airflow or durable queue worker runs in this deployment. Job-feed refresh is on demand with an hourly SQL cache. These diagrams and their controls make no model calls."],
    code: "routers/inbox.py → Application / InboxCandidate / Notification · routers/connectors.py · NotificationBell.tsx",
  },
  {
    title: "Save chats without an expiry date", label: "Saved chats",
    steps: [
      ["Completed chat", "Assistant, Privacy Lab or Resume"],
      ["Keep selected run", "Copy tools, sources and action receipts"],
      ["Encrypt snapshot", "Lab includes original values and private map"],
      ["KeptDemo · SQL", "No expiry; delete explicitly"],
      ["Normal chat + composer", "Open without calls; send a follow-up to continue"],
    ],
    notes: ["Saved opens as a continuable chat in its original workspace. Opening or playing recorded flows makes no model/tool calls. A new reply uses the last 6 question–answer pairs plus the new message and automatically updates the same bookmark; the latest 12 pairs are retained. Source cleanup does not remove this context. No Saved chat is exposed through MCP or added to unrelated chats.", "Up to 30 Saved chats per account, each at most 512 KB JSON before Fernet encryption, with no time deadline. Lab follow-ups require fresh masking/review; current grants and write approvals still apply. Old receipts never repeat actions. Approval/dismissal refreshes captured receipts. Recents sits above Saved, both scroll independently, and Saved entries stay out of Recents. Long-term access requires the database and encryption key."],
    code: "ChatHistory.tsx → normal Assistant/Resume composer → /api/demos + /api/agents/ask (saved_chat_id) → demo_library.py → encrypted KeptDemo",
  },
  {
    title: "Browser caching and manual refresh", label: "Responsiveness",
    steps: [
      ["Open Models / Tools / Collections", "Account-scoped metadata, not document contents"],
      ["Scope the cache", "Account + provider / chat workspace"],
      ["Check freshness", "Reuse for 60 seconds; fetch on miss"],
      ["Show the list", "Refresh button forces a new fetch"],
      ["Execute a tool", "Backend checks current permissions again"],
    ],
    notes: ["Model names, tool availability and collection metadata reuse a 60-second browser-memory cache with at most 32 entries. Refresh forces a fetch; mutation, logout, account and connection changes invalidate it. Late results from an old account cannot replace the current list.", "No Redis or new paid service. Private document contents, API tokens and tool results are excluded from this metadata cache. Separately, contacts use a 120-second encrypted SQL cache bound to the user and credential. Loading indicators cover imports, collections, integrations, model checks and approvals."],
    code: "ModelBrowser / AvailableTools → browserCatalogues.ts → catalogueCache.ts · AppShell.onNavigate → Settings.showOverview",
  },
];

export default function ArchitectureFlows() {
  const [expanded, setExpanded] = useState(false);
  return <section className="mt-8 min-w-0 rounded-2xl border border-[var(--border-subtle)] bg-[var(--surface-card)] p-4 sm:p-6" aria-labelledby="architecture-title">
    <div className="flex flex-wrap items-center justify-between gap-4">
      <div><h2 id="architecture-title" className="text-lg font-semibold">Follow the data</h2><p className="mt-2 text-sm text-[var(--text-secondary)]">From a button click to the service that does the work.</p></div>
      <button type="button" aria-expanded={expanded} aria-controls="architecture-flows" onClick={() => setExpanded(!expanded)} className="rounded-xl border border-[var(--border-strong)] px-4 py-2.5 text-sm font-medium hover:bg-[var(--surface-sunken)]">{expanded ? "Hide architecture ↑" : "Explore architecture ↓"}</button>
    </div>
    {expanded && <div id="architecture-flows" className="mt-5 space-y-3">{flows.map((flow, index) => <details key={flow.title} className="group rounded-xl border border-[var(--border-subtle)]" open={index === 0 ? true : undefined}>
      <summary className="cursor-pointer px-4 py-4 text-sm font-medium marker:text-[var(--accent)]"><span className="ml-1">{flow.title}</span><span className="ml-3 inline-block text-[10px] font-normal uppercase tracking-wider text-[var(--text-muted)]">{flow.label}</span></summary>
      <div className="border-t border-[var(--border-subtle)] p-4 sm:p-5">
        <ol aria-label={`${flow.label} flow`} className="flex flex-col gap-2 lg:flex-row lg:items-stretch">{flow.steps.map(([title, detail], step) => <li key={title} className="flex min-w-0 flex-1 flex-col items-center gap-2 lg:flex-row">
          <div className="h-full w-full min-w-0 rounded-xl border border-teal-500/25 bg-teal-500/5 p-3"><span className="text-[10px] font-semibold text-[var(--accent)]">{step + 1}</span><p className="mt-1 text-xs font-semibold">{title}</p><p className="mt-2 break-words text-[11px] leading-5 text-[var(--text-secondary)]">{detail}</p></div>
          {step < flow.steps.length - 1 && <span aria-hidden className="shrink-0 text-[var(--accent)]"><span className="lg:hidden">↓</span><span className="hidden lg:inline">→</span></span>}
        </li>)}</ol>
        <div className="mt-4 grid gap-3 sm:grid-cols-2">{flow.notes.map((note) => <p key={note} className="text-xs leading-6 text-[var(--text-secondary)]">{note}</p>)}</div>
        <p className="mt-4 break-words rounded-lg bg-[var(--surface-sunken)] px-3 py-2 font-mono text-[10px] leading-5 text-[var(--text-muted)] [overflow-wrap:anywhere]">{flow.code}</p>
      </div>
    </details>)}</div>}
  </section>;
}
