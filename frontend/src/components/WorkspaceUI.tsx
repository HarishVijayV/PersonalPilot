"use client";
import { useEffect, useState } from "react";
import { request } from "@/lib/api";
import Link from "next/link";

export const input =
  "w-full rounded-lg border border-[var(--border-strong)] bg-[var(--surface-card)] px-3 py-2 text-sm text-[var(--text-primary)]";
export const button =
  "rounded-xl bg-[var(--accent)] px-4 py-2.5 text-sm font-medium text-[var(--accent-text)] transition hover:bg-[var(--accent-hover)] disabled:cursor-not-allowed disabled:opacity-40";
export const secondary =
  "rounded-xl border border-[var(--border-strong)] px-3 py-2.5 text-sm transition hover:bg-[var(--surface-sunken)] disabled:cursor-not-allowed disabled:opacity-40";

export function Panel({
  title,
  children,
}: {
  title: string;
  children: React.ReactNode;
}) {
  return (
    <section className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--surface-card)] p-5">
      <h2 className="mb-4 text-base font-semibold">{title}</h2>
      {children}
    </section>
  );
}
export function Notice({ children }: { children: React.ReactNode }) {
  return (
    <div
      role="status"
      className="my-4 rounded-lg border border-teal-700/25 bg-teal-500/5 p-3 text-sm"
    >
      {children}
    </div>
  );
}
export interface ModelConfig {
  id: string;
  name: string;
  provider: string;
  model: string;
  tested_at: string | null;
  tool_test_passed: boolean;
  is_primary: boolean;
  backup_priority: number;
  last_error: string | null;
}
export function ModelSelector({
  value,
  onChange,
}: {
  value: string;
  onChange: (id: string) => void;
}) {
  const [models, setModels] = useState<ModelConfig[]>([]);
  const [preferenceKey, setPreferenceKey] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  useEffect(() => {
    let active = true;
    let revision = 0;
    const load = () => {
      const current = ++revision;
      setLoading(true);
      setError("");
      request<{ user_id: string; configurations: ModelConfig[] }>(
        "/settings/llm",
      )
        .then((r) => {
          if (!active || current !== revision) return;
          const approved = r.configurations.filter(
            (c) => c.tested_at && c.tool_test_passed,
          );
          setModels(approved);
          const key = `careerlens:model:${r.user_id}`;
          setPreferenceKey(key);
          try {
            const saved = window.localStorage.getItem(key);
            if (saved && approved.some((model) => model.id === saved))
              onChange(saved);
            else {
              window.localStorage.removeItem(key);
              onChange("");
            }
          } catch {
            /* Browser storage may be disabled. Selection still works. */
          }
        })
        .catch((e) => {
          if (active && current === revision) setError(e.message);
        })
        .finally(() => {
          if (active && current === revision) setLoading(false);
        });
    };
    load();
    window.addEventListener("careerlens:models-updated", load);
    return () => {
      active = false;
      window.removeEventListener("careerlens:models-updated", load);
    };
  }, [onChange]);
  const primary = models.find((m) => m.is_primary);
  if (error) return <p className="text-xs text-red-600">{error}</p>;
  return (
    <label className="flex w-full min-w-0 flex-col gap-1.5 text-xs font-medium text-[var(--text-secondary)] sm:w-72">
      <span className="flex items-center justify-between gap-3">
        AI model
        <Link
          href="/settings#ai-models"
          className="text-[var(--accent)] underline underline-offset-2"
        >
          Browse live models
        </Link>
      </span>
      <select
        aria-label="Tested model"
        disabled={loading || !models.length}
        value={value}
        onChange={(e) => {
          onChange(e.target.value);
          try {
            if (e.target.value)
              window.localStorage.setItem(preferenceKey, e.target.value);
            else window.localStorage.removeItem(preferenceKey);
          } catch {
            /* This preference is optional. */
          }
        }}
        className={input}
      >
        <option value="">
          {loading
            ? "Loading models…"
            : primary
              ? `Default · ${primary.model.split("/").pop()}`
              : models.length
                ? "Choose a tested model"
                : "No tested model available"}
        </option>
        {models.map((m) => (
          <option key={m.id} value={m.id}>
            {m.name} · {m.model.split("/").pop()}
          </option>
        ))}
      </select>
      {!loading && !models.length && (
        <span className="max-w-64 text-[10px] leading-4 text-[var(--text-muted)]">
          Open Connections to browse and test a provider model.
        </span>
      )}
    </label>
  );
}

export function FeedbackButtons({ traceId }: { traceId?: string }) {
  const [rated, setRated] = useState(0);
  const [comment, setComment] = useState("");
  const [error, setError] = useState("");
  if (!traceId) return null;
  async function save(rating: number) {
    try {
      await request("/feedback", {
        method: "POST",
        body: JSON.stringify({ trace_id: traceId, rating, comment }),
      });
      setRated(rating);
      setError("");
    } catch (e) {
      setError((e as Error).message);
    }
  }
  return (
    <div className="mt-4 flex flex-wrap items-center gap-2 text-xs">
      {rated === 1 || rated === -1 ? (
        <span>Feedback saved for review.</span>
      ) : (
        <>
          <button
            className={secondary}
            aria-label="Helpful answer"
            onClick={() => save(1)}
          >
            👍
          </button>
          <button
            className={secondary}
            aria-label="Unhelpful answer"
            onClick={() => setRated(-2)}
          >
            👎
          </button>
        </>
      )}
      {rated === -2 && (
        <>
          <input
            className={input + " max-w-sm"}
            aria-label="Feedback comment"
            placeholder="What should improve? Avoid private details."
            value={comment}
            onChange={(e) => setComment(e.target.value)}
          />
          <button className={button} onClick={() => save(-1)}>
            Save feedback
          </button>
        </>
      )}
      {error && <span>{error}</span>}
    </div>
  );
}
