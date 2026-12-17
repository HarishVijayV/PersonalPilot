"use client";
import Link from "next/link";
import AppShell from "@/components/AppShell";
import PrivacyJourney, { WorkflowReplay } from "@/components/PrivacyJourney";
import { useWorkspaceState } from "@/lib/useWorkspaceState";
import { useEffect, useState, useSyncExternalStore } from "react";
import { request } from "@/lib/api";
import type { WorkflowTrace } from "@/components/PrivacyJourney";
import { getSessionSnapshot, getServerSessionSnapshot, subscribeSession } from "@/lib/session";

export default function PrivacyExamplePage() {
  const [replay, setReplay] = useWorkspaceState<WorkflowReplay | null>("private", "flowReplay", null);
  const userId = useSyncExternalStore(subscribeSession, getSessionSnapshot, getServerSessionSnapshot).user?.id;
  const [loading, setLoading] = useState(false), [error, setError] = useState("");
  useEffect(() => {
    if (!userId) return;
    const params = new URLSearchParams(window.location.search), saved = params.get("saved"), live = params.get("live"), turn = params.get("turn");
    if (!saved && !live) return;
    let active = true;
    void Promise.resolve().then(async () => {
      setLoading(true);
      try {
        let trace: WorkflowTrace | undefined;
        if (saved) {
          const data = await request<{ content: { exchanges: { journey?: WorkflowTrace }[] } }>(`/demos/${encodeURIComponent(saved)}`);
          trace = data.content.exchanges.map((item) => item.journey).find((item) => item?.trace_id === turn);
        } else {
          try {
            const data = await request<{ exchanges: { journey?: WorkflowTrace }[] }>(`/privacy/replays/${encodeURIComponent(live!)}`);
            trace = data.exchanges.map((item) => item.journey).find((item) => item?.trace_id === turn);
          } catch {
            const data = await request<{ exchanges: { private_trace?: WorkflowTrace }[] }>(`/conversations/${encodeURIComponent(live!)}`);
            trace = data.exchanges.map((item) => item.private_trace).find((item) => item?.trace_id === turn);
          }
        }
        if (!trace) throw new Error("That flow is no longer in this chat’s retained history.");
        if (active) setReplay({ trace });
      } catch (failure) { if (active) setError((failure as Error).message); }
      finally { if (active) setLoading(false); }
    });
    return () => { active = false; };
  }, [userId, setReplay]);
  return (
    <AppShell>
      <div className="mx-auto w-full max-w-6xl">
        <div className="mb-5 flex flex-wrap items-start justify-between gap-4">
          <div>
            <h1 className="text-xl font-semibold tracking-tight">{replay ? "Your privacy flow" : "Privacy flow example"}</h1>
            <p className="mt-2 max-w-2xl text-sm leading-6 text-[var(--text-secondary)]">
              {replay ? "Your completed run: masking → reasoning → Python restoration." : "Follow the flow: masking → reasoning → Python restoration."}
              {" "}No model credits or tool actions.
            </p>
            <p className="mt-2 text-xs leading-5 text-[var(--text-muted)]">Your chat keeps running while you’re here. Return without refreshing to see its result.</p>
          </div>
          <Link
            href="/privacy"
            className="rounded-xl border border-[var(--border-subtle)] px-4 py-2.5 text-sm hover:bg-[var(--surface-sunken)]"
          >
            ← Return to my run
          </Link>
        </div>
        {replay && <button type="button" onClick={() => setReplay(null)} className="mb-4 text-xs text-[var(--accent)] underline underline-offset-2">Show the synthetic example instead</button>}
        {loading ? <p role="status">Opening your recorded flow…</p> : error ? <p role="alert" className="text-sm text-amber-700 dark:text-amber-300">{error}</p> : <PrivacyJourney key={replay?.trace.trace_id || "example"} trace={replay?.trace} archivedUntil={replay?.archivedUntil} loop={!replay} />}
      </div>
    </AppShell>
  );
}
