"use client";
import { useEffect, useState } from "react";
import { request } from "@/lib/api";
import Link from "next/link";
import Icon from "./Icon";

export function modelLabel(model?: string) {
  if (!model) return "AI model";
  return model
    .split("/")
    .pop()!
    .split(/[-_]/)
    .map((word) =>
      /^(llama|qwen|gpt|ai)$/i.test(word)
        ? word.toUpperCase()
        : word.charAt(0).toUpperCase() + word.slice(1),
    )
    .join(" ");
}

export const input =
  "w-full rounded-lg border border-[var(--border-strong)] bg-[var(--surface-card)] px-3 py-2 text-sm text-[var(--text-primary)]";
export const button =
  "rounded-xl bg-[var(--accent)] px-4 py-2.5 text-sm font-medium text-[var(--accent-text)] transition hover:bg-[var(--accent-hover)] disabled:cursor-not-allowed disabled:opacity-40";
export const secondary =
  "rounded-xl border border-[var(--border-strong)] px-3 py-2.5 text-sm transition hover:bg-[var(--surface-sunken)] disabled:cursor-not-allowed disabled:opacity-40";

export function Spinner() {
  return <span aria-hidden="true" className="mr-2 inline-block h-3.5 w-3.5 shrink-0 rounded-full border-2 border-current border-t-transparent align-[-2px] motion-safe:animate-spin" />;
}

export function LoadingIndicator({ label = "Working…" }: { label?: string }) {
  return <p role="status" className="my-3 flex items-center text-xs text-[var(--accent)]"><Spinner />{label}</p>;
}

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
export function ModelBadge() {
  const [name, setName] = useState("AI model");
  useEffect(() => {
    const load = () =>
      request<{
        selected_config_id: string | null;
        configurations: ModelConfig[];
      }>("/settings/llm")
        .then((data) => {
          const chosen =
            data.configurations.find(
              (row) => row.id === data.selected_config_id,
            ) || data.configurations.find((row) => row.is_primary);
          setName(chosen?.name || "Choose AI model");
        })
        .catch(() => setName("AI model settings"));
    void load();
    window.addEventListener("careerlens:models-updated", load);
    return () => window.removeEventListener("careerlens:models-updated", load);
  }, []);
  return (
    <Link
      href="/settings#ai-models"
      className="max-w-64 self-start truncate rounded-full border border-[var(--border-subtle)] px-3 py-1.5 text-xs text-[var(--text-secondary)]"
      title="Change model in Integrations"
    >
      {name} ↗
    </Link>
  );
}

export function FilePicker({
  onChoose,
  disabled,
  busy = false,
  accept,
  label = "Choose file",
}: {
  onChoose: (file: File) => void;
  disabled?: boolean;
  busy?: boolean;
  accept?: string;
  label?: string;
}) {
  const [filename, setFilename] = useState("");
  return (
    <label
      aria-busy={busy}
      className={`inline-flex max-w-full cursor-pointer items-center gap-3 rounded-xl border border-[var(--border-strong)] px-3 py-2.5 text-sm ${disabled || busy ? "pointer-events-none opacity-40" : "hover:bg-[var(--surface-sunken)]"}`}
    >
      {busy ? <Spinner /> : <span aria-hidden="true">▤</span>}
      <span className="shrink-0 font-medium">{label}</span>
      <span className="max-w-64 truncate text-xs text-[var(--text-muted)]">
        {filename}
      </span>
      <input
        type="file"
        className="sr-only"
        disabled={disabled || busy}
        accept={accept}
        onChange={(event) => {
          const file = event.target.files?.[0];
          if (file) {
            setFilename(file.name);
            onChoose(file);
          }
          event.target.value = "";
        }}
      />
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
    <div className="mt-3 flex flex-wrap items-center gap-1 text-xs text-[var(--text-muted)]">
      {rated === 1 || rated === -1 ? (
        <span>Feedback saved for review.</span>
      ) : (
        <>
          <button
            className="rounded-lg p-2 transition hover:bg-[var(--surface-sunken)] hover:text-[var(--text-primary)]"
            aria-label="Helpful answer"
            title="Helpful"
            onClick={() => save(1)}
          >
            <Icon name="thumb-up" size={16} />
          </button>
          <button
            className="rounded-lg p-2 transition hover:bg-[var(--surface-sunken)] hover:text-[var(--text-primary)]"
            aria-label="Unhelpful answer"
            title="Not helpful"
            onClick={() => setRated(-2)}
          >
            <Icon name="thumb-down" size={16} />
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
