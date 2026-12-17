"use client";
import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { RESUME_WORKSPACE_ENABLED } from "@/lib/features";
import dynamic from "next/dynamic";
const DashboardInsights = dynamic(
  () => import("@/components/DashboardInsights"),
  {
    loading: () => (
      <p className="py-6 text-sm text-[var(--text-muted)]">Loading insights…</p>
    ),
  },
);
import AppShell from "@/components/AppShell";
import Icon from "@/components/Icon";
import { button, secondary } from "@/components/WorkspaceUI";
import { request } from "@/lib/api";

interface Snapshot {
  name: string | null;
  applications: number;
  documents: number;
  awaiting_review: number;
  jobs: number;
  has_resume: boolean;
  activity: { date: string; count: number }[];
}
export default function DashboardPage() {
  const [insights, setInsights] = useState(false);
  useEffect(() => {
    void Promise.resolve().then(() => {
      if (new URLSearchParams(window.location.search).get("insights") === "1")
        setInsights(true);
    });
  }, []);
  const [data, setData] = useState<Snapshot | null>(null),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(true);
  const load = useCallback(async () => {
    setBusy(true);
    setError("");
    try {
      setData(await request<Snapshot>("/workspace/summary"));
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }, []);
  useEffect(() => {
    void Promise.resolve().then(load);
  }, [load]);
  const name = data?.name?.trim().split(/\s+/)[0];
  const total = data?.activity.reduce((sum, day) => sum + day.count, 0) || 0;
  return (
    <AppShell>
      <div className="mb-8 flex flex-wrap items-end justify-between gap-5">
        <div>
          <p className="mb-2 text-xs font-medium uppercase tracking-[.16em] text-[var(--text-muted)]">
            Your overview
          </p>
          <h1 className="text-3xl font-semibold tracking-tight">
            {name ? `Welcome back, ${name}` : "Make room for your next step."}
          </h1>
          <p className="mt-2 text-sm text-[var(--text-secondary)]">
            Your documents, job search and next steps, together.
          </p>
        </div>
        <Link
          href="/copilot"
          className={button + " inline-flex items-center gap-2"}
        >
          <Icon name="plus" size={17} />
          New conversation
        </Link>
      </div>
      {error && (
        <div
          role="alert"
          className="mb-6 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-amber-600/30 bg-amber-500/5 p-4"
        >
          <div>
            <p className="text-sm font-medium">Your overview couldn’t load</p>
            <p className="mt-1 text-xs text-[var(--text-secondary)]">{error}</p>
          </div>
          <button
            className={secondary}
            disabled={busy}
            onClick={() => void load()}
          >
            Retry overview
          </button>
        </div>
      )}
      <div className="grid gap-4 sm:grid-cols-3">
        {[
          {
            label: "Applications tracked",
            value: data?.applications,
            href: "/applications",
            icon: "tracker",
            note: "Your application history",
          },
          {
            label: "Searchable documents",
            value: data?.documents,
            href: "/documents",
            icon: "file",
            note: "Ready for document questions",
          },
          {
            label: "Job postings",
            value: data?.jobs,
            href: "/jobs",
            icon: "briefcase",
            note: "Available in the public feed cache",
          },
        ].map((item) => (
          <Link
            key={item.href}
            href={item.href}
            className="group rounded-2xl border border-[var(--border-subtle)] bg-[var(--surface-card)] p-5 transition hover:border-[var(--border-strong)]"
          >
            <div className="flex items-center justify-between">
              <p className="text-sm text-[var(--text-secondary)]">
                {item.label}
              </p>
              <span className="rounded-xl bg-[var(--surface-sunken)] p-2 text-[var(--accent)]">
                <Icon name={item.icon} size={18} />
              </span>
            </div>
            <p className="my-3 text-3xl font-semibold tracking-tight tabular-nums">
              {item.value == null ? "—" : item.value.toLocaleString()}
            </p>
            <p className="text-xs text-[var(--text-muted)]">{item.note}</p>
          </Link>
        ))}
      </div>
      <div className="mt-6 grid gap-5 xl:grid-cols-[1.25fr_1fr]">
        <section className="min-w-0 rounded-2xl border border-[var(--border-subtle)] bg-[var(--surface-card)] p-6">
          <div className="mb-6 flex items-center justify-between">
            <div>
              <h2 className="font-semibold">Workspace activity</h2>
              <p className="mt-1 text-xs text-[var(--text-muted)]">
                Conversations, document uploads and tracker updates · UTC
              </p>
            </div>
            <Link href="/logs" className="text-xs text-[var(--accent)]">
              View activity ↗
            </Link>
          </div>
          <div className="overflow-x-auto py-1">
            <div
              role="img"
              aria-label={`${total} workspace actions across the last 26 weeks`}
              className="activity-grid"
            >
              {(
                data?.activity ||
                Array.from({ length: 182 }, () => ({ date: "", count: 0 }))
              ).map((day, i) => (
                <span
                  key={day.date || i}
                  title={
                    day.date
                      ? `${day.date}: ${day.count} action${day.count === 1 ? "" : "s"}`
                      : "Loading activity"
                  }
                  className={`activity-cell level-${day.count === 0 ? 0 : day.count < 3 ? 1 : day.count < 6 ? 2 : 3}`}
                />
              ))}
            </div>
          </div>
          <div className="mt-4 flex flex-wrap items-center justify-between gap-3 text-xs text-[var(--text-muted)]">
            <span>
              {data
                ? `${total} action${total === 1 ? "" : "s"} in the last 26 weeks`
                : busy
                  ? "Loading your activity…"
                  : "Activity unavailable"}
            </span>
            <div className="flex items-center gap-1.5">
              <span className="mr-1">Less</span>
              {[0, 1, 2, 3].map((level) => (
                <span key={level} className={`activity-cell level-${level}`} />
              ))}
              <span className="ml-1">More</span>
            </div>
          </div>
        </section>
        <section className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--surface-card)] p-6">
          <h2 className="mb-3 font-semibold">Pick up where you left off</h2>
          {[
            {
              href: "/documents",
              icon: "file",
              title: data?.awaiting_review
                ? `Review ${data.awaiting_review} document${data.awaiting_review === 1 ? "" : "s"}`
                : "Bring your documents",
              text: data?.awaiting_review
                ? "Approve sensitive details before using AI"
                : "Upload files or import from Google Drive",
            },
            {
              href: RESUME_WORKSPACE_ENABLED ? "/resume" : "/profile",
              icon: "user",
              title: !RESUME_WORKSPACE_ENABLED ? "Review your profile" : data?.has_resume
                ? "Refine your resume"
                : "Add your resume",
              text: RESUME_WORKSPACE_ENABLED ? "Keep versions and prepare a tailored draft" : "Manage three resumes and choose your Current resume",
            },
            {
              href: "/applications",
              icon: "link",
              title: "Track your applications",
              text: "Add applications and update their progress",
            },
          ].map((item) => (
            <Link
              key={item.href}
              href={item.href}
              className="-mx-2 flex items-center gap-3 rounded-xl px-2 py-3 hover:bg-[var(--surface-sunken)]"
            >
              <span className="rounded-xl border border-[var(--border-subtle)] p-2 text-[var(--text-secondary)]">
                <Icon name={item.icon} size={18} />
              </span>
              <span className="flex-1">
                <span className="block text-sm font-medium">{item.title}</span>
                <span className="mt-1 block text-xs text-[var(--text-muted)]">
                  {item.text}
                </span>
              </span>
              <Icon name="chevron" size={15} />
            </Link>
          ))}
        </section>
      </div>
      <section className="mt-6 flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-[var(--border-subtle)] bg-[var(--surface-card)] p-6">
        <div className="flex items-center gap-4">
          <span className="rounded-2xl bg-teal-500/10 p-3 text-[var(--accent)]">
            <Icon name="shield" size={24} />
          </span>
          <div>
            <h2 className="text-sm font-semibold">
              See what the AI actually sees
            </h2>
            <p className="mt-1 text-xs leading-5 text-[var(--text-secondary)]">
              Try masking, inspect label-only tool calls and watch Python
              restore the result.
            </p>
          </div>
        </div>
        <Link
          href="/privacy"
          className={secondary + " inline-flex items-center gap-2"}
        >
          Open privacy lab
          <Icon name="arrow" size={15} />
        </Link>
      </section>
      <section
        id="insights"
        className="mt-8 scroll-mt-6 border-t border-[var(--border-subtle)] pt-6"
      >
        <button
          className={secondary}
          aria-expanded={insights}
          onClick={() => setInsights(!insights)}
        >
          {insights ? "Hide insights −" : "More insights +"}
        </button>
        {insights && (
          <div className="mt-6">
            <DashboardInsights />
          </div>
        )}
      </section>
    </AppShell>
  );
}
