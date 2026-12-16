"use client";
import { useCallback, useEffect, useState } from "react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { pickDriveFiles } from "@/lib/drivePicker";
import AppShell from "@/components/AppShell";
import Icon from "@/components/Icon";
import ServiceLogo from "@/components/ServiceLogo";
import GoogleAccount from "@/components/GoogleAccount";
import ModelBrowser from "@/components/ModelBrowser";
import {
  ModelConfig,
  FilePicker,
  Notice,
  button,
  secondary,
  LoadingIndicator,
  Spinner,
} from "@/components/WorkspaceUI";
import { request, uploadFile } from "@/lib/api";
const AdvancedSettings = dynamic(() => import("@/components/AdvancedSettings"));
interface Service {
  configured: boolean;
  connected: boolean;
  account: string | null;
  repositories?: string[];
}
const cards = [
  {
    id: "models",
    title: "AI models",
    icon: "spark",
    text: "One tested model for every AI feature.",
  },
  {
    id: "drive",
    title: "Drive, Docs & Sheets",
    icon: "file",
    text: "One connection for files, documents and spreadsheets.",
  },
  {
    id: "gmail",
    title: "Gmail & Contacts",
    icon: "link",
    text: "Review inbox updates, find contacts and send approved drafts.",
  },
  {
    id: "calendar",
    title: "Google Calendar",
    icon: "clock",
    text: "Events and reminders in your PersonalPilot calendar.",
  },
  {
    id: "github",
    title: "GitHub",
    icon: "code",
    text: "Explore repositories through MCP and review changes.",
  },
];
const gmailServices = ["gmail", "gmail_send", "contacts"];
export default function SettingsPage() {
  const [picked, setPicked] = useState<{ ids: string[]; kind: string } | null>(
    null,
  );
  const [services, setServices] = useState<Record<string, Service>>({}),
    [configs, setConfigs] = useState<ModelConfig[]>([]);
  const [selected, setSelected] = useState(""),
    [open, setOpen] = useState(""),
    [permission, setPermission] = useState(""),
    [advanced, setAdvanced] = useState(false);
  const [canManage, setCanManage] = useState(false),
    [setupSection, setSetupSection] = useState<"github" | undefined>();
  const [busy, setBusy] = useState(false),
    [message, setMessage] = useState("");
  const [pending, setPending] = useState("Working…"), [picking, setPicking] = useState("");
  const [repos, setRepos] = useState<{ name: string; private: boolean }[]>([]),
    [enabled, setEnabled] = useState<string[]>([]),
    [page, setPage] = useState(1),
    [hasMore, setHasMore] = useState(false);
  const load = useCallback(async () => {
    const result = await Promise.all([
      request<Record<string, Service>>("/connectors/status"),
      request<{
        configurations: ModelConfig[];
        selected_config_id: string | null;
        can_manage: boolean;
      }>("/settings/llm"),
    ]);
    setServices(result[0]);
    setEnabled(result[0].github?.repositories || []);
    setConfigs(result[1].configurations);
    setSelected(result[1].selected_config_id || "");
    setCanManage(result[1].can_manage);
  }, []);
  useEffect(() => {
    const openHash = () => {
      const hash = window.location.hash.slice(1);
      const target: Record<string, string> = {
        "ai-models": "models",
        "google-drive": "drive",
        "google-docs": "drive",
        "google-sheets": "drive",
        "google-gmail": "gmail",
        "google-contacts": "gmail",
        "google-gmail-send": "gmail",
        "google-calendar": "calendar",
        "google-github": "github",
        github: "github",
      };
      setOpen(target[hash] || "");
      setPermission(
        hash === "google-contacts"
          ? "contacts"
          : hash === "google-sheets"
            ? "sheets"
          : hash === "google-docs"
            ? "docs"
          : hash === "google-gmail-send"
            ? "gmail_send"
            : "",
      );
    };
    void Promise.resolve().then(openHash);
    window.addEventListener("hashchange", openHash);
    window.addEventListener("popstate", openHash);
    void Promise.resolve()
      .then(load)
      .catch((error) => setMessage(error.message));
    return () => { window.removeEventListener("hashchange", openHash); window.removeEventListener("popstate", openHash); };
  }, [load]);
  const detailRef = useCallback(
    (node: HTMLElement | null) => {
      if (node && open)
        node.scrollIntoView({
          block: "start",
          behavior: window.matchMedia("(prefers-reduced-motion: reduce)")
            .matches
            ? "instant"
            : "smooth",
        });
    },
    [open],
  );
  async function action(work: () => Promise<unknown>, success = "Saved.", progress = "Saving your changes…") {
    if (busy) return;
    setBusy(true);
    setPending(progress);
    setMessage("");
    try {
      await work();
      window.dispatchEvent(new Event("personalpilot:connections-updated"));
      setMessage(success);
      await load();
    } catch (error) {
      setMessage((error as Error).message);
    } finally {
      setBusy(false);
    }
  }
  async function connect(name: string) {
    await action(async () => {
      const data = await request<{ authorization_url: string }>(
        name === "github"
          ? "/github/connect"
          : `/connectors/google/${name}/connect`,
      );
      window.location.assign(data.authorization_url);
    }, "Opening account authorization…", "Opening account authorization…");
  }
  const listRepos = useCallback(async (next = 1) => {
    setBusy(true);
    setPending("Loading your repositories…");
    setMessage("");
    try {
      const result = await request<{
        repositories: typeof repos;
        has_more: boolean;
      }>(`/github/repositories?page=${next}`);
      setRepos((previous) =>
        next === 1
          ? result.repositories
          : [...previous, ...result.repositories],
      );
      setPage(next);
      setHasMore(result.has_more);
    } catch (error) {
      setMessage((error as Error).message);
    } finally {
      setBusy(false);
    }
  }, []);
  async function chooseFiles(kind: "drive" | "sheets") {
    if (busy || picking) return;
    setPicking(kind);
    setMessage("");
    try {
      await pickDriveFiles((ids) => setPicked({ ids, kind }), kind === "sheets" ? "application/vnd.google-apps.spreadsheet" : undefined);
    } catch (error) { setMessage((error as Error).message); }
    finally { setPicking(""); }
  }
  useEffect(() => {
    if (open === "github" && services.github?.connected)
      void Promise.resolve().then(() => listRepos());
  }, [open, services.github?.connected, listRepos]);
  const activeModel =
    configs.find((item) => item.id === selected) ||
    configs.find((item) => item.is_primary);
  const gmailConnectedCount = gmailServices.filter((name) => services[name]?.connected).length;
  const gmailAccounts = new Set(gmailServices.filter((name) => services[name]?.connected).map((name) => services[name].account));
  const gmailComplete = gmailConnectedCount === 3 && gmailAccounts.size === 1;
  function statusFor(id: string) {
    if (id === "models") return activeModel?.name || "Choose a model";
    if (id === "gmail" && gmailConnectedCount > 0)
      return gmailComplete ? services.gmail?.account || "Connected" : gmailConnectedCount === 3 ? "Multiple accounts · reconnect Gmail" : `${gmailConnectedCount} of 3 permissions connected`;
    const service = services[id];
    return service?.connected
      ? service.account || "Connected"
      : service?.configured
        ? "Not connected"
        : "Setup needed";
  }
  function showOverview() {
    setOpen(""); setPermission(""); setPicked(null); setAdvanced(false); setSetupSection(undefined);
    void load().catch((error) => setMessage(error.message));
  }
  return (
    <AppShell onNavigate={(href) => { if (href === "/settings") showOverview(); }}>
      {open && (
        <button
          onClick={() => {
            showOverview();
            window.history.pushState(null, "", "/settings");
          }}
          className="mb-5 flex items-center gap-2 text-xs text-[var(--text-secondary)] hover:text-[var(--accent)]"
        >
          ← All integrations
        </button>
      )}
      <h1 className="text-2xl font-semibold">
        {open ? cards.find((card) => card.id === open)?.title : "Integrations"}
      </h1>
      <p className="mt-2 mb-6 text-sm text-[var(--text-secondary)]">
        {open
          ? "Manage this connection and its permissions."
          : "Connect your accounts. Use their tools from Assistant."}
      </p>
      {!open && <GoogleAccount />}
      {message && <Notice>{message}</Notice>}
      {(busy || picking) && <LoadingIndicator label={busy ? pending : "Opening Google Drive… select files or cancel to continue."} />}
      {!open && (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {cards.map((card) => (
            <button
              key={card.id}
              id={card.id === "models" ? "ai-models" : `google-${card.id}`}
              aria-label={`Manage ${card.title}`}
              className={`group rounded-2xl border bg-[var(--surface-card)] p-5 text-left transition hover:border-[var(--border-strong)] ${open === card.id ? "border-[var(--accent)]" : "border-[var(--border-subtle)]"}`}
              onClick={() => {
                window.location.hash =
                  card.id === "models" ? "ai-models" : `google-${card.id}`;
                setOpen(card.id);
              }}
            >
              <div className="mb-4 flex items-center justify-between">
                <span className="rounded-xl bg-[var(--surface-sunken)] p-2.5 text-[var(--accent)]">
                  {card.id === "drive" ? <span className="flex items-center gap-2" aria-label="Google Drive, Docs and Sheets">{["drive", "docs", "sheets"].map((service) => <ServiceLogo key={service} service={service} size={22} />)}</span> : <span className="relative block">
                    <ServiceLogo
                      service={
                        card.id === "models"
                          ? activeModel?.provider || "fireworks"
                          : card.id
                      }
                    />
                    {card.id === "gmail" && (
                      <span className="absolute -bottom-1.5 -right-2 rounded bg-[var(--surface-card)] p-0.5">
                        <ServiceLogo
                          service="contacts"
                          size={13}
                        />
                      </span>
                    )}
                  </span>}
                </span>
                <span className="flex items-center gap-1.5 rounded-lg bg-[var(--surface-sunken)] px-2.5 py-1.5 text-xs font-medium text-[var(--text-secondary)] transition group-hover:bg-[var(--accent)] group-hover:text-[var(--accent-text)]">
                  Manage
                  <Icon name="chevron" size={14} />
                </span>
              </div>
              <h2 className="font-semibold">{card.title}</h2>
              <p className="mt-2 min-h-10 text-xs leading-5 text-[var(--text-secondary)]">
                {card.text}
              </p>
              <p className="mt-4 flex items-center gap-2 truncate text-xs">
                <span
                  className={`h-1.5 w-1.5 shrink-0 rounded-full ${(card.id === "models" ? !!activeModel : services[card.id]?.connected) ? "bg-[var(--accent)]" : "bg-[var(--text-muted)]"}`}
                />
                {statusFor(card.id)}
              </p>
            </button>
          ))}
        </div>
      )}
      {open && (
        <section
          ref={detailRef}
          className="mt-5 scroll-mt-6 rounded-2xl border border-[var(--border-subtle)] bg-[var(--surface-card)] p-5"
        >
          <h2 className="font-semibold">
            {cards.find((card) => card.id === open)?.title}
          </h2>
          {open === "models" ? (
            <>
              <p className="mt-2 text-xs text-[var(--text-secondary)]">
                Saved to your account. Assistant, Resume and Privacy Lab use
                this choice.
              </p>
              <p className="mt-4 text-sm font-medium">
                Current: {activeModel?.name || "Choose a model below"}
              </p>
              <ModelBrowser
                onSelected={(id) => {
                  setSelected(id);
                  void load();
                }}
              />
            </>
          ) : open === "github" ? (
            <>
              <p className="mt-2 text-xs leading-6 text-[var(--text-secondary)]">
                {services.github?.connected
                  ? `Signed in as ${services.github.account}. Enable up to 20 repositories for the assistant.`
                  : "Connect your GitHub account, then choose repositories. List repositories, read/search code, check builds, and propose file edits or repository renames. Changes require approval. GitHub repo permission can include private repositories; the assistant uses only your selection."}
              </p>
              {!services.github?.connected && services.github?.configured !== false ? (
                <button
                  disabled={busy || !services.github?.configured}
                  className={button + " mt-4"}
                  onClick={() => void connect("github")}
                >
                  Connect GitHub
                </button>
              ) : services.github?.connected ? (
                <>
                  <div className="mt-4 grid max-h-72 gap-2 overflow-y-auto sm:grid-cols-2">
                    {repos.map((repo) => (
                      <label
                        key={repo.name}
                        className="flex items-center gap-2 rounded-xl border border-[var(--border-subtle)] p-3 text-xs"
                      >
                        <input
                          type="checkbox"
                          checked={enabled.includes(repo.name)}
                          onChange={(event) =>
                            setEnabled((previous) =>
                              event.target.checked
                                ? [...previous, repo.name]
                                : previous.filter(
                                    (value) => value !== repo.name,
                                  ),
                            )
                          }
                        />
                        <span className="truncate">{repo.name}</span>
                        {repo.private && (
                          <span className="text-[var(--text-muted)]">
                            Private
                          </span>
                        )}
                      </label>
                    ))}
                  </div>
                  <div className="mt-4 flex flex-wrap gap-2">
                    <button
                      disabled={busy || enabled.length > 20}
                      className={button}
                      onClick={() =>
                        void action(
                          () =>
                            request("/github/repositories", {
                              method: "PUT",
                              body: JSON.stringify({ repositories: enabled }),
                            }),
                          "Repository access saved.",
                        )
                      }
                    >
                      {busy && <Spinner />}Save repository access
                    </button>
                    <button
                      disabled={busy || !!picking}
                      className={secondary}
                      onClick={() => void listRepos()}
                    >
                      Refresh
                    </button>
                    {hasMore && (
                      <button
                        disabled={busy}
                        className={secondary}
                        onClick={() => void listRepos(page + 1)}
                      >
                        Load more
                      </button>
                    )}
                    <button
                      disabled={busy}
                      className={secondary}
                      onClick={() =>
                        void action(
                          () =>
                            request("/connectors/github", { method: "DELETE" }),
                          "GitHub disconnected.",
                        )
                      }
                    >
                      Disconnect
                    </button>
                  </div>
                </>
              ) : null}
              {services.github?.configured === false && (
                <div role="status" className="mt-4 rounded-xl border border-amber-500/25 bg-amber-500/5 p-4 text-xs leading-6">
                  <p className="font-medium">Not connected (app setup needed)</p>
                  <p className="mt-1 text-[var(--text-secondary)]">GitHub sign-in hasn’t been configured for PersonalPilot yet. The app owner must add GitHub OAuth credentials once. Then each user can connect their own account and choose repositories.</p>
                  {canManage && <button type="button" className={secondary + " mt-3"} onClick={() => { setSetupSection("github"); setAdvanced(true); }}>Set up GitHub sign-in</button>}
                </div>
              )}
            </>
          ) : (
            <>
              <p className="mt-2 text-xs leading-6 text-[var(--text-secondary)]">
                {open === "calendar"
                  ? "Read, create and update events in your dedicated PersonalPilot calendar. Changes require approval. Google delivers reminders when this website is closed; in-app alerts update while you are here."
                  : open === "gmail"
                    ? "Connect Gmail once to enable inbox updates, approved email sending and contact lookup. Google asks for all three permissions together. Drive and Calendar stay separate, and sending still requires your approval."
                    : "One Google connection covers Drive, Docs and Sheets for files created or explicitly selected for this app. Connect or disconnect them together. Document and spreadsheet edits require approval."}
              </p>
              {open === "gmail" && <div className="mt-4 flex flex-wrap items-center gap-3">
                <button className={button} disabled={busy || !services.gmail?.configured} onClick={() => void connect("gmail_bundle")}>{gmailComplete ? "Reconnect Gmail" : "Connect Gmail"}</button>
                {gmailConnectedCount > 0 && <button className={secondary} disabled={busy} onClick={() => void action(() => request("/connectors/gmail_bundle", { method: "DELETE" }), "Gmail, sending and contacts disconnected.")}>Disconnect Gmail</button>}
                <p className="text-xs text-[var(--text-secondary)]">{gmailComplete ? services.gmail?.account || "All three permissions connected" : gmailConnectedCount > 0 ? "Reconnect once to enable all three permissions for the same account." : services.gmail?.configured ? "One account · one Google consent flow" : "The app owner needs to configure Google sign-in first."}</p>
              </div>}
              {open === "drive" && <>
                <div className="mt-4 flex flex-wrap items-center gap-3">
                  <button className={button} disabled={busy || !services.drive?.configured} onClick={() => void connect("drive")}>{services.drive?.connected ? "Reconnect Google files" : "Connect Drive, Docs & Sheets"}</button>
                  {services.drive?.connected && <button className={secondary} disabled={busy} onClick={() => void action(() => request("/connectors/drive", { method: "DELETE" }), "Drive, Docs and Sheets disconnected together.")}>Disconnect Google files</button>}
                  <p className="text-xs text-[var(--text-secondary)]">{services.drive?.connected ? services.drive.account : "One account · shared file permission"}</p>
                </div>
                <div className="mt-4 grid gap-2 sm:grid-cols-3">{[
                  { id: "drive", title: "Drive", text: "List, upload and import selected files." },
                  { id: "docs", title: "Docs", text: "Read documents; review append or replacement edits." },
                  { id: "sheets", title: "Sheets", text: "Read tabs and cell ranges; review cell updates." },
                ].map((capability) => <div key={capability.id} className={`rounded-xl border p-3 ${permission === capability.id ? "border-[var(--accent)] bg-teal-500/5" : "border-[var(--border-subtle)]"}`}>
                  <h3 className="flex items-center gap-2 text-xs font-medium"><ServiceLogo service={capability.id} size={20} />{capability.title}</h3>
                  <p className="mt-2 text-xs leading-5 text-[var(--text-secondary)]">{capability.text}</p>
                  <p className="mt-2 text-[10px] text-[var(--text-muted)]">{services.drive?.connected ? "Connected · available" : "Connection needed"}{capability.id !== "drive" && " · Approval for edits"}</p>
                </div>)}</div>
              </>}
              {open === "drive" &&
                services.drive?.connected && (
                  <div className="mt-4 flex flex-wrap items-center gap-3">
                    <button
                      className={secondary}
                      disabled={busy || !!picking}
                      onClick={() =>
                        void chooseFiles("drive")
                      }
                    >
                      {picking === "drive" && <Spinner />}{picking === "drive" ? "Selecting files…" : "Choose files"}
                    </button>
                    <button className={secondary} disabled={busy || !!picking} aria-busy={picking === "sheets"} onClick={() => void chooseFiles("sheets")}>{picking === "sheets" && <Spinner />}{picking === "sheets" ? "Selecting spreadsheets…" : "Choose spreadsheets"}</button>
                    {open === "drive" && (
                      <FilePicker
                        label="Upload to Drive"
                        disabled={busy || !!picking}
                        busy={busy}
                        onChoose={(file) =>
                          void action(
                            () => uploadFile("/drive/upload", file),
                            "Uploaded to your Drive.",
                          )
                        }
                      />
                    )}
                  </div>
                )}
              {picked && open === "drive" && (
                <p className="mt-3 text-xs text-[var(--text-secondary)]">
                  Access granted to {picked.ids.length} {picked.ids.length === 1 ? "file" : "files"}. You can use them again without selecting each time.{" "}
                  <Link
                    className="text-[var(--accent)] underline"
                    href={`/copilot?drive_files=${encodeURIComponent(picked.ids.join(","))}&kind=${picked.kind}`}
                  >
                    Ask Assistant about {picked.ids.length === 1 ? "this file" : "these files"} ↗
                  </Link>
                </p>
              )}
              {open !== "drive" && <div className="mt-4 space-y-3">
                {(open === "gmail"
                  ? [
                      ["gmail", "Read inbox updates"],
                      ["gmail_send", "Send approved mail"],
                      ["contacts", "Search contacts"],
                    ]
                  : [
                      [
                        open,
                        "Account access",
                      ],
                    ]
                ).map(([id, label]) => (
                  <div
                    key={id}
                    data-permission={id}
                    className={`flex flex-wrap items-center justify-between gap-3 rounded-xl border p-3 ${permission === id ? "border-[var(--accent)] bg-teal-500/5" : "border-[var(--border-subtle)]"}`}
                  >
                    <div>
                      <p className="text-sm font-medium">{label}</p>
                      {open === "gmail" && <p className="mt-1 text-xs text-[var(--text-secondary)]">{id === "gmail" ? "Read job-related updates for your Applications tracker." : id === "gmail_send" ? "Send the exact draft after you approve its review card." : "Find saved names and email addresses for recipients."}</p>}
                      <p className="mt-1 text-xs text-[var(--text-muted)]">
                        {services[id]?.connected
                          ? services[id].account || "Connected"
                          : services[id]?.configured
                            ? "Permission needed"
                            : "Owner setup needed"}
                      </p>
                    </div>
                    {open !== "gmail" && <div className="flex gap-2">
                      <button
                        disabled={busy || !services[id]?.configured}
                        className={secondary}
                        onClick={() => void connect(id)}
                      >
                        {services[id]?.connected ? "Reconnect" : "Connect"}
                      </button>
                      {services[id]?.connected && (
                        <button
                          className={secondary}
                          disabled={busy}
                          onClick={() =>
                            void action(
                              () =>
                                request(`/connectors/${id}`, {
                                  method: "DELETE",
                                }),
                              "Disconnected.",
                            )
                          }
                        >
                          Disconnect
                        </button>
                      )}
                    </div>}
                  </div>
                ))}
              </div>}
            </>
          )}
        </section>
      )}
      <button
        className="mt-8 text-xs text-[var(--text-muted)] underline underline-offset-4"
        aria-expanded={advanced}
        onClick={() => setAdvanced(!advanced)}
      >
        {advanced
          ? "Hide advanced settings"
          : "Advanced settings"}
      </button>
      {advanced && (
        <div className="mt-5">
          <AdvancedSettings focusSection={setupSection} />
        </div>
      )}
    </AppShell>
  );
}
