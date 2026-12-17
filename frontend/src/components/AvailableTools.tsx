"use client";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import Link from "next/link";
import ServiceLogo from "./ServiceLogo";
import Icon from "./Icon";
import { request } from "@/lib/api";
import { loadCatalogue } from "@/lib/browserCatalogues";
import { getSessionSnapshot, getServerSessionSnapshot, subscribeSession } from "@/lib/session";

type Workspace = "assistant" | "resume" | "privacy";
interface Tool { name: string; description: string; service: string; requires_approval: boolean; available?: boolean; connect_url?: string | null }
interface Catalogue { workspace: Workspace; tools: Tool[] }
interface Hint { title: string; detail: string; example: string; privateExample?: string }
interface Props { workspace: Workspace; onUseExample: (text: string) => void; disabled?: boolean }

const hints: Record<string, Hint> = {
  validate_contact: { title: "Check email format", detail: "Check syntax; this does not verify a mailbox exists.", example: "Check the email format of alex@example.com." },
  search_jobs: { title: "Find jobs", detail: "Search the app’s cached job feed.", example: "Find remote Python jobs and compare the requirements." },
  get_job: { title: "Read job details", detail: "Inspect a job returned by search.", example: "Find Python roles, then read the details of the first result." },
  search_documents: { title: "Ask your documents", detail: "Find relevant passages and cite their sources.", example: "Summarize my document collection and cite the supporting passages." },
  get_resume: { title: "Read your Current resume", detail: "Use the resume marked Current in Profile for factual job-fit advice.", example: "Compare my Current resume with an analyst role. Give a short, factual fit assessment without editing it." },
  application_summary: { title: "Application progress", detail: "Summarize your tracked application funnel.", example: "Summarize my application funnel and suggest a next step." },
  read_memory: { title: "Saved preferences", detail: "Read notes and preferences you explicitly saved.", example: "What preferences have I saved in my workspace?" },
  drive_files: { title: "Find Drive files", detail: "List files shared with this application.", example: "List the Google Drive files available to this app." },
  google_read_document: { title: "Read a Google Doc", detail: "Use a readable file name; no copied ID needed.", example: "Read my Google Doc named Demo policy and summarize it." },
  google_sheet_info: { title: "Spreadsheet structure", detail: "Find a spreadsheet by name and inspect its tabs.", example: "Show the tabs in my Demo tracker spreadsheet." },
  google_read_sheet: { title: "Read Sheet data", detail: "Read rows from a spreadsheet you name.", example: "Read the first two rows of my Demo tracker spreadsheet and explain them." },
  contacts_search: { title: "Find a contact", detail: "Look up actual connected Google Contacts.", example: "Find my Google contact named Alex." },
  calendar_events: { title: "Upcoming events", detail: "Read events in your PersonalPilot calendar.", example: "Show upcoming events in my PersonalPilot calendar." },
  github_repositories: { title: "List repositories", detail: "See the repositories you enabled for the assistant.", example: "List the GitHub repositories I enabled." },
  github_read_file: { title: "Explain project code", detail: "Read files and folders in an enabled repository.", example: "List my enabled repositories and explain the structure of one." },
  github_search_code: { title: "Search repository code", detail: "Find relevant code in an enabled repository.", example: "Find where login is handled in one of my enabled repositories." },
  github_build_status: { title: "Build status and previews", detail: "Check builds and available deployment links.", example: "Show the latest build status and verified deployment links for my enabled repositories." },
  propose_gmail_send: { title: "Draft an email", detail: "Prepare emails for chosen recipients; sending needs approval.", example: "Draft an introduction email to alex@example.com. Show a proposal for approval before sending." },
  propose_docs_edit: { title: "Edit a Google Doc", detail: "Name the Doc; review the change before applying it.", example: "Append Demo reviewed. to my Demo policy Google Doc. Show the proposal before editing.", privateExample: "Append Reviewed by Maya Patel. to my Demo policy Google Doc. Keep my name as an alias and wait for approval." },
  propose_sheets_edit: { title: "Update Sheet values", detail: "Name the Sheet and describe the cells in ordinary words.", example: "In my Demo tracker spreadsheet, set the first row to Policy and Days. Show the proposal for approval." },
  propose_calendar_create: { title: "Create an event", detail: "Propose a PersonalPilot calendar event without invitations.", example: "Help me prepare a PersonalPilot calendar event. Ask for the date and time, then show it for approval." },
  propose_calendar_update: { title: "Update an event", detail: "Name an upcoming PersonalPilot event; no event code needed.", example: "Move my Demo Review event to tomorrow, 11 to 11:15 am IST. Show it for approval." },
  propose_github_edit: { title: "Propose a code edit", detail: "Review a diff before creating a branch and draft pull request.", example: "Read a README in an enabled repository and propose a clearer introduction as a draft pull request.", privateExample: "Using reviewed repository content I provide, propose a README edit for approval as a draft pull request." },
  propose_github_rename: { title: "Rename a repository", detail: "Requires repository admin rights and your approval.", example: "Prepare a repository rename after I supply its current and new name. Show it for approval." },
};
const services: Record<string, string> = { workspace: "PersonalPilot", drive: "Google Drive", docs: "Google Docs", sheets: "Google Sheets", contacts: "Google Contacts", calendar: "Google Calendar", gmail: "Gmail", github: "GitHub" };
const actions: Record<string, string> = {
  validate_contact: "Check",
  search_jobs: "Search",
  get_job: "Read",
  search_documents: "Search",
  get_resume: "Read",
  application_summary: "Summarize",
  read_memory: "Read",
  drive_files: "List",
  google_read_document: "Read",
  google_sheet_info: "Read",
  google_read_sheet: "Read",
  contacts_search: "Search",
  calendar_events: "Read",
  github_repositories: "List",
  github_read_file: "Read",
  github_search_code: "Search",
  github_build_status: "Read",
  propose_gmail_send: "Send",
  propose_docs_edit: "Edit",
  propose_sheets_edit: "Update",
  propose_calendar_create: "Create",
  propose_calendar_update: "Update",
  propose_github_edit: "Edit",
  propose_github_rename: "Rename",
};
function displayService(tool: Tool) {
  if (["google_read_document", "propose_docs_edit"].includes(tool.name)) return "docs";
  if (["google_sheet_info", "google_read_sheet", "propose_sheets_edit"].includes(tool.name)) return "sheets";
  return tool.service === "gmail_send" ? "gmail" : tool.service;
}
function connectionUrl(tool: Tool) {
  const service = displayService(tool);
  return ["docs", "sheets"].includes(service) ? `/settings#google-${service}` : tool.connect_url || "/settings";
}

function ToolMenu({ workspace, onUseExample, disabled }: Props) {
  const [data, setData] = useState<Catalogue | null>(null), [loading, setLoading] = useState(false), [error, setError] = useState("");
  const menu = useRef<HTMLDetailsElement>(null), pending = useRef<AbortController | null>(null);
  useEffect(() => {
    const outside = (event: PointerEvent) => { if (menu.current && !menu.current.contains(event.target as Node)) menu.current.open = false; };
    const escape = (event: KeyboardEvent) => {
      if (event.key === "Escape" && menu.current?.open) { menu.current.open = false; menu.current.querySelector("summary")?.focus(); }
    };
    document.addEventListener("pointerdown", outside);
    document.addEventListener("keydown", escape);
    return () => { pending.current?.abort(); document.removeEventListener("pointerdown", outside); document.removeEventListener("keydown", escape); };
  }, []);
  async function load(force = false) {
    pending.current?.abort();
    const controller = new AbortController();
    pending.current = controller;
    setLoading(true); setError("");
    try {
      const result = await loadCatalogue<Catalogue>(`tools:${workspace}`, () => request<Catalogue>(`/agents/tools?workspace=${workspace}`), force);
      if (!controller.signal.aborted) setData(result.value);
    } catch (err) {
      if (!controller.signal.aborted) setError((err as Error).message);
    } finally { if (!controller.signal.aborted) setLoading(false); }
  }
  const groups = new Map<string, Tool[]>();
  for (const tool of data?.tools || []) {
    const service = displayService(tool);
    groups.set(service, [...(groups.get(service) || []), tool]);
  }
  const availableCount = data?.tools.filter((tool) => tool.available !== false).length || 0;
  return (
    <details ref={menu} className="relative shrink-0" onToggle={(event) => { if (event.currentTarget.open) void load(); }}>
      <summary aria-label="Available tools" title="See what you can ask in this workspace" className="flex cursor-pointer list-none items-center gap-1.5 rounded-full px-2.5 py-1.5 text-[11px] text-[var(--text-secondary)] hover:bg-[var(--surface-sunken)]">
        Tools {data && <span className="text-[var(--text-muted)]">{availableCount}/{data.tools.length}</span>} <span aria-hidden>⌄</span>
      </summary>
      <div className="absolute right-0 top-full z-40 mt-2 flex max-h-[min(70dvh,520px)] w-[23rem] max-w-[calc(100vw-2rem)] flex-col overflow-hidden rounded-2xl border border-[var(--border-subtle)] bg-[var(--surface-card)] shadow-xl">
        <div className="flex shrink-0 items-start justify-between gap-3 px-4 pb-2 pt-4">
          <div><h2 className="text-sm font-semibold">Tools in this chat</h2><p className="mt-1 text-[11px] leading-5 text-[var(--text-muted)]">{data ? `${availableCount} of ${data.tools.length} available. ` : ""}Connect a service to enable its tools. Choose an available tool to fill an example.</p></div>
          <button type="button" disabled={loading} onClick={() => void load(true)} aria-label="Refresh available tools" className="rounded-lg px-2 py-1 text-sm text-[var(--accent)] disabled:opacity-40">↻</button>
        </div>
        <div className="min-h-0 overflow-y-auto px-2 pb-2">
          {loading ? <p role="status" className="p-3 text-xs text-[var(--text-muted)]">Checking this workspace’s tools…</p> : error ? <p role="alert" className="p-3 text-xs text-amber-600 dark:text-amber-400">{error}</p> : [...groups].map(([service, tools]) => {
            const connected = tools.some((tool) => tool.available !== false);
            return <section key={service} aria-label={services[service] || service} className="border-b border-[var(--border-subtle)] pb-1 last:border-0">
              <div className="flex items-center gap-2 px-2 pb-1 pt-3">
                {service === "workspace" ? <span className="text-[var(--accent)]"><Icon name="grid" size={20} /></span> : <ServiceLogo service={service} size={20} />}
                <h3 className="min-w-0 flex-1 text-xs font-medium">{services[service] || service}<span className={`ml-1 text-[10px] font-normal ${connected ? "text-[var(--accent)]" : "text-[var(--text-muted)]"}`}>({service === "workspace" ? "Available" : connected ? "Connected · available" : "Not connected"})</span></h3>
                {!connected && <Link href={connectionUrl(tools[0])} className="shrink-0 rounded-md px-1.5 py-1 text-[11px] font-medium text-[var(--accent)] hover:bg-[var(--surface-sunken)]" onClick={() => { if (menu.current) menu.current.open = false; }}>Connect</Link>}
              </div>
              {["drive", "docs", "sheets"].includes(service) && <p className="px-2 pb-1 text-[10px] text-[var(--text-muted)]">Shared Drive, Docs & Sheets connection · selected files only</p>}
              {tools.map((tool) => {
                const hint = hints[tool.name];
                return <button type="button" key={tool.name} disabled={disabled || !hint || tool.available === false} title={tool.available === false ? `Connect ${services[service] || service} to use this tool` : hint ? "Use an example in your message" : tool.description}
                  onClick={() => { if (!hint) return; if (menu.current) menu.current.open = false; onUseExample(workspace === "privacy" && hint.privateExample ? hint.privateExample : hint.example); }}
                  className="block w-full rounded-xl px-2 py-2.5 text-left hover:bg-[var(--surface-sunken)] disabled:cursor-default disabled:opacity-60">
                  <span className="flex items-start justify-between gap-2 text-xs font-medium"><span className="min-w-0 leading-5">{hint?.title || tool.name.replace(/_/g, " ")}</span><span className="flex shrink-0 items-center gap-1">{actions[tool.name] && <span className="rounded-md bg-[var(--surface-sunken)] px-1.5 py-0.5 text-[10px] font-normal text-[var(--text-secondary)]">{actions[tool.name]}</span>}{tool.requires_approval && <span title="Shows a review card; runs only after you approve" className="rounded-md bg-amber-500/10 px-1.5 py-0.5 text-[10px] font-normal text-amber-700 dark:text-amber-300">Approval</span>}</span></span>
                  <span className="mt-1 block text-[11px] leading-5 text-[var(--text-secondary)]">{hint?.detail || tool.description}</span>
                </button>;
              })}
            </section>;
          })}
        </div>
        <div className="shrink-0 border-t border-[var(--border-subtle)] px-4 py-3 text-[10px] leading-5 text-[var(--text-muted)]">
          {workspace === "privacy" ? "Use reviewed collections for private context. Live external reads and saved memory stay in Assistant. Approval means you review a card before the action runs." : workspace === "resume" ? "Start with an active resume. Ask for feedback or a tailored draft; new drafts stay inactive until you activate them." : "Approval means you review a card before sending or changing anything. The action runs only after you approve."}
          {workspace !== "resume" && <Link href="/settings" className="mt-1 block text-[var(--accent)] hover:underline">Manage connections ↗</Link>}
        </div>
      </div>
    </details>
  );
}
export default function AvailableTools(props: Props) {
  const userId = useSyncExternalStore(subscribeSession, getSessionSnapshot, getServerSessionSnapshot).user?.id;
  return userId ? <ToolMenu key={`${userId}:${props.workspace}`} {...props} /> : null;
}
