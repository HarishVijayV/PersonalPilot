"use client";
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import AnswerMarkdown from "@/components/AnswerMarkdown";
import UserMessage from "@/components/UserMessage";
import AppShell from "@/components/AppShell";
import AvailableTools from "@/components/AvailableTools";
import ChatHistory, { SaveChatButton, type RecentChat } from "@/components/ChatHistory";
import { useSavedChats } from "@/lib/useSavedChats";
import Icon from "@/components/Icon";
import { useConfirmDialog } from "@/components/ConfirmDialog";
import { Notice, ModelBadge, FilePicker, FeedbackButtons, input, button } from "@/components/WorkspaceUI";
import { api, request, ActiveResume, ResumeVersion, AgentAnswer } from "@/lib/api";
import { getSessionSnapshot, getServerSessionSnapshot, subscribeSession } from "@/lib/session";
import { useWorkspaceState } from "@/lib/useWorkspaceState";
import { resumeToLatex } from "@/lib/resumeEditor";

type Tab = "document" | "text" | "latex";
interface Editor { document: ActiveResume | null; text: string; latex: string; tab: Tab; dirty: boolean; dirtySource?: "text" | "latex"; label: string }
interface Turn { question: string; result?: AgentAnswer; error?: string }
const EMPTY: Editor = { document: null, text: "", latex: "", tab: "document", dirty: false, label: "" };
const suggestions = ["Convert my resume to LaTeX", "Improve my experience bullets without inventing facts", "Tailor my resume for a Python and SQL role", "Proofread my resume and explain the changes"];

function ResumeWorkspace() {
  const { confirm, confirmationDialog } = useConfirmDialog();
  const savedChats = useSavedChats("resume");
  const [historyOpen, setHistoryOpen] = useWorkspaceState("resume", "historyOpen", false);
  const [recent, setRecent] = useWorkspaceState<RecentChat[]>("resume", "recent", []);
  const [openingRecent, setOpeningRecent] = useState(false);
  const [editor, setEditor] = useWorkspaceState<Editor>("resume", "editor", EMPTY);
  const [turns, setTurns] = useWorkspaceState<Turn[]>("resume", "turns", []);
  const [question, setQuestion] = useWorkspaceState("resume", "question", "");
  const [conversationId, setConversationId] = useWorkspaceState("resume", "conversation", "");
  const [thinking, setThinking] = useWorkspaceState("resume", "thinking", false);
  const [requestId, setRequestId] = useWorkspaceState("resume", "requestId", "");
  const [stopping, setStopping] = useWorkspaceState("resume", "stopping", false);
  const [activeRequest, setActiveRequest] = useWorkspaceState<AbortController | null>("resume", "activeRequest", null);
  async function stop() {
    if (!requestId || stopping) return;
    const stoppedId = requestId;
    activeRequest?.abort(); setActiveRequest(null); setThinking(false); setRequestId(""); setStopping(false);
    setTurns((rows) => rows.map((row, index) => index === rows.length - 1 && !row.result ? { ...row, error: "Stopped." } : row));
    setMessage("Stopped. Your selected resume is unchanged; a draft already saved on the server may remain in Versions.");
    void request(`/agents/runs/${stoppedId}/stop`, { method: "POST", signal: AbortSignal.timeout(10000) })
      .catch(() => setMessage("Stopped in this browser. Backend cancellation could not be confirmed; check Versions before repeating the edit."));
  }
  const [active, setActive] = useState<ActiveResume | null>(null), [versions, setVersions] = useState<ResumeVersion[]>([]);
  const [saving, setSaving] = useState(false), [message, setMessage] = useState("");
  const [pdf, setPdf] = useState(""), [pdfVersion, setPdfVersion] = useState(""), [rendering, setRendering] = useState(false), [pdfError, setPdfError] = useState("");
  const [previewRevision, setPreviewRevision] = useState(0);
  const [renderer, setRenderer] = useState(""), [renderWarning, setRenderWarning] = useState("");
  const [renderMode, setRenderMode] = useWorkspaceState<"auto" | "local" | "formatted">("resume", "renderMode", "auto");
  const [localRenderer, setLocalRenderer] = useState(false), [checkingRenderer, setCheckingRenderer] = useState(false);
  const checkRenderer = useCallback(async () => {
    setCheckingRenderer(true);
    try { const status = await request<{ local_available: boolean }>("/resume/renderers"); setLocalRenderer(status.local_available); }
    catch { setLocalRenderer(false); }
    finally { setCheckingRenderer(false); }
  }, []);
  useEffect(() => { void checkRenderer(); }, [checkRenderer]);
  const questionRef = useRef<HTMLTextAreaElement>(null), chatEnd = useRef<HTMLDivElement>(null);
  const selected = editor.document, busy = saving || thinking || openingRecent || savedChats.opening;
  const isActive = !!selected?.id && selected.id === active?.id;

  const loadRecent = useCallback(() => request<RecentChat[]>("/conversations?mask_pii=false&agent=resume_tailor").then(setRecent), [setRecent]);
  useEffect(() => { void loadRecent().catch((error) => setMessage(error.message)); }, [loadRecent, savedChats.historyRevision]);
  function newChat() { savedChats.close(); setTurns([]); setConversationId(""); setQuestion(""); }
  async function openSaved(id: string) {
    if (busy) return;
    const data = await savedChats.open(id);
    if (!data) return;
    setConversationId(data.source_id); setQuestion(""); setMessage("");
    setTurns((data.content.exchanges || []).map((item) => ({ question: item.question, result: {
      ...item.result, agent: "resume_tailor", tool_calls: item.result.tool_calls || [],
      iterations: item.result.iterations || 0, stopped_early: !!item.result.stopped_early,
    } })));
    const resumeId = data.content.resume_version_id || data.content.exchanges?.at(-1)?.result.resume_draft_id;
    if (resumeId && !editor.dirty) await openVersion(resumeId);
    questionRef.current?.focus();
  }
  async function openRecent(id: string) {
    savedChats.close(); setOpeningRecent(true); setMessage("");
    try {
      const data = await request<{ agent: string; mask_pii: boolean; exchanges: ({ question: string; answer: string } & Partial<AgentAnswer>)[] }>(`/conversations/${id}`);
      if (data.agent !== "resume_tailor" || data.mask_pii) throw new Error("Open this chat in its original workspace.");
      setConversationId(id); setQuestion("");
      setTurns(data.exchanges.map((item) => ({ question: item.question, result: { ...item, agent: "resume_tailor", tool_calls: item.tool_calls || [], iterations: item.iterations || 0, stopped_early: !!item.stopped_early } })));
    } catch (error) { setMessage((error as Error).message); }
    finally { setOpeningRecent(false); }
  }
  async function deleteRecent(chat: RecentChat) {
    if (!await confirm({ title: "Delete recent chat?", item: chat.title, description: "Any copy in Saved remains available until you delete it there." })) return;
    try {
      await request(`/conversations/${chat.id}`, { method: "DELETE" });
      setRecent((rows) => rows.filter((row) => row.id !== chat.id));
      if (conversationId === chat.id) newChat();
    } catch (error) { setMessage((error as Error).message); }
  }

  const load = useCallback(async (reset = false) => {
    const identity = getSessionSnapshot().user?.id;
    const [current, history] = await Promise.all([api.getActiveResume(), api.listResumeVersions()]);
    if (identity !== getSessionSnapshot().user?.id) return;
    setActive(current); setVersions(history);
    setEditor((previous) => reset || (!previous.document && !previous.dirty) ? {
      document: current, text: current.content_text || "", latex: current.content_latex || "",
      tab: current.content_latex ? "latex" : current.exists ? "document" : "text", dirty: false, label: "",
    } : previous);
  }, [setEditor]);
  useEffect(() => { void load().catch((error) => setMessage(error.message)); }, [load]);
  useEffect(() => { chatEnd.current?.scrollIntoView({ block: "nearest" }); }, [turns, thinking]);
  useEffect(() => () => { if (pdf) URL.revokeObjectURL(pdf); }, [pdf]);
  useEffect(() => {
    if (editor.tab !== "document" || !selected?.id) return;
    let cancelled = false;
    const versionId = selected.id;
    setRendering(true); setPdfError("");
    void api.previewResumePdf(versionId, renderMode).then((preview) => {
      if (cancelled) { URL.revokeObjectURL(preview.url); return; }
      setPdf(preview.url); setPdfVersion(versionId); setRenderer(preview.renderer); setRenderWarning(preview.warning || "");
    }).catch((error) => { if (!cancelled) setPdfError(error.message); }).finally(() => { if (!cancelled) setRendering(false); });
    return () => { cancelled = true; };
  }, [editor.tab, selected?.id, previewRevision, renderMode]);

  async function perform(work: () => Promise<unknown>, success: string, reset = true) {
    setSaving(true); setMessage("");
    try { await work(); await load(reset); setMessage(success); return true; }
    catch (error) { setMessage((error as Error).message); return false; }
    finally { setSaving(false); }
  }
  async function openVersion(id: string) {
    if (editor.dirty && !await confirm({ title: "Open another version?", description: "Your unsaved editor changes will be discarded. Save them first to keep a copy.", confirmLabel: "Open version" })) return;
    setSaving(true);
    try {
      const document = await api.getResumeVersion(id);
      setEditor({ document, text: document.content_text, latex: document.content_latex || "", tab: document.content_latex ? "latex" : "document", dirty: false, label: "" });
      setMessage(document.id === active?.id ? "Viewing the active version." : "Review this version before activating it. Your active resume is unchanged.");
    } catch (error) { setMessage((error as Error).message); }
    finally { setSaving(false); }
  }
  function changeText(value: string) {
    setEditor((previous) => ({ ...previous, [previous.tab === "latex" ? "latex" : "text"]: value, dirty: true, dirtySource: previous.tab === "latex" ? "latex" : "text" }));
  }
  async function changeTab(tab: Tab) {
    if (tab !== "document" && editor.dirty && editor.dirtySource && editor.dirtySource !== tab) {
      if (!await confirm({ title: "Switch source editors?", description: "Save your changes first to keep them. Switching discards the unsaved source edits.", confirmLabel: "Discard and switch" })) return;
      setEditor((previous) => ({ ...previous, text: previous.document?.content_text || "", latex: previous.document?.content_latex || "", tab, dirty: false, dirtySource: undefined, label: "" }));
      return;
    }
    setEditor((previous) => ({ ...previous, tab }));
  }
  async function save() {
    const latex = (editor.dirtySource || editor.tab) === "latex";
    await perform(() => api.saveResume(latex ? "" : editor.text, latex ? editor.latex : null, editor.label || undefined), "Saved as a new active version. Previous versions are kept.");
  }
  async function send(event?: React.FormEvent, edited?: { message: string; conversation_id?: string; index: number }) {
    event?.preventDefault();
    const prompt = edited?.message ?? question.trim();
    if (!prompt || busy || editor.dirty) return;
    const index = edited?.index ?? turns.length;
    setTurns((previous) => [...previous, { question: prompt }]); setQuestion(""); setThinking(true); setMessage("");
    const controller = new AbortController(); setActiveRequest(controller);
    try {
      const runId = crypto.randomUUID(); setRequestId(runId); setStopping(false);
      const result = await api.ask(prompt, "resume_tailor", "auto", false, undefined, undefined, "vector", edited ? edited.conversation_id : conversationId || undefined,
        undefined, undefined, undefined, false, edited ? undefined : savedChats.current?.id, { request_id: runId, resume_version_id: selected?.id }, controller.signal);
      if (controller.signal.aborted) return;
      savedChats.updated(result.saved_chat);
      setTurns((previous) => previous.map((turn, position) => position === index ? { ...turn, result } : turn));
      setConversationId(result.conversation_id || "");
      void loadRecent().catch(() => {});
      if (result.model_fallback) window.dispatchEvent(new Event("careerlens:models-updated"));
      await load();
      if (controller.signal.aborted) return;
      if (result.resume_draft_id) { await openVersion(result.resume_draft_id); setMessage("Your edited draft is open for review. Activate it when ready."); }
      else if (result.resume_draft_notice) setMessage(result.resume_draft_notice);
    } catch (error) {
      if (controller.signal.aborted) return;
      setTurns((previous) => previous.map((turn, position) => position === index ? { ...turn, error: (error as Error).message } : turn));
    } finally { if (!controller.signal.aborted) { setThinking(false); setRequestId(""); setStopping(false); setActiveRequest(null); } }
  }
  async function editMessage(index: number, text: string) {
    try {
      const traceId = turns[index].result?.trace_id;
      const branch = traceId ? await request<{ conversation_id?: string; exchanges: { question: string; result: Partial<AgentAnswer> & { answer: string } }[] }>("/agents/branch", { method: "POST", body: JSON.stringify({ conversation_id: conversationId, saved_chat_id: savedChats.current?.id, before_trace_id: traceId, workspace: "resume" }) }) : { conversation_id: undefined, exchanges: [] };
      savedChats.close(); setConversationId(branch.conversation_id || "");
      setTurns(branch.exchanges.map((item) => ({ question: item.question, result: { ...item.result, agent: "resume_tailor", tool_calls: item.result.tool_calls || [], iterations: item.result.iterations || 0, stopped_early: !!item.result.stopped_early } })));
      await send(undefined, { message: text, conversation_id: branch.conversation_id || undefined, index: branch.exchanges.length });
    } catch (error) { setMessage((error as Error).message); }
  }
  function downloadSource(format: "tex" | "txt") {
    const content = format === "tex" ? editor.latex : editor.text;
    const url = URL.createObjectURL(new Blob([content], { type: "text/plain;charset=utf-8" }));
    const anchor = document.createElement("a"); anchor.href = url; anchor.download = `resume.${format}`; anchor.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  return <>
    {confirmationDialog}
    {savedChats.confirmationDialog}
    <div className="relative flex h-full min-h-0 gap-4">
      {historyOpen && <ChatHistory chats={savedChats} recent={recent} currentId={conversationId}
        busy={busy} onNewChat={newChat} onClose={() => setHistoryOpen(false)} onOpenSaved={(id) => void openSaved(id)}
        onOpenRecent={(id) => void openRecent(id)} onDeleteRecent={(chat) => void deleteRecent(chat)} />}
      <div className="flex h-full min-h-0 min-w-0 flex-1 flex-col">
    <div className="flex shrink-0 flex-wrap items-start justify-between gap-3">
      <div className="flex items-start gap-3">{!historyOpen && <button onClick={() => setHistoryOpen(true)} aria-label="Open chat history" className="mt-1 flex items-center gap-1.5 rounded-lg px-2 py-2 text-xs hover:bg-[var(--surface-sunken)]"><Icon name="panel" size={17} />Chats</button>}<div><h1 className="text-2xl font-semibold">Resume</h1><p className="mt-1 text-xs text-[var(--text-secondary)]">Edit your document, work with LaTeX, and keep every saved version.</p></div></div>
      <div className="flex flex-wrap items-center gap-2">
        <FilePicker disabled={busy} accept=".pdf,.docx,.txt,.md,.tex,.latex" onChoose={(file) => {
          void (async () => {
            if (editor.dirty && !await confirm({ title: "Upload another resume?", description: "Save your current editor changes first to keep them.", confirmLabel: "Upload resume" })) return;
            await perform(() => api.uploadResume(file), "Uploaded as a new active version. Earlier versions are kept.");
          })();
        }} />
        <ModelBadge /><AvailableTools workspace="resume" disabled={busy} onUseExample={(text) => { setQuestion(text); questionRef.current?.focus(); }} />
      </div>
    </div>
    {savedChats.notice && <p role="status" className="mt-2 shrink-0 text-[11px] text-[var(--text-secondary)]">{savedChats.notice}</p>}
    {savedChats.opening && <p role="status" className="mt-2 shrink-0 text-xs">Opening saved chat…</p>}
    {message && <div className="max-h-20 shrink-0 overflow-y-auto"><Notice>{message}</Notice></div>}
    <div className="mt-4 grid min-h-0 flex-1 grid-rows-2 gap-4 overflow-hidden lg:grid-cols-[minmax(0,1.4fr)_minmax(300px,1fr)] lg:grid-rows-1">
      <section aria-label="Resume editor" className="flex min-h-0 min-w-0 flex-col overflow-hidden rounded-2xl border border-[var(--border-subtle)] bg-[var(--surface-card)]">
        <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-[var(--border-subtle)] px-3 py-2">
          <div role="group" aria-label="Resume views" className="flex gap-1">{(["document", "text", "latex"] as Tab[]).map((tab) => <button type="button" key={tab} aria-pressed={editor.tab === tab} onClick={() => void changeTab(tab)} className={`rounded-lg px-3 py-2 text-xs ${editor.tab === tab ? "bg-[var(--accent)] text-[var(--accent-text)]" : "text-[var(--text-secondary)] hover:bg-[var(--surface-sunken)]"}`}>{tab === "latex" ? "LaTeX" : tab === "text" ? "Text" : "Document"}</button>)}</div>
          {editor.tab === "document" && !editor.dirty ? <button className="rounded-lg px-2 py-2 text-xs text-[var(--accent)]" disabled={rendering || !selected?.exists} onClick={() => { setPdfVersion(""); setPreviewRevision((previous) => previous + 1); }}>Refresh preview</button> : <button className={button + " !px-3 !py-2 !text-xs"} disabled={busy || !((editor.dirtySource || editor.tab) === "latex" ? editor.latex : editor.text).trim() || !editor.dirty} onClick={() => void save()}>{saving ? "Saving…" : editor.dirty ? "Save new version" : "Saved"}</button>}
        </div>
        <div className="flex shrink-0 flex-wrap items-center gap-2 border-b border-[var(--border-subtle)] px-4 py-2 text-[11px]">
          <span className="min-w-0 flex-1 truncate font-medium">{selected?.label || "New resume"}</span>
          {isActive && <span className="text-[var(--accent)]">Active</span>}{editor.dirty && <span className="text-amber-700 dark:text-amber-300">Unsaved</span>}
          {selected?.id && !isActive && <button disabled={busy || editor.dirty} className="font-medium text-[var(--accent)]" onClick={() => void perform(() => api.activateResumeVersion(selected.id!), "This version is now active.")}>Activate this version</button>}
        </div>
        {editor.tab === "document" && <div className="flex shrink-0 flex-wrap items-center gap-2 border-b border-[var(--border-subtle)] px-4 py-2 text-[11px]">
          <span className="text-[var(--text-muted)]">PDF renderer</span>
          <div role="group" aria-label="PDF renderer" className="flex gap-1">{([['auto','Auto'],['local','Local LaTeX'],['formatted','Clean PDF']] as const).map(([value,label]) => <button key={value} type="button" aria-pressed={renderMode === value} disabled={rendering || value === 'local' && (!localRenderer || !selected?.content_latex)} title={value === 'local' ? 'Requires LaTeX source, start-masker.bat and Docker running. Modal does not compile LaTeX.' : undefined} onClick={() => setRenderMode(value)} className={`rounded-md px-2 py-1.5 disabled:opacity-40 ${renderMode === value ? 'bg-[var(--accent)] text-[var(--accent-text)]' : 'text-[var(--text-secondary)] hover:bg-[var(--surface-sunken)]'}`}>{label}</button>)}</div>
          <button type="button" aria-label="Check local LaTeX renderer" disabled={checkingRenderer} className="ml-auto text-[var(--accent)] disabled:opacity-40" onClick={() => void checkRenderer()}>{checkingRenderer ? 'Checking…' : localRenderer ? 'Local ready ↻' : 'Check local ↻'}</button>
        </div>}
        {editor.tab === "document" ? <div className="flex min-h-0 flex-1 flex-col bg-[var(--surface-sunken)]">
          {editor.dirty && <p className="shrink-0 px-4 py-2 text-xs text-amber-700 dark:text-amber-300">Preview shows the saved version. Save your edits to refresh it.</p>}
          {selected?.exists && <p className="shrink-0 px-4 py-2 text-[11px] text-[var(--text-secondary)]">{renderer === "local_latex" ? "LaTeX compiled locally · original source formatting" : renderer === "original_pdf" ? "Original uploaded PDF" : "Formatted text preview"}{renderWarning && ` · ${renderWarning}`}</p>}
          {!selected?.exists ? <div className="m-auto max-w-sm p-6 text-center"><Icon name="file" size={32} className="mx-auto mb-3 text-[var(--accent)]" /><h2 className="text-sm font-semibold">Start with your resume</h2><p className="mt-2 text-xs leading-6 text-[var(--text-secondary)]">Upload PDF, DOCX, text or LaTeX, or write in the Text / LaTeX tabs. Maximum upload: 3 MB.</p></div> : pdfError ? <p role="alert" className="p-5 text-sm">{pdfError}</p> : rendering || pdfVersion !== selected.id ? <p role="status" className="p-5 text-xs">Preparing PDF preview…</p> : <iframe title="Resume PDF preview" src={pdf} className="min-h-0 w-full flex-1 border-0" />}
        </div> : <>
          {editor.tab === "text" && selected?.content_latex && <p className="shrink-0 border-b border-[var(--border-subtle)] px-4 py-2 text-[11px] leading-5 text-[var(--text-secondary)]">Text edits create a plain-text version. Use LaTeX to keep your source formatting.</p>}
          {editor.tab === "latex" && !editor.latex.trim() && <div className="shrink-0 border-b border-[var(--border-subtle)] px-4 py-3 text-xs leading-6"><p>Upload .tex, paste source, or ask the assistant to convert your resume.</p>{editor.text.trim() && <button className="mt-1 font-medium text-[var(--accent)]" onClick={() => setEditor((previous) => ({ ...previous, latex: resumeToLatex(previous.text), dirty: true, dirtySource: "latex" }))}>Create a basic LaTeX template from my text</button>}</div>}
          <textarea aria-label={editor.tab === "latex" ? "LaTeX source" : "Resume text"} spellCheck={editor.tab !== "latex"} maxLength={editor.tab === "latex" ? 100000 : 50000} value={editor.tab === "latex" ? editor.latex : editor.text} onChange={(event) => changeText(event.target.value)} className="min-h-0 w-full flex-1 resize-none bg-transparent p-4 font-mono text-xs leading-6 outline-none" placeholder={editor.tab === "latex" ? "\\documentclass{article}\n\\begin{document}\nYour resume…\n\\end{document}" : "Paste or write your resume here…"} />
          <div className="flex shrink-0 flex-wrap items-center gap-2 border-t border-[var(--border-subtle)] p-3"><input aria-label="Version label" placeholder="Version name (optional)" maxLength={120} className={input + " min-w-0 max-w-[230px] !py-1.5 !text-xs"} value={editor.label} onChange={(event) => setEditor((previous) => ({ ...previous, label: event.target.value }))} /><span className="text-[10px] text-[var(--text-muted)]">{(editor.tab === "latex" ? editor.latex : editor.text).length.toLocaleString()} characters</span></div>
        </>}
        <div className="flex shrink-0 flex-wrap items-center gap-2 border-t border-[var(--border-subtle)] px-3 py-2 text-xs">
          <span className="mr-1 text-[var(--text-muted)]">Download</span>
          {selected?.exists && <a className="rounded-lg px-2 py-1.5 hover:bg-[var(--surface-sunken)]" href={api.downloadResumeUrl("pdf", selected.id, renderMode)} target="_blank" rel="noreferrer">{editor.dirty ? "Saved PDF ↗" : "PDF ↗"}</a>}
          {editor.latex && <button disabled={editor.dirty && editor.dirtySource === "text"} className="rounded-lg px-2 py-1.5 hover:bg-[var(--surface-sunken)] disabled:opacity-40" onClick={() => downloadSource("tex")}>LaTeX .tex</button>}
          <button disabled={editor.dirty && editor.dirtySource === "latex"} className="rounded-lg px-2 py-1.5 hover:bg-[var(--surface-sunken)] disabled:opacity-40" onClick={() => downloadSource("txt")}>Text .txt</button>
          {selected?.has_original_pdf && <span className="ml-auto text-[10px] text-[var(--text-muted)]">Original PDF layout kept</span>}
        </div>
      </section>
      <div className="flex min-h-0 min-w-0 flex-col gap-3 overflow-hidden">
        <section aria-label="Resume assistant" className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-2xl border border-[var(--border-subtle)] bg-[var(--surface-card)]">
          <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-[var(--border-subtle)] px-4 py-3"><div><h2 className="text-sm font-semibold">Resume assistant</h2><p className="mt-1 text-[10px] text-[var(--text-muted)]">Uses the version open in the editor</p></div><div className="flex items-center gap-2">{!savedChats.current && <SaveChatButton chats={savedChats} sourceId={conversationId || undefined} disabled={busy} />}<button className="text-[11px] text-[var(--accent)] disabled:opacity-40" disabled={thinking} onClick={newChat}>New chat</button></div></div>
          {savedChats.current && <p className="flex shrink-0 items-center gap-1.5 px-4 pt-3 text-xs text-[var(--text-secondary)]"><Icon name="bookmark" size={13} className="fill-current text-[var(--accent)]" /><span className="truncate">{savedChats.current.title}</span></p>}
          <div role="log" aria-label="Resume conversation" className="min-h-0 flex-1 space-y-4 overflow-y-auto p-4">
            {!turns.length && <div><p className="mb-3 text-xs leading-6 text-[var(--text-secondary)]">Work on the version open in your editor. AI drafts stay inactive until you review and activate them.</p><div className="space-y-2">{suggestions.map((prompt) => <button key={prompt} className="block w-full rounded-xl border border-[var(--border-subtle)] px-3 py-2.5 text-left text-xs hover:bg-[var(--surface-sunken)]" onClick={() => { setQuestion(prompt); questionRef.current?.focus(); }}>{prompt}</button>)}</div></div>}
            {turns.map((turn, index) => <div key={index}><UserMessage text={turn.question} disabled={busy} onResend={(text) => editMessage(index, text)} />{turn.result && <div className="mt-3 min-w-0"><div className="chat-markdown text-sm"><AnswerMarkdown text={turn.result.answer} sources={turn.result.sources} tools={turn.result.tool_calls} /></div>{turn.result.resume_draft_id && <button className="mt-2 rounded-lg border border-[var(--border-subtle)] px-3 py-2 text-xs font-medium text-[var(--accent)]" disabled={busy} onClick={() => void openVersion(turn.result!.resume_draft_id!)}>Review saved draft →</button>}<FeedbackButtons traceId={turn.result.trace_id} /></div>}{turn.error && <p role="alert" className="mt-2 text-xs text-amber-700 dark:text-amber-300">{turn.error}</p>}</div>)}
            {thinking && <p role="status" className="flex items-center gap-2 text-xs text-[var(--text-muted)]"><span className="h-3 w-3 animate-spin rounded-full border-2 border-[var(--border-subtle)] border-t-[var(--accent)]" />Preparing your resume response…</p>}<div ref={chatEnd} />
          </div>
          <form onSubmit={(event) => void send(event)} className="shrink-0 border-t border-[var(--border-subtle)] p-3">
            {editor.dirty && <p className="mb-2 text-[11px] text-amber-700 dark:text-amber-300">Save your editor changes before asking the AI to use them.</p>}
            <textarea ref={questionRef} aria-label="Resume instructions" className={input + " max-h-32 resize-none !text-xs"} maxLength={4000} rows={2} value={question} onChange={(event) => setQuestion(event.target.value)} onKeyDown={(event) => { if (event.key === "Enter" && !event.shiftKey) { event.preventDefault(); void send(); } }} placeholder="Ask for an edit, LaTeX conversion, or tailored draft…" />
            <div className="mt-2 flex items-center justify-between gap-2"><span className="text-[10px] text-[var(--text-muted)]">Resume text goes to your selected AI provider.</span>{thinking ? <button type="button" aria-label="Stop response" className={button + " !px-3 !py-2 !text-xs"} disabled={stopping || !requestId} onClick={() => void stop()}><span className="h-3 w-3 rounded-sm bg-current" /><span className="sr-only">{stopping ? "Stopping…" : "Stop"}</span></button> : <button className={button + " !px-3 !py-2 !text-xs"} disabled={busy || editor.dirty || !question.trim()}>Send</button>}</div>
          </form>
        </section>
        <details className="shrink-0 overflow-hidden rounded-2xl border border-[var(--border-subtle)] bg-[var(--surface-card)]">
          <summary className="cursor-pointer px-4 py-3 text-sm font-semibold">Versions <span className="ml-1 text-xs font-normal text-[var(--text-muted)]">{versions.length}/30 saved</span></summary>
          <div className="max-h-52 space-y-2 overflow-y-auto px-3 pb-3">{!versions.length && <p className="p-2 text-xs text-[var(--text-secondary)]">Every save creates a version. Activating another version archives the previous one.</p>}{versions.map((version) => <div key={version.id} className={`rounded-xl border p-3 ${version.id === selected?.id ? "border-[var(--accent)]" : "border-[var(--border-subtle)]"}`}><p className="text-xs font-medium">{version.label}{version.is_active && <span className="ml-2 text-[var(--accent)]">Active</span>}</p><p className="mt-1 text-[10px] text-[var(--text-muted)]">{version.origin === "ai_tailored" ? "AI draft" : "Saved version"} · {version.has_latex ? "LaTeX" : version.source_format.toUpperCase()} · {new Date(version.created_at).toLocaleString()}</p><div className="mt-2 flex items-center gap-3 text-xs"><button disabled={busy} className="text-[var(--accent)]" onClick={() => void openVersion(version.id)}>Open</button>{!version.is_active && <button disabled={busy || editor.dirty} onClick={() => void perform(() => api.activateResumeVersion(version.id), "This version is now active.")}>Activate</button>}<button className="ml-auto text-[var(--text-muted)] disabled:opacity-30" aria-label={`Delete ${version.label}`} disabled={busy || editor.dirty || version.is_active || versions.length < 2} onClick={async () => { if (await confirm({ title: "Delete resume version?", item: version.label, description: "This saved version will be removed. Your active version is kept.", confirmLabel: "Delete version" })) await perform(() => api.deleteResumeVersion(version.id), "Version removed."); }}><Icon name="trash" size={14} /></button></div></div>)}</div>
        </details>
      </div>
    </div>
      </div>
    </div>
  </>;
}

export default function ResumePage() {
  const identity = useSyncExternalStore(subscribeSession, getSessionSnapshot, getServerSessionSnapshot).user?.id;
  return <AppShell>{identity && <ResumeWorkspace key={identity} />}</AppShell>;
}
