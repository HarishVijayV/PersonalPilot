"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import ReactMarkdown from "react-markdown";
import AppShell from "@/components/AppShell";
import AvailableTools from "@/components/AvailableTools";
import { useConfirmDialog } from "@/components/ConfirmDialog";
import {
  Notice,
  ModelBadge,
  FilePicker,
  FeedbackButtons,
  input,
  button,
  secondary,
} from "@/components/WorkspaceUI";
import { api, ActiveResume, ResumeVersion, AgentAnswer } from "@/lib/api";
export default function ResumePage() {
  const { confirm, confirmationDialog } = useConfirmDialog();
  const questionRef = useRef<HTMLTextAreaElement>(null);
  const [active, setActive] = useState<ActiveResume | null>(null),
    [versions, setVersions] = useState<ResumeVersion[]>([]),
    [text, setText] = useState(""),
    [label, setLabel] = useState(""),
    [busy, setBusy] = useState(false),
    [message, setMessage] = useState(""),
    [pdf, setPdf] = useState(""),
    [question, setQuestion] = useState(""),
    [answer, setAnswer] = useState<AgentAnswer | null>(null);
  const load = useCallback(async () => {
    const [a, v] = await Promise.all([
      api.getActiveResume(),
      api.listResumeVersions(),
    ]);
    setActive(a);
    setVersions(v);
    setText(a.content_text || "");
  }, []);
  useEffect(() => {
    Promise.resolve()
      .then(load)
      .catch((e) => setMessage(e.message));
  }, [load]);
  useEffect(
    () => () => {
      if (pdf) URL.revokeObjectURL(pdf);
    },
    [pdf],
  );
  async function action(work: () => Promise<unknown>, success: string) {
    setBusy(true);
    try {
      await work();
      setMessage(success);
      await load();
      setPdf("");
    } catch (e) {
      setMessage((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  async function ask(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      const result = await api.ask(question, "resume_tailor", "auto", false);
      setAnswer(result);
      if (result.model_fallback)
        window.dispatchEvent(new Event("careerlens:models-updated"));
      await load();
      setMessage(
        "Response ready. New AI drafts stay inactive until you activate them.",
      );
    } catch (e) {
      setMessage((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <AppShell>
      {confirmationDialog}
      <div className="flex shrink-0 flex-wrap justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold">Resume workspace</h1>
          <p className="mt-1 text-sm text-[var(--text-muted)]">
            Upload or edit your resume. Review suggestions before using them.
          </p>
        </div>
        <div className="flex items-center gap-1 self-start">
          <ModelBadge />
          <AvailableTools workspace="resume" disabled={busy} onUseExample={(text) => { setQuestion(text); questionRef.current?.focus(); }} />
        </div>
      </div>
      {message && (
        <div className="max-h-24 shrink-0 overflow-y-auto">
          <Notice>{message}</Notice>
        </div>
      )}
      <div className="mt-4 grid min-h-0 flex-1 grid-rows-2 gap-4 overflow-hidden md:grid-cols-[1.4fr_1fr] md:grid-rows-1">
        <section className="flex min-h-0 flex-col overflow-hidden rounded-2xl border border-[var(--border-subtle)] bg-[var(--surface-card)] p-4">
          <h2 className="mb-3 shrink-0 text-sm font-semibold">
            {active?.exists ? `Active: ${active.label}` : "Add your resume"}
          </h2>
          <div className="min-h-0 flex-1 overflow-y-auto pr-1">
            <FilePicker
              disabled={busy}
              accept=".pdf,.docx,.txt,.md,.tex,.latex"
              onChoose={(file) =>
                void action(
                  () => api.uploadResume(file),
                  "Resume uploaded as a new active version.",
                )
              }
            />
            <p className="mt-2 text-xs text-[var(--text-muted)]">
              PDF, DOCX or text · 3 MB max. Standard mode shares resume text
              with your selected AI provider.
            </p>
            <textarea
              aria-label="Resume text"
              className={input + " mt-4 font-mono"}
              rows={12}
              value={text}
              onChange={(e) => setText(e.target.value)}
              placeholder="Paste or upload your resume…"
            />
            <div className="mt-3 flex flex-wrap gap-2">
              <input
                className={input + " max-w-xs"}
                aria-label="Version label"
                placeholder="Version label (optional)"
                value={label}
                onChange={(e) => setLabel(e.target.value)}
              />
              <button
                disabled={busy || !text.trim()}
                className={button}
                onClick={() =>
                  action(
                    () => api.saveResume(text, null, label || undefined),
                    "Saved as a new active text version.",
                  )
                }
              >
                Save new version
              </button>
              <button
                className={secondary}
                disabled={busy || !active?.exists}
                onClick={async () => {
                  try {
                    setPdf(await api.previewResumePdf());
                  } catch (e) {
                    setMessage((e as Error).message);
                  }
                }}
              >
                Preview PDF
              </button>
              {active?.exists && (
                <>
                  <a
                    className={secondary}
                    href={api.downloadResumeUrl("pdf")}
                    target="_blank"
                    rel="noreferrer"
                  >
                    Open PDF
                  </a>
                  <a className={secondary} href={api.downloadResumeUrl("txt")}>
                    Download text
                  </a>
                  {active.content_latex && (
                    <a
                      className={secondary}
                      href={api.downloadResumeUrl("tex")}
                    >
                      LaTeX source
                    </a>
                  )}
                </>
              )}
            </div>
            <p className="mt-3 text-xs text-[var(--text-muted)]">
              Original uploaded PDFs retain their layout. Edited text exports
              use a simple PDF template. Uploaded LaTeX source can be
              downloaded; arbitrary LaTeX is not compiled here.
            </p>
            {pdf && (
              <iframe
                title="Resume PDF preview"
                src={pdf}
                className="mt-4 h-[55vh] w-full rounded-lg border border-[var(--border-subtle)]"
              />
            )}
          </div>
        </section>
        <div className="flex min-h-0 flex-col gap-4 overflow-hidden">
          <section className="flex min-h-0 flex-[2] flex-col overflow-hidden rounded-2xl border border-[var(--border-subtle)] bg-[var(--surface-card)] p-4">
            <h2 className="mb-3 shrink-0 text-sm font-semibold">
              Resume assistant
            </h2>
            <div className="min-h-0 flex-1 overflow-y-auto pr-1">
              <form onSubmit={ask} className="space-y-3">
                <textarea
                  ref={questionRef}
                  className={input}
                  aria-label="Resume instructions"
                  rows={4}
                  value={question}
                  onChange={(e) => setQuestion(e.target.value)}
                  placeholder="Tailor my resume for a Python / SQL role using only my actual experience…"
                />
                <button disabled={busy || !question.trim()} className={button}>
                  {busy ? "Working…" : "Prepare AI draft"}
                </button>
              </form>
              {answer && (
                <div className="mt-4">
                  <div className="chat-markdown">
                    <ReactMarkdown>{answer.answer}</ReactMarkdown>
                  </div>
                  <FeedbackButtons traceId={answer.trace_id} />
                </div>
              )}
            </div>
          </section>
          <section className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-2xl border border-[var(--border-subtle)] bg-[var(--surface-card)] p-4">
            <h2 className="mb-3 shrink-0 text-sm font-semibold">
              Version history
            </h2>
            <div className="min-h-0 flex-1 overflow-y-auto pr-1">
              <div className="space-y-4">
                {!versions.length && (
                  <p className="text-sm">Your versions will appear here.</p>
                )}
                {versions.map((v) => (
                  <div
                    key={v.id}
                    className="rounded-lg border border-[var(--border-subtle)] p-3"
                  >
                    <p className="text-sm font-medium">
                      {v.label} {v.is_active && "· Active"}
                    </p>
                    <p className="my-1 text-xs text-[var(--text-muted)]">
                      {v.origin} · {new Date(v.created_at).toLocaleString()}
                    </p>
                    <p className="text-xs">{v.change_summary || v.preview}</p>
                    <div className="mt-3 flex gap-2">
                      {!v.is_active && (
                        <button
                          disabled={busy}
                          className={secondary}
                          onClick={() =>
                            action(
                              () => api.activateResumeVersion(v.id),
                              "Selected version is active.",
                            )
                          }
                        >
                          Review & activate
                        </button>
                      )}
                      <button
                        disabled={busy || v.is_active}
                        className={secondary}
                        onClick={async () => {
                          if (await confirm({ title: "Delete resume version?", item: v.label, description: "This saved version will be removed. Your active resume is kept.", confirmLabel: "Delete version" }))
                            action(
                              () => api.deleteResumeVersion(v.id),
                              "Version removed.",
                            );
                        }}
                      >
                        Delete
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </section>
        </div>
      </div>
    </AppShell>
  );
}
