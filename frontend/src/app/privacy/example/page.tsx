"use client";
import Link from "next/link";
import AppShell from "@/components/AppShell";
import PrivacyJourney from "@/components/PrivacyJourney";

export default function PrivacyExamplePage() {
  return (
    <AppShell>
      <div className="mx-auto w-full max-w-4xl">
        <div className="mb-6 flex flex-wrap items-start justify-between gap-4">
          <div>
            <h1 className="text-xl font-semibold tracking-tight">Privacy flow example</h1>
            <p className="mt-2 max-w-2xl text-sm leading-6 text-[var(--text-secondary)]">
              Synthetic contact data illustrates masking, the private mapping,
              alias-only tool calls and Python restoration. Playback uses no model
              credits and performs no tool actions.
            </p>
          </div>
          <Link
            href="/privacy"
            className="rounded-xl border border-[var(--border-subtle)] px-4 py-2.5 text-sm hover:bg-[var(--surface-sunken)]"
          >
            ← Return to my run
          </Link>
        </div>
        <div className="mb-5 rounded-xl bg-[var(--surface-sunken)] px-4 py-3 text-xs leading-6 text-[var(--text-secondary)]">
          A run you started continues while you visit this page. Return using the
          link above to see its progress or result. Keep this browser tab open;
          a full reload can lose in-flight UI state.
        </div>
        <PrivacyJourney compact loop />
      </div>
    </AppShell>
  );
}
