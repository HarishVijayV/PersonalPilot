"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import { request } from "@/lib/api";
import { getServerSessionSnapshot, getSessionSnapshot, subscribeSession } from "@/lib/session";

type Mode = "single" | "specialists";
export default function AgentFlowControl() {
  const session = useSyncExternalStore(subscribeSession, getSessionSnapshot, getServerSessionSnapshot);
  const account = session.user?.id;
  const [selection, setSelection] = useState<{ account: string; mode: Mode } | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    if (!account) return;
    let active = true;
    void request<{ mode: Mode }>("/agents/flow").then((data) => {
      if (active) setSelection({ account, mode: data.mode });
    }).catch((reason) => { if (active) setError((reason as Error).message); });
    return () => { active = false; };
  }, [account]);
  const mode = selection?.account === account ? selection?.mode : undefined;
  async function change(next: Mode) {
    if (!account || saving || !mode || next === mode) return;
    setSaving(true);
    setError("");
    try {
      const data = await request<{ mode: Mode }>("/agents/flow", { method: "PUT", body: JSON.stringify({ mode: next }) });
      setSelection({ account, mode: data.mode });
    } catch (reason) { setError((reason as Error).message); }
    finally { setSaving(false); }
  }
  return <section className="mt-8 rounded-2xl border border-[var(--border-subtle)] bg-[var(--surface-card)] p-4 sm:p-6" aria-labelledby="agent-flow-title">
    <div className="flex flex-wrap items-center justify-between gap-4">
      <div><h2 id="agent-flow-title" className="text-sm font-semibold">Assistant execution</h2><p className="mt-2 text-xs text-[var(--text-secondary)]">Your account · Assistant and Privacy Lab · applies to the next message</p></div>
      <div role="group" aria-label="Agent flow mode" className="flex rounded-xl bg-[var(--surface-sunken)] p-1">
        {([['single', 'Single flow'], ['specialists', 'Agentic flow']] as const).map(([value, title]) => <button key={value} type="button" aria-pressed={mode === value} disabled={!mode || saving} onClick={() => void change(value)} className={`rounded-lg px-4 py-2 text-xs transition-colors disabled:opacity-50 ${mode === value ? "bg-[var(--surface-card)] font-semibold text-[var(--accent)] shadow-sm" : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"}`}>{title}</button>)}
      </div>
    </div>
    <p role="status" className="mt-4 text-xs leading-6 text-[var(--text-secondary)]">{saving ? "Saving your choice…" : !mode ? "Loading your choice…" : mode === 'specialists' ? "Message → coordinator → relevant specialist → Python tools → specialist report → coordinator reply." : "Message → one planner → permitted Python tools → reply. This is the default and usually needs fewer model calls."}</p>
    {mode === 'specialists' && <div className="mt-3 flex flex-wrap gap-2 text-[11px]">{['GitHub', 'Drive, Docs & Sheets', 'Gmail & Contacts', 'Calendar'].map((name) => <span key={name} className="rounded-lg border border-[var(--border-subtle)] px-2.5 py-1.5">{name}</span>)}</div>}
    <p className="mt-3 text-[11px] leading-6 text-[var(--text-muted)]">Only connected, permitted tools are assigned. Agentic flow shares a limit of 8 model turns and 12 tool/delegation calls; it can cost more and take longer. Single flow allows 5 model turns. Resume stays single-flow. Privacy Lab adds masking and remapping in either mode; approval rules stay the same.</p>
    {error && <p role="alert" className="mt-2 text-xs text-red-500">{error}</p>}
  </section>;
}
