"use client";
import { useRef, useState } from "react";
import Image from "next/image";
import AppShell from "@/components/AppShell";
import Icon from "@/components/Icon";
import ServiceLogo from "@/components/ServiceLogo";
import ArchitectureFlows from "@/components/ArchitectureFlows";
import AgentFlowControl from "@/components/AgentFlowControl";
import LocalModelConnection from "@/components/LocalModelConnection";
import { technologies, technologyGroups, Technology } from "@/lib/technology";
import { RESUME_WORKSPACE_ENABLED } from "@/lib/features";

function Mark({ item, size = 30 }: { item: Technology; size?: number }) {
  if (item.service) return <ServiceLogo service={item.service} size={size} />;
  if (item.logo)
    return (
      <Image
        src={`/technology/${item.logo}.svg`}
        alt={`${item.name} logo`}
        width={size}
        height={size}
        unoptimized
        className={`object-contain ${["nextdotjs", "vercel", "modelcontextprotocol"].includes(item.logo) ? "dark:invert" : ""}`}
      />
    );
  return (
    <span
      aria-hidden
      className="grid h-9 min-w-9 place-items-center rounded-xl bg-teal-500/10 px-1 text-[11px] font-semibold text-[var(--accent)]"
    >
      {item.badge}
    </span>
  );
}
const toolRoutes = [
  {
    name: "Document search", tools: "search_documents",
    transport: "Direct Python → BGE retrieval + SQL in our FastAPI backend",
    assistant: "Read owned document evidence", privacy: "Read reviewed, masked collection evidence", resume: "Read evidence for resume advice",
  },
  {
    name: "Jobs", tools: "search_jobs · get_job",
    transport: "Direct Python → SQL cache; refresh reads public job-feed APIs",
    assistant: "Search and read jobs", privacy: "Search and read cached jobs", resume: "Read jobs for tailoring",
  },
  {
    name: "Contact checks & applications", tools: "validate_contact · application_summary",
    transport: "Direct Python validation and owned SQL records; no MCP network hop",
    assistant: "Check email syntax; read application funnel", privacy: "Restore approved arguments in Python; check syntax/read funnel", resume: "Not exposed",
  },
  {
    name: "Saved notes", tools: "read_memory",
    transport: "Direct Python → explicitly saved notes in SQL",
    assistant: "Read saved notes", privacy: "Hidden from protected reasoning", resume: "Not exposed",
  },
  {
    name: "Current resume", tools: "get_resume · Profile uploads / Current selection",
    transport: "Direct Python → owned Profile resume files and SQL profile mirror",
    assistant: "Read Current resume for factual job-fit advice", privacy: "Raw resume lookup is withheld", resume: "Not exposed",
  },
  {
    name: "Google Drive", tools: "drive_files · selected-file import",
    transport: "Our Python adapter → Google-hosted Drive REST API; not Google MCP",
    assistant: "List app-accessible files; select up to 30 together", privacy: "Import into Documents and review first", resume: "No direct Drive tool",
  },
  {
    name: "Google Docs", tools: "google_read_document · propose_docs_edit",
    transport: "Our Python adapter → Google Docs REST API",
    assistant: "Read selected Docs; propose edits", privacy: "No fresh reads; reviewed edit proposals with exact targets", resume: "No direct Docs tool",
  },
  {
    name: "Google Sheets", tools: "google_sheet_info · google_read_sheet · propose_sheets_edit",
    transport: "Our Python adapter → Google Sheets REST API",
    assistant: "Read tabs/ranges; propose cell edits", privacy: "No fresh reads; reviewed range-edit proposals", resume: "No direct Sheets tool",
  },
  {
    name: "Gmail", tools: "Inbox sync · propose_gmail_send",
    transport: "Our Python adapters → Gmail REST API; one Gmail consent grants inbox, sending and contacts",
    assistant: "Propose mail for up to 5 recipients; inbox sync lives in Applications", privacy: "Propose mail with approved aliases; no fresh inbox-reading tool", resume: "No Gmail tool",
  },
  {
    name: "Google Contacts", tools: "contacts_search · @contact suggestions",
    transport: "Our Python adapter → Google People REST API; encrypted 120-second SQL cache, cleared on disconnect",
    assistant: "Search up to 1,000 saved contacts; 10 email matches", privacy: "Fresh contact lookup is hidden", resume: "No Contacts tool",
  },
  {
    name: "Google Calendar", tools: "calendar_events · propose_calendar_create/update",
    transport: "Our Python adapter → Calendar REST API; dedicated app-created calendar",
    assistant: "Read events; propose event creation/updates", privacy: "No fresh event reads; reviewed event proposals", resume: "No Calendar tool",
  },
  {
    name: "GitHub", tools: "Repositories · file/code search · build status · file edits · rename",
    transport: "GitHub hosts its MCP server. Our client uses it for file/search/branch/draft-PR operations; selected checks, listing and rename use GitHub REST",
    assistant: "Read/search enabled repos; propose a file edit or repo rename", privacy: "Fresh reads hidden; reviewed write proposals with known targets", resume: "No GitHub tool",
  },
  {
    name: "Fireworks AI", tools: "Chat completion and function-call planning",
    transport: "Our Python model client → Fireworks-hosted inference API",
    assistant: "Reason over original context; choose allowed tools", privacy: "Reason over reviewed aliases; return alias-based calls/replies", resume: "Produce evidence-based resume advice/drafts",
  },
  {
    name: "OpenAI", tools: "Configured alternative/backup reasoning provider",
    transport: "Our Python model client → OpenAI API, when configured and tested",
    assistant: "Same bounded planner and tool permissions", privacy: "Same reviewed, masked reasoning boundary", resume: "Same resume-only tool configuration",
  },
  {
    name: "Fine-tuned Qwen masker", tools: "Typed masking proposals; human coverage review",
    transport: "Our authenticated Modal deployment or registered authenticated laptop bridge; not MCP",
    assistant: "Standard chat does not use this masking step", privacy: "Mask task → review → LLM → Python remapping; optional saved replay", resume: "Standard resume flow does not use this masker",
  },
  {
    name: "Our hosted MCP server", tools: "External search_documents · search_jobs",
    transport: "We host /api/mcp/ inside FastAPI on Vercel. External clients use a revocable personal bearer key",
    assistant: "Calls these Python search functions directly", privacy: "Calls reviewed search functions directly", resume: "Calls allowed search functions directly",
  },
];
export default function TechnologyPage() {
  const [group, setGroup] = useState("all"),
    [selected, setSelected] = useState(technologies.find((item) => item.id === "next") || technologies[0]);
  const detail = useRef<HTMLElement>(null);
  function choose(item: Technology) {
    setSelected(item);
    detail.current?.focus({ preventScroll: true });
    detail.current?.scrollIntoView({
      block: "nearest",
      behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches
        ? "instant"
        : "smooth",
    });
  }
  return (
    <AppShell>
      <div className="mb-7 flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold">Technology map</h1>
          <p className="mt-2 text-sm text-[var(--text-secondary)]">
            Where each part runs, and what it does. Select a logo to explore.
          </p>
        </div>
        <a
          href="https://github.com/HarishVijayV/PersonalPilot/blob/main/docs/BUILD_AND_INTERVIEW_GUIDE.md"
          target="_blank"
          rel="noreferrer"
          className="text-xs text-[var(--accent)] underline underline-offset-4"
        >
          Architecture guide ↗
        </a>
      </div>
      <LocalModelConnection />
      <div className="mb-8 grid items-center gap-6 lg:grid-cols-[minmax(0,1fr)_390px]">
        <section
          ref={detail}
          tabIndex={-1}
          aria-label="Selected technology"
          className="min-w-0 rounded-2xl border border-[var(--border-subtle)] bg-[var(--surface-card)] p-6"
        >
          <div className="mb-4 flex items-center gap-3">
            <Mark item={selected} size={34} />
            <div>
              <p className="text-[10px] uppercase tracking-wider text-[var(--text-muted)]">
                {technologyGroups.find((g) => g.id === selected.group)?.name}
              </p>
              <h2 className="mt-1 text-lg font-semibold">{selected.name}</h2>
            </div>
          </div>
          <p className="text-sm font-medium">{selected.role}</p>
          <p className="mt-3 text-sm leading-7 text-[var(--text-secondary)]">
            {selected.detail}
          </p>
          <dl className="mt-5 space-y-3 border-t border-[var(--border-subtle)] pt-4 text-xs">
            <div>
              <dt className="text-[var(--text-muted)]">Runs in</dt>
              <dd className="mt-1">{selected.runs}</dd>
            </div>
            <div>
              <dt className="text-[var(--text-muted)]">Code</dt>
              <dd className="mt-1 break-words font-mono text-[11px] [overflow-wrap:anywhere]">
                {selected.code}
              </dd>
            </div>
          </dl>
        </section>
        <div
          className="relative mx-auto h-[310px] w-full max-w-[390px]"
          aria-label="Technology categories"
        >
          <svg
            viewBox="0 0 390 310"
            className="absolute inset-0 h-full w-full text-[var(--accent)]"
            fill="none"
            aria-hidden
          >
            <circle
              cx="195"
              cy="155"
              r="105"
              stroke="currentColor"
              opacity=".2"
            />
            <ellipse
              cx="195"
              cy="155"
              rx="49"
              ry="105"
              stroke="currentColor"
              opacity=".15"
            />
            <ellipse
              cx="195"
              cy="155"
              rx="105"
              ry="42"
              stroke="currentColor"
              opacity=".15"
            />
            <path
              d="M90 155h210M195 50v210"
              stroke="currentColor"
              opacity=".12"
            />
            <circle
              cx="195"
              cy="155"
              r="135"
              stroke="currentColor"
              strokeDasharray="3 7"
              opacity=".18"
            />
          </svg>
          <div className="absolute left-1/2 top-1/2 grid h-20 w-20 -translate-x-1/2 -translate-y-1/2 place-content-center rounded-full border border-[var(--border-subtle)] bg-[var(--surface-card)] text-center shadow-sm">
            <Icon
              name="spark"
              size={22}
              className="mx-auto text-[var(--accent)]"
            />
            <span className="mt-1 text-[9px] font-medium">PersonalPilot</span>
          </div>
          {technologyGroups.map((item) => (
            <button
              key={item.id}
              style={{ left: `${item.x}%`, top: `${item.y}%` }}
              onClick={() => setGroup(group === item.id ? "all" : item.id)}
              aria-pressed={group === item.id}
              className={`absolute flex w-[88px] -translate-x-1/2 -translate-y-1/2 flex-col items-center gap-1 rounded-xl border px-2 py-2.5 text-[10px] transition ${group === item.id ? "border-[var(--accent)] bg-[var(--accent)] text-[var(--accent-text)]" : "border-[var(--border-subtle)] bg-[var(--surface-card)] text-[var(--text-secondary)] hover:border-[var(--accent)]"}`}
            >
              <Icon name={item.icon} size={17} />
              {item.name}
            </button>
          ))}
        </div>
      </div>
      <div className="mb-5 flex flex-wrap items-center gap-3">
        <button
          aria-pressed={group === "all"}
          onClick={() => setGroup("all")}
          className={`rounded-full border px-3 py-1.5 text-xs ${group === "all" ? "border-[var(--accent)] text-[var(--accent)]" : "border-[var(--border-subtle)] text-[var(--text-secondary)]"}`}
        >
          All technologies
        </button>
        <span className="text-xs text-[var(--text-muted)]">
          {group === "all"
            ? technologies.length
            : technologies.filter((item) => item.group === group).length}{" "}
          components · logos open details
        </span>
      </div>
      <div className="grid gap-5 xl:grid-cols-2">
        {technologyGroups
          .filter((item) => group === "all" || item.id === group)
          .map((category) => (
            <section
              key={category.id}
              className="min-w-0 rounded-2xl border border-[var(--border-subtle)] bg-[var(--surface-card)] p-4 sm:p-5"
            >
              <h2 className="mb-4 flex items-center gap-2 text-sm font-semibold">
                <Icon
                  name={category.icon}
                  size={17}
                  className="text-[var(--accent)]"
                />
                {category.name}
              </h2>
              <div className="grid grid-cols-3 gap-2 sm:grid-cols-4">
                {technologies
                  .filter((item) => item.group === category.id)
                  .map((item) => (
                    <button
                      key={item.id}
                      onClick={() => choose(item)}
                      aria-pressed={selected.id === item.id}
                      className={`flex min-h-24 min-w-0 flex-col items-center justify-center gap-2 rounded-xl border px-2 py-3 text-center transition ${selected.id === item.id ? "border-[var(--accent)] bg-teal-500/5" : "border-transparent hover:border-[var(--border-subtle)] hover:bg-[var(--surface-sunken)]"}`}
                    >
                      <Mark item={item} />
                      <span className="text-[11px] leading-4">{item.name}</span>
                    </button>
                  ))}
              </div>
            </section>
          ))}
      </div>
      <section aria-labelledby="tool-routing-title" className="mt-8 min-w-0 rounded-2xl border border-[var(--border-subtle)] bg-[var(--surface-card)] p-4 sm:p-6">
        <h2 id="tool-routing-title" className="text-lg font-semibold">How tools reach each workspace</h2>
        <p className="mt-2 text-sm leading-6 text-[var(--text-secondary)]">
          Assistant is /copilot and Privacy Lab is /privacy. {RESUME_WORKSPACE_ENABLED ? "Resume is /resume." : "Resume uploads and Current selection live in Profile."}
          The same FastAPI application runs the planner and validates every tool call.
        </p>
        <div className="mt-5 overflow-x-auto">
          <table className="w-full min-w-[880px] table-fixed text-left text-sm leading-6">
            <caption className="sr-only">Tool transports and availability by application workspace</caption>
            <thead className="border-b-2 border-[var(--border-strong)] text-[var(--text-primary)]">
              <tr>
                <th scope="col" className="w-[20%] px-3 py-4 font-semibold">Functionality / tools</th>
                <th scope="col" className="w-[26%] px-3 py-4 font-semibold">How it is called / hosted</th>
                <th scope="col" className="w-[18%] border-l border-sky-500/25 bg-sky-500/15 px-3 py-4 font-semibold text-sky-900 dark:text-sky-100">AI Assistant<span className="block text-xs font-normal">/copilot</span></th>
                <th scope="col" className="w-[21%] border-l border-teal-500/25 bg-teal-500/15 px-3 py-4 font-semibold text-teal-900 dark:text-teal-100">Privacy Lab<span className="block text-xs font-normal">/privacy</span></th>
                {RESUME_WORKSPACE_ENABLED && <th scope="col" className="w-[15%] border-l border-violet-500/25 bg-violet-500/15 px-3 py-4 font-semibold text-violet-900 dark:text-violet-100">Resume<span className="block text-xs font-normal">/resume</span></th>}
              </tr>
            </thead>
            <tbody>
              {toolRoutes.filter(row => RESUME_WORKSPACE_ENABLED || row.name !== "Resume versions").map((row) => (
                <tr key={row.name} className="border-b border-[var(--border-subtle)] align-top last:border-0">
                  <th scope="row" className="break-words px-3 py-4 font-semibold">
                    {row.name}
                    <span className="mt-1 block break-words text-xs font-normal text-[var(--text-secondary)] [overflow-wrap:anywhere]">{row.tools}</span>
                  </th>
                  <td className="break-words px-3 py-4 text-[var(--text-secondary)]">{row.transport}</td>
                  <td className="break-words border-l border-sky-500/15 bg-sky-500/5 px-3 py-4">{row.assistant}</td>
                  <td className="break-words border-l border-teal-500/15 bg-teal-500/5 px-3 py-4">{row.privacy}</td>
                  {RESUME_WORKSPACE_ENABLED && <td className="break-words border-l border-violet-500/15 bg-violet-500/5 px-3 py-4">{row.resume}</td>}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="mt-5 space-y-3 rounded-xl bg-[var(--surface-sunken)] p-4 text-xs leading-6 text-[var(--text-secondary)]">
          <p><strong className="text-[var(--text-primary)]">Our hosted MCP:</strong>{" "}
            /api/mcp/ lives inside FastAPI and exposes only search_documents and
            search_jobs to external MCP clients using a revocable personal key.
            Our own chat calls these internal Python functions directly. Compatible external MCP clients can reuse this server; ChatGPT/Claude connectivity depends on their client, plan and support for our bearer-key authentication, and has not been verified here.
          </p>
          <p><strong className="text-[var(--text-primary)]">Other pages:</strong>{" "}
            Documents uses Drive import/upload; Applications uses Gmail inbox sync;
            Notifications shows app-calendar reminders; Integrations manages grants
            and the account-wide model choice. These buttons call our FastAPI endpoints.
          </p>
        </div>
        <div className="mt-5 border-t border-[var(--border-subtle)] pt-5">
          <h3 className="text-sm font-semibold">How write approvals work</h3>
          <p className="mt-2 text-xs leading-6 text-[var(--text-secondary)]">
            For connected-service writes: LLM proposal → approval card with account, exact target and content →
            your approval → Python checks permissions/current state and calls the provider.
            Connecting an account does not execute a write.
          </p>
          <p className="mt-2 break-words font-mono text-[10px] leading-5 text-[var(--text-muted)] [overflow-wrap:anywhere]">
            ActionReview.tsx → POST /api/actions/&#123;id&#125;/approve → execute_proposal()
          </p>
          <p className="mt-3 text-[11px] leading-5 text-[var(--text-muted)]">
            Connector tools require the relevant user grants and file/repository access.
            Provider setup and live write verification still apply; the table describes supported wiring.
          </p>
        </div>
      </section>
      <AgentFlowControl />
      <ArchitectureFlows />
      <p className="mt-6 text-xs leading-6 text-[var(--text-muted)]">
        Three cloud compute components: website, FastAPI and masker. Connections
        require user grants; free tiers and model credits have limits.
      </p>
    </AppShell>
  );
}
