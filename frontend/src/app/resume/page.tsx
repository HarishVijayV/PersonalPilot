"use client";
import { useCallback, useEffect, useState } from "react";
import ReactMarkdown from "react-markdown";
import AppShell from "@/components/AppShell";
import {
  Panel,
  Notice,
  ModelSelector,
  FeedbackButtons,
  input,
  button,
  secondary,
} from "@/components/WorkspaceUI";
import { api, ActiveResume, ResumeVersion, AgentAnswer } from "@/lib/api";
export default function ResumePage() {
  const [active, setActive] = useState<ActiveResume | null>(null),
    [versions, setVersions] = useState<ResumeVersion[]>([]),
    [text, setText] = useState(""),
    [label, setLabel] = useState(""),
    [busy, setBusy] = useState(false),
    [message, setMessage] = useState(""),
    [pdf, setPdf] = useState(""),
    [question, setQuestion] = useState(""),
    [answer, setAnswer] = useState<AgentAnswer | null>(null),
    [model, setModel] = useState("");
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
      setAnswer(await api.ask(question, "resume_tailor", "auto", true, model));
      await load();
      setMessage(
        "Draft prepared. Read it and activate its version only if you approve.",
      );
    } catch (e) {
      setMessage((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <AppShell>
      <div className="flex flex-wrap justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold">Resume workspace</h1>
          <p className="mt-1 text-sm text-[var(--text-muted)]">
            Upload or edit your resume. Review suggestions before using them.
          </p>
        </div>
        <ModelSelector value={model} onChange={setModel} />
      </div>
      {message && <Notice>{message}</Notice>}
      <div className="mt-6 grid gap-6 xl:grid-cols-[1.5fr_1fr]">
        <div className="space-y-6">
          <Panel
            title={
              active?.exists ? `Active: ${active.label}` : "Add your resume"
            }
          >
            <label className="block text-sm">
              Upload PDF, DOCX, TXT, Markdown or LaTeX · max 3 MB
              <input
                disabled={busy}
                type="file"
                accept=".pdf,.docx,.txt,.md,.tex,.latex"
                className={input + " mt-2"}
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f)
                    action(
                      () => api.uploadResume(f),
                      "Resume uploaded as a new active version.",
                    );
                  e.target.value = "";
                }}
              />
            </label>
            <textarea
              aria-label="Resume text"
              className={input + " mt-4 font-mono"}
              rows={22}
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
                className="mt-4 h-[620px] w-full rounded-lg border border-[var(--border-subtle)]"
              />
            )}
          </Panel>
        </div>
        <div className="space-y-6">
          <Panel title="Prepare a draft">
            <form onSubmit={ask} className="space-y-3">
              <textarea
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
                <div className="prose prose-sm max-w-none whitespace-pre-wrap break-words">
                  <ReactMarkdown>{answer.answer}</ReactMarkdown>
                </div>
                <FeedbackButtons traceId={answer.trace_id} />
              </div>
            )}
          </Panel>
          <Panel title="Version history">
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
                      onClick={() => {
                        if (window.confirm(`Delete version ${v.label}?`))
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
          </Panel>
        </div>
      </div>
    </AppShell>
  );
}
