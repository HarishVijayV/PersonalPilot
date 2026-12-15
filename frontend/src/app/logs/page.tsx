"use client";
import { useEffect, useState } from "react";
import AppShell from "@/components/AppShell";
import { Notice, secondary } from "@/components/WorkspaceUI";
import { request } from "@/lib/api";
interface Trace {
  id: string;
  agent: string;
  question: string;
  answer: string;
  tools: unknown[];
  status: string;
  model: string | null;
  elapsed_ms: number;
  created_at: string;
}
export default function LogsPage() {
  const [traces, setTraces] = useState<Trace[]>([]),
    [message, setMessage] = useState("");
  async function load() {
    try {
      setTraces(await request<Trace[]>("/logs"));
    } catch (e) {
      setMessage((e as Error).message);
    }
  }
  useEffect(() => {
    request<Trace[]>("/logs")
      .then(setTraces)
      .catch((e) => setMessage(e.message));
  }, []);
  return (
    <AppShell>
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-semibold">Activity</h1>
          <p className="mt-1 text-sm text-[var(--text-muted)]">
            Review your assistant runs, answers and feedback.
          </p>
        </div>
        <button className={secondary} onClick={load}>
          Refresh
        </button>
      </div>
      {message && <Notice>{message}</Notice>}
      <div className="mt-6 space-y-4">
        {!traces.length && (
          <Notice>Your assistant activity will appear here.</Notice>
        )}
        {traces.map((t) => (
          <details
            key={t.id}
            className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--surface-card)] p-5"
          >
            <summary className="cursor-pointer text-sm">
              <span
                className={
                  t.status === "completed" ? "text-teal-700" : "text-red-600"
                }
              >
                {t.status}
              </span>{" "}
              · {t.agent} · {(t.elapsed_ms / 1000).toFixed(1)}s ·{" "}
              {t.model || "No model response"}
              <span className="ml-3 text-xs text-[var(--text-muted)]">
                {new Date(t.created_at).toLocaleString()}
              </span>
            </summary>
            <p className="mt-4 whitespace-pre-wrap text-sm font-medium">
              {t.question}
            </p>
            <p className="mt-3 whitespace-pre-wrap text-sm">{t.answer}</p>
            <pre className="mt-3 overflow-auto whitespace-pre-wrap rounded-lg bg-[var(--surface-sunken)] p-3 text-xs">
              {JSON.stringify(t.tools, null, 2)}
            </pre>
          </details>
        ))}
      </div>
    </AppShell>
  );
}
