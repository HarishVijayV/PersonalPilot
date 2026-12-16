"use client";
import Link from "next/link";
import AppShell from "@/components/AppShell";
import PrivacyJourney, { WorkflowReplay } from "@/components/PrivacyJourney";
import { useWorkspaceState } from "@/lib/useWorkspaceState";

export default function PrivacyExamplePage() {
  const [replay, setReplay] = useWorkspaceState<WorkflowReplay | null>("private", "flowReplay", null);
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
        <PrivacyJourney key={replay?.trace.trace_id || "example"} trace={replay?.trace} archivedUntil={replay?.archivedUntil} loop={!replay} />
      </div>
    </AppShell>
  );
}
