"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import AppShell from "@/components/AppShell";
import PrivacyJourney, { WorkflowTrace } from "@/components/PrivacyJourney";
import {
  Panel,
  Notice,
  ModelSelector,
  FeedbackButtons,
  input,
  button,
  secondary,
} from "@/components/WorkspaceUI";
import { request, api } from "@/lib/api";

interface Preview {
  preview_id?: string;
  provider: string;
  candidate: string;
  valid: boolean;
  masked_text: string;
  aliases: number;
  message: string;
  mapping?: Record<string, string>;
}
const examples = [
  {
    label: "Contact check",
    text: "Check the contact details for Maya Patel at maya@example.com.",
  },
  {
    label: "Follow-up draft",
    text: "Draft a short follow-up email to Maya Patel at maya@example.com. Check the contact format first.",
  },
  {
    label: "Internal handover",
    text: "Maya Patel uses internal host ops-db-01.internal at 10.20.30.40. Summarize this handover record.",
  },
];
export default function PrivacyPage() {
  const [view, setView] = useState<"try" | "flow">("try");
  const [text, setText] = useState(examples[0].text),
    [names, setNames] = useState("");
  const [identity, setIdentity] = useState<{
      name: string;
      email: string;
    } | null>(null),
    [isOwner, setIsOwner] = useState(false);
  const [status, setStatus] = useState<{
    state: string;
    provider?: string;
    message?: string;
  } | null>(null);
  const [preview, setPreview] = useState<Preview | null>(null),
    [previewSource, setPreviewSource] = useState("");
  const [reviewed, setReviewed] = useState(false),
    [busy, setBusy] = useState<"mask" | "laptop" | "ask" | null>(null);
  const [elapsed, setElapsed] = useState(0),
    [message, setMessage] = useState("");
  const [model, setModel] = useState(""),
    [trace, setTrace] = useState<WorkflowTrace | null>(null);
  useEffect(() => {
    Promise.all([api.me(), api.getProfile()])
      .then(([user, profile]) => {
        setIsOwner(user.role === "superadmin");
        if (profile.full_name)
          setIdentity({ name: profile.full_name, email: user.email });
      })
      .catch(() => {});
    request<NonNullable<typeof status>>("/privacy/status")
      .then(setStatus)
      .catch(() => {});
  }, []);
  useEffect(() => {
    if (!busy) return;
    const timer = setInterval(() => setElapsed((value) => value + 1), 1000);
    return () => clearInterval(timer);
  }, [busy]);
  const signature = JSON.stringify([text, names]);
  const current = !!preview?.valid && previewSource === signature;
  function loadText(value: string) {
    setText(value);
    setNames("");
    setReviewed(false);
    setPreview(null);
    setTrace(null);
    setMessage("");
  }
  async function mask(testLaptop = false) {
    const knownNames = names
      .split(",")
      .map((value) => value.trim())
      .filter(Boolean);
    if (
      knownNames.some(
        (name) => !text.toLowerCase().includes(name.toLowerCase()),
      )
    ) {
      setMessage(
        "Use only names present in the text, or leave the optional hints empty.",
      );
      return;
    }
    setBusy(testLaptop ? "laptop" : "mask");
    setElapsed(0);
    setMessage("");
    setPreview(null);
    setTrace(null);
    setReviewed(false);
    const source = signature;
    try {
      const result = await request<Preview>("/privacy/preview", {
        method: "POST",
        signal: AbortSignal.timeout(270000),
        body: JSON.stringify({
          text,
          known_names: knownNames,
          test_laptop: testLaptop,
        }),
      });
      setPreview(result);
      setPreviewSource(source);
      if (!result.valid) setMessage(result.message);
    } catch (error) {
      setMessage(
        (error as Error).name === "TimeoutError"
          ? "The masker timed out. Try again, or start start-careerlens.bat for your laptop fallback."
          : (error as Error).message,
      );
    } finally {
      setBusy(null);
      void request<NonNullable<typeof status>>("/privacy/status", {
        signal: AbortSignal.timeout(10000),
      })
        .then(setStatus)
        .catch(() => {});
    }
  }
  async function ask() {
    if (!current || !reviewed || !preview?.preview_id) return;
    setBusy("ask");
    setElapsed(0);
    setMessage("");
    try {
      setTrace(
        await request<WorkflowTrace>("/privacy/workflow", {
          method: "POST",
          signal: AbortSignal.timeout(270000),
          body: JSON.stringify({
            preview_id: preview.preview_id,
            reviewed: true,
            model_id: model || null,
          }),
        }),
      );
    } catch (error) {
      setMessage((error as Error).message);
    } finally {
      setBusy(null);
    }
  }
  return (
    <AppShell>
      <div className="flex flex-wrap items-start justify-between gap-5">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[.18em] text-[var(--accent)]">
            Privacy lab
          </p>
          <h1 className="mt-2 text-3xl font-semibold tracking-tight">
            Try AI with less exposure.
          </h1>
          <p className="mt-2 max-w-2xl text-sm leading-6 text-[var(--text-secondary)]">
            Mask your text with the fine-tuned Qwen model. Review it, then let
            the assistant work with the labels.
          </p>
        </div>
        <ModelSelector value={model} onChange={setModel} />
      </div>
      <nav
        aria-label="Privacy lab sections"
        className="my-6 inline-flex gap-1 rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-card)] p-1"
      >
        {(
          [
            ["try", "Try it"],
            ["flow", "See the flow"],
          ] as const
        ).map(([id, label]) => (
          <button
            key={id}
            aria-pressed={view === id}
            className={`rounded-lg px-5 py-2 text-sm font-medium transition ${view === id ? "bg-[var(--accent)] text-[var(--accent-text)]" : "text-[var(--text-secondary)] hover:bg-[var(--surface-sunken)]"}`}
            onClick={() => setView(id)}
          >
            {label}
          </button>
        ))}
      </nav>
      {view === "flow" ? (
        <Panel title="Input → fine-tuned masker → LLM → Python → result">
          <PrivacyJourney
            key={trace?.trace_id || "illustration"}
            trace={trace || undefined}
          />
          <details className="mt-6 border-t border-[var(--border-subtle)] pt-4 text-sm">
            <summary className="cursor-pointer font-medium">
              Where could this help?
            </summary>
            <p className="mt-3 max-w-3xl leading-6 text-[var(--text-secondary)]">
              A privacy or security team can prepare internal handover notes,
              validation reports and documentation while reducing sensitive
              context sent to an external LLM. This lab demonstrates a real
              contact-format check. Company-specific policy and system
              validations would need their own approved tools. Masking can miss
              entities, so source alignment and human review are both required.
            </p>
          </details>
        </Panel>
      ) : (
        <>
          <div className="grid gap-5 lg:grid-cols-2">
            <Panel title="1. Your text">
              <div className="mb-4 flex flex-wrap gap-2">
                {examples.map((example) => (
                  <button
                    disabled={busy !== null}
                    key={example.label}
                    className={secondary + " !px-3 !py-1.5 !text-xs"}
                    onClick={() => loadText(example.text)}
                  >
                    {example.label}
                  </button>
                ))}
              </div>
              <textarea
                aria-label="Text to mask"
                disabled={busy !== null}
                className={
                  input + " min-h-48 resize-y !p-4 !text-base !leading-7"
                }
                rows={7}
                maxLength={1800}
                value={text}
                onChange={(event) => {
                  setText(event.target.value);
                  setReviewed(false);
                }}
              />
              <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
                {identity ? (
                  <button
                    disabled={busy !== null}
                    className="text-sm font-medium text-[var(--accent)] underline-offset-4 hover:underline"
                    onClick={() =>
                      loadText(
                        `My name is ${identity.name}. My email is ${identity.email}. Check these contact details.`,
                      )
                    }
                  >
                    Use my saved profile ↗
                  </button>
                ) : (
                  <Link
                    href="/profile"
                    className="text-sm text-[var(--accent)] underline-offset-4 hover:underline"
                  >
                    Add your name in Profile ↗
                  </Link>
                )}
                <span className="text-xs tabular-nums text-[var(--text-muted)]">
                  {text.length} / 1,800
                </span>
              </div>
              <button
                disabled={busy !== null || !text.trim()}
                className={button + " mt-5"}
                onClick={() => mask()}
              >
                {busy === "mask" ? "Masking your text…" : "Mask text"}
              </button>
              <p className="mt-3 text-xs leading-5 text-[var(--text-muted)]">
                Qwen3.5-4B · fine-tuned masking model. This step does not send
                your text to the reasoning LLM.
              </p>
              <details className="mt-5 border-t border-[var(--border-subtle)] pt-4 text-xs">
                <summary className="cursor-pointer text-[var(--text-secondary)]">
                  Optional controls & connection details
                </summary>
                <label className="mt-4 block">
                  Name hints, separated by commas
                  <input
                    className={input + " mt-2"}
                    placeholder="Optional: Maya Patel"
                    value={names}
                    disabled={busy !== null}
                    onChange={(event) => {
                      setNames(event.target.value);
                      setReviewed(false);
                    }}
                  />
                </label>
                <p className="mt-2 leading-5 text-[var(--text-muted)]">
                  Your saved profile name and recognized contact formats add
                  Python coverage. Empty hints keep this preview focused on
                  model detection plus those known-contact checks.
                </p>
                <p className="mt-3 leading-5">
                  Last completed check: {status?.state || "unknown"}
                  {status?.provider && ` · ${status.provider}`}.{" "}
                  {status?.message} Cold starts or fallback can take several
                  minutes.
                </p>
                {isOwner && (
                  <button
                    disabled={busy !== null}
                    className={secondary + " mt-3"}
                    onClick={() => mask(true)}
                  >
                    {busy === "laptop"
                      ? "Testing laptop…"
                      : "Test laptop directly"}
                  </button>
                )}
              </details>
            </Panel>
            <Panel title="2. Review what the LLM would see">
              <div className="min-h-48 rounded-xl border border-dashed border-[var(--border-strong)] bg-[var(--surface-page)] p-4">
                {preview?.valid ? (
                  <pre className="whitespace-pre-wrap break-words font-sans text-base leading-7">
                    {preview.masked_text}
                  </pre>
                ) : (
                  <p className="text-sm leading-7 text-[var(--text-muted)]">
                    Your masked output will appear here. The private
                    label-to-original map stays separately with Python.
                  </p>
                )}
              </div>
              {preview?.valid && (
                <>
                  <p className="mt-3 text-xs text-[var(--text-secondary)]">
                    {preview.aliases} labels · {preview.provider} · exact source
                    alignment passed
                  </p>
                  <label className="mt-5 flex items-start gap-3 text-sm leading-6">
                    <input
                      type="checkbox"
                      disabled={!current || busy !== null}
                      checked={reviewed}
                      onChange={(event) => setReviewed(event.target.checked)}
                      className="mt-1.5 accent-teal-700"
                    />
                    I checked this text for private details the model may have
                    missed.
                  </label>
                  {!current && (
                    <p className="mt-2 text-xs text-amber-700">
                      Your input changed. Mask it again before continuing.
                    </p>
                  )}
                </>
              )}
              <button
                disabled={!current || !reviewed || busy !== null}
                className={button + " mt-5"}
                onClick={ask}
              >
                {busy === "ask"
                  ? "Working with masked text…"
                  : "Ask the selected LLM"}
              </button>
              <p className="mt-3 text-xs leading-5 text-[var(--text-muted)]">
                An approved contact check can use aliases. Python resolves the
                real values for that function, then re-masks its result. Nothing
                is emailed.
              </p>
              {preview && (
                <details className="mt-5 border-t border-[var(--border-subtle)] pt-4 text-xs">
                  <summary className="cursor-pointer">
                    Inspect model output & private mapping
                  </summary>
                  <p className="mt-3 font-medium">Raw model proposal</p>
                  <pre className="mt-2 whitespace-pre-wrap break-words rounded-xl bg-[var(--surface-sunken)] p-3">
                    {preview.candidate}
                  </pre>
                  {preview.mapping && (
                    <>
                      <p className="mt-4 font-medium">
                        Private mapping · encrypted in the database for 20
                        minutes
                      </p>
                      <pre className="mt-2 whitespace-pre-wrap break-words rounded-xl bg-[var(--surface-sunken)] p-3">
                        {JSON.stringify(preview.mapping, null, 2)}
                      </pre>
                    </>
                  )}
                </details>
              )}
            </Panel>
          </div>
          {busy && (
            <Notice>
              {busy === "ask"
                ? "The reasoning LLM is working with the reviewed masked text."
                : "Waiting for the masking model. Cold starts and fallback may take several minutes."}{" "}
              {elapsed}s elapsed.
            </Notice>
          )}
          {message && <Notice>{message}</Notice>}
          {trace && (
            <div className="mt-6">
              <Panel title="Your restored answer">
                <p className="whitespace-pre-wrap text-sm leading-7">
                  {trace.answer}
                </p>
                <div className="mt-5 flex flex-wrap items-center gap-3">
                  <button className={secondary} onClick={() => setView("flow")}>
                    Replay this request’s flow ↗
                  </button>
                  <span className="text-xs text-[var(--text-muted)]">
                    {trace.model} · {trace.tool_calls.length} approved tool
                    calls
                  </span>
                </div>
                <details className="mt-5 text-xs">
                  <summary className="cursor-pointer">
                    Inspect masked answer and tool calls
                  </summary>
                  <pre className="mt-3 whitespace-pre-wrap break-words rounded-xl bg-[var(--surface-sunken)] p-4">
                    {JSON.stringify(
                      {
                        masked_answer: trace.masked_answer,
                        tool_calls: trace.tool_calls,
                      },
                      null,
                      2,
                    )}
                  </pre>
                </details>
                <FeedbackButtons traceId={trace.trace_id} />
              </Panel>
            </div>
          )}
        </>
      )}
    </AppShell>
  );
}
