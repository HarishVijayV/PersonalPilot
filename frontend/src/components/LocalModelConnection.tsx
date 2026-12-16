"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import { request } from "@/lib/api";
import { getServerSessionSnapshot, getSessionSnapshot, subscribeSession } from "@/lib/session";
import { Spinner, button } from "@/components/WorkspaceUI";

export default function LocalModelConnection() {
  const session = useSyncExternalStore(subscribeSession, getSessionSnapshot, getServerSessionSnapshot);
  const account = session.user?.id;
  const [state, setState] = useState<{ account: string; token: boolean } | null>(null);
  const [url, setUrl] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  useEffect(() => {
    if (!account) return;
    let active = true;
    void request<{ can_manage: boolean; url?: string; token_configured?: boolean }>("/model-bridge/manual").then((result) => {
      if (!active || !result.can_manage) return;
      setState({ account, token: !!result.token_configured });
      setUrl(result.url || "");
    }).catch(() => { /* The rest of Technology Map remains available. */ });
    return () => { active = false; };
  }, [account]);
  if (!account || state?.account !== account) return null;
  async function connect(event: React.FormEvent) {
    event.preventDefault();
    if (busy || !url.trim()) return;
    setBusy(true); setError(""); setMessage("");
    try {
      const result = await request<{ url: string; message: string }>("/model-bridge/manual", {
        method: "PUT", body: JSON.stringify({ url: url.trim() }),
      });
      setUrl(result.url); setMessage(result.message);
    } catch (reason) { setError((reason as Error).message); }
    finally { setBusy(false); }
  }
  return <details className="mb-6 rounded-2xl border border-[var(--border-subtle)] bg-[var(--surface-card)] p-4 sm:p-5">
    <summary className="cursor-pointer text-sm font-semibold">Local model connection · paste tunnel URL</summary>
    <p className="mt-3 text-xs leading-6 text-[var(--text-secondary)]">Start <code>start-masker.bat</code> and copy the HTTPS tunnel address printed in its window. Paste it here if automatic pairing fails. Keep the BAT and computer running.</p>
    <form onSubmit={(event) => void connect(event)} className="mt-3 flex flex-wrap gap-3">
      <label className="min-w-0 flex-1 text-xs text-[var(--text-secondary)]">Cloudflare tunnel URL
        <input type="url" required value={url} onChange={(event) => setUrl(event.target.value)} disabled={busy}
          placeholder="https://your-tunnel.trycloudflare.com" autoComplete="off" spellCheck={false}
          className="mt-1 w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-sunken)] px-3 py-2.5 text-sm text-[var(--text-primary)]" />
      </label>
      <button type="submit" className={button + " self-end"} disabled={busy || !state.token || !url.trim()} aria-busy={busy}>{busy && <Spinner />}{busy ? "Checking connection…" : "Check and connect"}</button>
    </form>
    {!state.token && <p role="alert" className="mt-3 text-xs text-red-500">The server needs its saved local-bridge authentication token before pairing.</p>}
    {error && <p role="alert" className="mt-3 break-words text-xs leading-6 text-red-500">{error}</p>}
    {message && <p role="status" className="mt-3 text-xs leading-6 text-[var(--accent)]">{message}</p>}
    <p className="mt-3 text-[11px] leading-5 text-[var(--text-muted)]">A connection check uses no model credits. A URL whose DNS is broken or whose tunnel has stopped cannot connect. Only the owner or designated operator can change this shared Local model.</p>
  </details>;
}
