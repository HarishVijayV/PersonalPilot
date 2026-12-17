"use client";
import { useEffect, useId, useRef, useState } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { request, Delegation } from "@/lib/api";
import ActionReview, { Proposal } from "./ActionReview";
import AgentRunDetails from "./AgentRunDetails";
import PrivacyJourney, { WorkflowTrace } from "./PrivacyJourney";
import { useConfirmDialog } from "./ConfirmDialog";
import { button, input, secondary, Spinner, modelLabel } from "./WorkspaceUI";

type Workspace = "assistant" | "privacy" | "resume";
interface Summary { id: string; title: string; workspace: Workspace; created_at: string }
interface SavedDemo extends Summary {
  content: {
    trace?: WorkflowTrace;
    exchanges?: { question: string; result: { answer: string; model?: string; mode?: string; delegations?: Delegation[]; tool_calls: unknown[]; sources: unknown[] } }[];
    actions: Proposal[];
  };
}

function LibraryDialog({ workspace, sourceId, onClose }: { workspace: Workspace; sourceId?: string; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null), heading = useId();
  const { confirm, confirmationDialog } = useConfirmDialog();
  const [items, setItems] = useState<Summary[]>([]), [current, setCurrent] = useState<SavedDemo | null>(null);
  const [busy, setBusy] = useState(true), [error, setError] = useState(""), [title, setTitle] = useState("");
  const [flow, setFlow] = useState(false), [saving, setSaving] = useState(false);
  useEffect(() => {
    const element = dialog.current;
    element?.showModal();
    let active = true;
    void request<Summary[]>(`/demos?workspace=${workspace}`).then((data) => { if (active) setItems(data.sort((a, b) => a.title.localeCompare(b.title))); })
      .catch((e) => { if (active) setError(e.message); }).finally(() => { if (active) setBusy(false); });
    return () => { active = false; element?.close(); };
  }, [workspace]);
  async function open(id: string) {
    setBusy(true); setError(""); setFlow(false);
    try { setCurrent(await request<SavedDemo>(`/demos/${id}`)); }
    catch (e) { setError((e as Error).message); }
    finally { setBusy(false); }
  }
  async function keep() {
    if (!sourceId) return;
    setBusy(true); setError("");
    try {
      const kept = await request<Summary>("/demos", { method: "POST", body: JSON.stringify({ workspace, source_id: sourceId, title }) });
      setItems((await request<Summary[]>(`/demos?workspace=${workspace}`)).sort((a, b) => a.title.localeCompare(b.title)));
      setSaving(false); await open(kept.id);
    } catch (e) { setError((e as Error).message); }
    finally { setBusy(false); }
  }
  async function remove(item: Summary) {
    if (!await confirm({ title: "Delete kept demo?", item: item.title, description: "This removes the retained copy and its recorded receipts. It does not undo completed actions.", confirmLabel: "Delete demo" })) return;
    setBusy(true); setError("");
    try { await request(`/demos/${item.id}`, { method: "DELETE" }); setItems((rows) => rows.filter((row) => row.id !== item.id)); if (current?.id === item.id) setCurrent(null); }
    catch (e) { setError((e as Error).message); }
    finally { setBusy(false); }
  }
  const trace = current?.content.trace;
  return <>
    <dialog ref={dialog} aria-labelledby={heading} onCancel={onClose}
      className="m-auto h-[calc(100dvh-3rem)] w-[76rem] max-w-[calc(100vw-2rem)] overflow-hidden rounded-2xl border border-[var(--border-subtle)] bg-[var(--surface-card)] p-0 text-[var(--text-primary)] shadow-2xl backdrop:bg-black/50">
      <div className="flex h-full min-h-0 flex-col">
        <header className="flex shrink-0 items-start justify-between gap-4 border-b border-[var(--border-subtle)] p-4">
          <div><h2 id={heading} className="font-semibold">Demo library</h2><p className="mt-1 text-xs text-[var(--text-muted)]">Encrypted recorded runs · kept until you delete them · no model calls</p></div>
          <button className={secondary} onClick={onClose} aria-label="Close demo library">Close</button>
        </header>
        <div className="flex min-h-0 flex-1 flex-col md:flex-row">
          <aside className="max-h-48 shrink-0 overflow-y-auto border-b border-[var(--border-subtle)] p-3 md:max-h-none md:w-56 md:border-b-0 md:border-r">
            {sourceId && <details className="mb-3 text-xs"><summary className="cursor-pointer rounded-lg px-2 py-2 text-[var(--text-muted)]">⋯ Library options</summary><button disabled={busy} onClick={() => { setSaving(true); setCurrent(null); }} className="mt-2 px-2 py-2 text-[var(--accent)]">Keep current completed chat</button></details>}
            {!items.length && !busy && <p className="p-2 text-xs leading-6 text-[var(--text-muted)]">Keep a completed chat from Library options.</p>}
            {items.map((item) => <div key={item.id} className={`group flex items-center rounded-lg ${current?.id === item.id ? "bg-teal-500/10" : "hover:bg-[var(--surface-sunken)]"}`}>
              <button disabled={busy} onClick={() => { setSaving(false); void open(item.id); }} className="min-w-0 flex-1 px-2 py-3 text-left text-xs leading-5">{item.title}</button>
              <button disabled={busy} onClick={() => void remove(item)} aria-label={`Delete demo ${item.title}`} title="Delete demo" className="p-2 text-[var(--text-muted)] hover:text-red-500 focus:opacity-100 md:opacity-0 md:group-hover:opacity-100">×</button>
            </div>)}
          </aside>
          <main aria-busy={busy} className="min-w-0 flex-1 overflow-y-auto p-4 sm:p-6">
            {busy && <p role="status" className="mb-4 text-xs"><Spinner />Loading…</p>}
            {error && <p role="alert" className="mb-4 text-sm text-red-500">{error}</p>}
            {saving && <form onSubmit={(event) => { event.preventDefault(); void keep(); }} className="max-w-lg space-y-4">
              <h3 className="font-medium">Keep this completed chat</h3><p className="text-xs leading-6 text-[var(--text-secondary)]">Saves a read-only copy of its messages, tool calls, sources and current action receipts. Privacy Lab also keeps original values and the masking flow, encrypted. Up to 30 demos per account; ordinary chats still expire after 30 days.</p>
              <label className="block text-xs">Demo title <span className="text-[var(--text-muted)]">(optional)</span><input autoFocus maxLength={100} value={title} onChange={(event) => setTitle(event.target.value)} className={`${input} mt-2`} /></label>
              <button disabled={busy} className={button}>{busy && <Spinner />}Keep until deleted</button>
            </form>}
            {!current && !saving && !busy && <p className="text-sm text-[var(--text-secondary)]">Choose a recorded run to present.</p>}
            {current && <>
              <h3 className="text-lg font-semibold">{current.title}</h3><p className="mb-6 mt-2 text-xs text-[var(--text-muted)]">Recorded {new Date(current.created_at).toLocaleDateString()} · read-only</p>
              {trace && <>
                <div className="mb-5 flex flex-wrap items-center gap-3"><button onClick={() => setFlow(!flow)} className={secondary}>{flow ? "Return to conversation" : "View masking flow"}</button><span className="text-xs text-[var(--text-muted)]">{modelLabel(trace.model)}</span></div>
                {flow ? <PrivacyJourney trace={trace} retained /> : <>
                  <p className="mb-4 whitespace-pre-wrap rounded-xl bg-[var(--surface-sunken)] p-4 text-sm leading-7 [overflow-wrap:anywhere]">{trace.input}</p>
                  <details className="mb-4 text-xs"><summary className="cursor-pointer text-[var(--accent)]">Reviewed masked message</summary><pre className="mt-3 whitespace-pre-wrap break-words leading-6">{trace.masked_input}</pre></details>
                  <div className="chat-prose min-w-0"><ReactMarkdown remarkPlugins={[remarkGfm]}>{trace.answer}</ReactMarkdown></div>
                  <AgentRunDetails mode={trace.flow_mode} delegations={trace.delegations} />
                </>}
              </>}
              {current.content.exchanges?.map((turn, index) => <article key={index} className="mb-8 min-w-0">
                <p className="mb-4 whitespace-pre-wrap rounded-xl bg-[var(--surface-sunken)] p-4 text-sm leading-7 [overflow-wrap:anywhere]">{turn.question}</p>
                <div className="chat-prose min-w-0"><ReactMarkdown remarkPlugins={[remarkGfm]}>{turn.result.answer}</ReactMarkdown></div>
                <p className="mt-3 text-xs text-[var(--text-muted)]">{modelLabel(turn.result.model)}</p>
                <AgentRunDetails mode={turn.result.mode} delegations={turn.result.delegations} />
                <details className="mt-4 text-xs"><summary className="cursor-pointer">Recorded tools & sources</summary><pre className="mt-3 max-h-96 overflow-y-auto whitespace-pre-wrap break-words leading-6 [overflow-wrap:anywhere]">{JSON.stringify({ tools: turn.result.tool_calls, sources: turn.result.sources }, null, 2)}</pre></details>
              </article>)}
              {current.content.actions.map((action) => <ActionReview key={action.id} id={action.id} snapshot={action} />)}
            </>}
          </main>
        </div>
      </div>
    </dialog>
    {confirmationDialog}
  </>;
}

export default function DemoLibrary({ workspace, sourceId }: { workspace: Workspace; sourceId?: string }) {
  const [open, setOpen] = useState(false);
  return <><button type="button" onClick={() => setOpen(true)} className="rounded-lg px-2 py-2 text-xs text-[var(--text-secondary)] hover:bg-[var(--surface-sunken)]">Demo library</button>{open && <LibraryDialog workspace={workspace} sourceId={sourceId} onClose={() => setOpen(false)} />}</>;
}
