"use client";
import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import Link from "next/link";
import AnswerMarkdown from "./AnswerMarkdown";
import UserMessage from "./UserMessage";
import { numberedSources, sourceHref, sourceKind } from "@/lib/chatPresentation";
import { loadCatalogue } from "@/lib/browserCatalogues";
import AppShell from "@/components/AppShell";
import Icon from "@/components/Icon";
import ActionReview, { type Proposal } from "@/components/ActionReview";
import ChatHistory, { SaveChatButton } from "@/components/ChatHistory";
import { useSavedChats, type SavedExchange } from "@/lib/useSavedChats";
import AvailableTools from "@/components/AvailableTools";
import AgentRunDetails from "@/components/AgentRunDetails";
import { useConfirmDialog } from "@/components/ConfirmDialog";
import type { WorkflowReplay, WorkflowTrace } from "@/components/PrivacyJourney";
import { PrivacyFlowPreview } from "@/components/PrivacyJourney";
import MaskerSourceControl, { LocalMaskerAvailability, MaskerSource } from "@/components/MaskerSourceControl";
import {
  ModelBadge,
  FeedbackButtons,
  Notice,
  modelLabel,
  Spinner,
} from "@/components/WorkspaceUI";
import { api, request, AgentAnswer } from "@/lib/api";
import { useWorkspaceState } from "@/lib/useWorkspaceState";
import { selectedDriveIds } from "@/lib/driveSelection";
import {
  getSessionSnapshot,
  getServerSessionSnapshot,
  subscribeSession,
} from "@/lib/session";

interface SavedAnswer extends Partial<AgentAnswer> {
  answer: string;
  flow_mode?: string;
}
interface Turn {
  question: string;
  result?: AgentAnswer;
  saved?: SavedAnswer;
  error?: string;
  preview?: Preview;
  journey?: WorkflowTrace;
  replayExpiresAt?: string;
  receipts?: Proposal[];
}
interface Recent {
  id: string;
  title: string;
  updated_at: string;
}
interface StarterPrompt {
  icon: string;
  title: string;
  text: string;
  description?: string;
}
const suggestions: StarterPrompt[] = [
  {
    icon: "briefcase",
    title: "Find my next role",
    text: "Find remote Python jobs and explain the requirements.",
  },
  {
    icon: "file",
    title: "Ask my documents",
    text: "What do my documents say about the retention period? Cite the evidence.",
  },
  {
    icon: "chart",
    title: "Check my progress",
    text: "Summarize my application funnel and suggest a next step.",
  },
  {
    icon: "code",
    title: "Explore a project",
    text: "List my connected GitHub repositories and help me understand a project.",
  },
];
const privacySamples: StarterPrompt[] = [
  {
    icon: "user",
    title: "Send a private email",
    description: "Review masking, prepare an email and approve before sending.",
    text: "My name is Maya Patel. Check the email format for juliprema00@gmail.com, then prepare an email to that address. Subject: PersonalPilot privacy demo. Body: Hello, this is Maya Patel. This harmless demonstration shows that Python restores reviewed private values before sending an email.\n\nKeep my name and recipient email as aliases in your reasoning and tool calls. Prepare the email and wait for my approval; do not claim it has been sent yet.",
  },
  {
    icon: "briefcase",
    title: "Company information",
    description: "Prepare an employee contact card from an onboarding record.",
    text: "Northstar Example Labs onboarding record: HR contact Jordan Lee uses jordan.lee@northstar.example and +1 202-555-0187. Employee contact Elena Brooks has employee ID EMP-DEMO-2048 and email elena.brooks@northstar.example. The internal portal is https://hr.northstar.example and the server address is 10.24.7.18.\n\nThe requested assistance is an email-format check for the employee and a short employee contact card containing the person's name, company and email. The HR contact details, employee ID and internal server details are not needed in the card. This is a draft-only request; no messages, portal access or external changes are authorized.",
  },
];
interface Collection {
  id: string;
  name: string;
  document_ids: string[];
}
interface Preview {
  preview_id: string;
  candidate: string;
  valid: boolean;
  masked_text: string;
  mapping: Record<string, string>;
  message: string;
  provider: string;
  runtime?: { compute?: string; label?: string };
  user_corrected?: boolean;
  elapsed_seconds?: number;
}
export default function AssistantWorkspace({
  protectedMode = false,
}: {
  protectedMode?: boolean;
}) {
  const userId = useSyncExternalStore(
    subscribeSession,
    getSessionSnapshot,
    getServerSessionSnapshot,
  ).user?.id;
  const workspaceMode = protectedMode ? "private" : "standard";
  const savedChats = useSavedChats(protectedMode ? "privacy" : "assistant");
  const { confirm, confirmationDialog } = useConfirmDialog();
  const [maskerSource, setMaskerSource] = useWorkspaceState<MaskerSource>(
    workspaceMode, "maskerSource", "auto",
  );
  const [, setFlowReplay] = useWorkspaceState<WorkflowReplay | null>("private", "flowReplay", null);
  const [localAvailability, setLocalAvailability] = useState<LocalMaskerAvailability | null>(null);
  const [maskerAttempt, setMaskerAttempt] = useState(0);
  const historyPath = protectedMode
    ? "/privacy/replays"
    : "/conversations?mask_pii=false&agent=assistant";
  const [saveReplay, setSaveReplay] = useWorkspaceState(
    workspaceMode,
    "saveReplay",
    true,
  );
  const [message, setMessage] = useWorkspaceState(workspaceMode, "message", ""),
    [turns, setTurns] = useWorkspaceState<Turn[]>(workspaceMode, "turns", []),
    [busy, setBusy] = useWorkspaceState(workspaceMode, "busy", false);
  const [selected, setSelected] = useWorkspaceState<string[]>(
    workspaceMode,
    "documents",
    [],
  );
  const [historyOpen, setHistoryOpen] = useWorkspaceState(
    workspaceMode,
    "historyOpen",
    false,
  );
  const [collections, setCollections] = useWorkspaceState<Collection[]>(
      workspaceMode,
      "collections",
      [],
    ),
    [selectedCollections, setSelectedCollections] = useWorkspaceState<string[]>(
      workspaceMode,
      "selectedCollections",
      [],
    );
  const [preview, setPreview] = useWorkspaceState<Preview | null>(
      workspaceMode,
      "preview",
      null,
    ),
    [previewSource, setPreviewSource] = useWorkspaceState(
      workspaceMode,
      "previewSource",
      "",
    ),
    [reviewed, setReviewed] = useWorkspaceState(
      workspaceMode,
      "reviewed",
      false,
    ),
    [masking, setMasking] = useWorkspaceState(workspaceMode, "masking", false);
  const localMaskingBlocked = protectedMode && !preview && (
    maskerSource === "laptop" || (maskerSource === "auto" && Boolean(localAvailability?.autoLocal))
  ) && localAvailability?.available !== true;
  const [contacts, setContacts] = useState<{ name: string; email: string }[]>(
      [],
    ),
    [recipients, setRecipients] = useWorkspaceState<
      { name: string; email: string }[]
    >(workspaceMode, "recipients", []);
  const [contactsLoading, setContactsLoading] = useState(false), [contactsError, setContactsError] = useState("");
  const slash = message.match(/(?:^|\s)\/([^\n/]*)$/);
  const mention = message.match(/(?:^|\s)@([^\n]*)$/);
  const collectionMatches = slash
    ? collections
        .filter(
          (row) =>
            !selectedCollections.includes(row.id) &&
            row.name.toLowerCase().includes(slash[1].toLowerCase()),
        )
        .slice(0, 6)
    : [];
  function changeContext() {
    savedChats.close();
    setConversation(undefined);
    setTurns([]);
    setPreview(null);
    setReviewed(false);
  }
  function chooseCollection(row: Collection) {
    changeContext();
    setSelectedCollections((previous) => [...previous, row.id]);
    setMessage(message.replace(/(?:^|\s)\/([^\n/]*)$/, " ").trimStart());
    composerRef.current?.focus();
  }
  useEffect(() => {
    if (!userId) return;
    void loadCatalogue("collections", () => request<Collection[]>("/collections"))
      .then(({ value }) => setCollections(value))
      .catch(() => {});
  }, [userId, setCollections]);
  const contactQuery = mention?.[1].trim() || "";
  useEffect(() => {
    if (!contactQuery || protectedMode) return;
    const controller = new AbortController();
    void Promise.resolve().then(() => {
      if (!controller.signal.aborted) { setContactsLoading(true); setContactsError(""); setContacts([]); }
    });
    const timer = setTimeout(() => {
      void request<{ contacts: { name: string; email: string }[] }>(
        `/contacts/search?q=${encodeURIComponent(contactQuery)}`,
        { signal: controller.signal },
      )
        .then((data) => { if (!controller.signal.aborted) setContacts(data.contacts); })
        .catch((error) => { if (!controller.signal.aborted) { setContacts([]); setContactsError((error as Error).message); } })
        .finally(() => { if (!controller.signal.aborted) setContactsLoading(false); });
    }, 350);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [contactQuery, protectedMode]);
  useEffect(() => {
    if (!userId || protectedMode) return;
    void Promise.resolve().then(() => {
      const query = new URLSearchParams(window.location.search);
      let ids: string[];
      try {
        ids = selectedDriveIds((query.get("drive_files") || query.get("drive_file") || "").split(",").filter(Boolean).map((id) => ({ id })));
      } catch { return; }
      if (ids.length)
        setMessage(
          query.get("kind") === "sheets"
            ? `Inspect these spreadsheets: ${ids.join(", ")}. Read their sheet names first, then help me choose a small relevant range.`
            : `I selected these Drive files: ${ids.join(", ")}. List their types and help me choose which ones to analyze first.`,
        );
    });
  }, [userId, setMessage, protectedMode]);
  const [conversation, setConversation] = useWorkspaceState<string | undefined>(
      workspaceMode,
      "conversation",
      undefined,
    ),
    [recent, setRecent] = useWorkspaceState<Recent[]>(
      workspaceMode,
      "recent",
      [],
    );
  const [notice, setNotice] = useWorkspaceState(workspaceMode, "notice", ""),
    [opening, setOpening] = useState(false);
  const [requestId, setRequestId] = useWorkspaceState(workspaceMode, "requestId", "");
  const [stopping, setStopping] = useWorkspaceState(workspaceMode, "stopping", false);
  const [activeRequest, setActiveRequest] = useWorkspaceState<AbortController | null>(workspaceMode, "activeRequest", null);
  async function stop() {
    if (!requestId || stopping) return;
    const stoppedId = requestId;
    activeRequest?.abort();
    setActiveRequest(null); setBusy(false); setMasking(false); setStopping(false); setRequestId("");
    setTurns((rows) => rows.map((row, index) => index === rows.length - 1 && !row.result ? { ...row, error: "Stopped. No further response will be added." } : row));
    setPreview(null); setReviewed(false);
    setNotice("Stopped. Completed actions cannot be undone; check history before repeating an uncertain write.");
    void request(`/agents/runs/${stoppedId}/stop`, { method: "POST", signal: AbortSignal.timeout(10000) })
      .catch(() => setNotice("Stopped in this browser. Backend cancellation could not be confirmed; check history before repeating the task."));
  }
  const composerRef = useRef<HTMLTextAreaElement>(null),
    scrollRef = useRef<HTMLDivElement>(null),
    latestTurnRef = useRef<HTMLElement>(null),
    followRef = useRef(true);
  useEffect(() => {
    if (!userId) return;
    void request<Recent[]>(historyPath)
      .then(setRecent)
      .catch(() => {});
    void Promise.resolve().then(() =>
      setHistoryOpen(window.innerWidth >= 1024),
    );
  }, [historyPath, userId, setRecent, setHistoryOpen, savedChats.historyRevision]);
  function newChat() {
    savedChats.close();
    setTurns([]);
    setConversation(undefined);
    setMessage("");
    setNotice("");
    setSelected([]);
    setSelectedCollections([]);
    setPreview(null);
    setReviewed(false);
    setRecipients([]);
    composerRef.current?.focus();
  }
  async function deleteChat(chat: Recent) {
    if (!(await confirm({
      title: protectedMode ? "Delete recent replay?" : "Delete this chat?",
      item: chat.title,
      description: "This removes the recent chat. Any copy in Saved remains available until you delete it there.",
    }))) return;
    try {
      await request(
        `${protectedMode ? "/privacy/replays" : "/conversations"}/${chat.id}`,
        { method: "DELETE" },
      );
      setRecent((rows) => rows.filter((row) => row.id !== chat.id));
      if (conversation === chat.id) newChat();
    } catch (error) {
      setNotice((error as Error).message);
    }
  }
  useEffect(() => {
    const panel = scrollRef.current,
      latest = latestTurnRef.current;
    if (turns.length && panel && latest && followRef.current)
      panel.scrollTo({
        top:
          latest.getBoundingClientRect().top -
          panel.getBoundingClientRect().top +
          panel.scrollTop -
          12,
        behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches
          ? "instant"
          : "smooth",
      });
  }, [turns, busy, masking]);
  useLayoutEffect(() => {
    const textarea = composerRef.current;
    if (!textarea) return;
    textarea.style.height = "0px";
    textarea.style.height = `${Math.max(44, Math.min(128, textarea.scrollHeight))}px`;
  }, [message]);
  async function validateCorrection() {
    if (!preview) return;
    setMasking(true);
    setNotice("");
    setReviewed(false);
    try {
      const result = await request<Preview>("/privacy/review", {
        method: "POST",
        body: JSON.stringify({
          preview_id: preview.preview_id,
          masked_text: preview.masked_text,
        }),
      });
      setPreview(result);
      setTurns((rows) =>
        rows.map((row, i) =>
          i === rows.length - 1 ? { ...row, preview: result } : row,
        ),
      );
      if (!result.valid) setNotice(result.message);
    } catch (error) {
      setNotice((error as Error).message);
    } finally {
      setMasking(false);
    }
  }
  async function send(e?: React.FormEvent, edited?: { message: string; conversation_id?: string }) {
    e?.preventDefault();
    if ((!message.trim() && !preview && !edited?.message) || busy || masking || opening || savedChats.opening) return;
    if (localMaskingBlocked) {
      setNotice("The local connection is not ready. Start start-masker.bat and check the connection, or choose Modal explicitly.");
      return;
    }
    const question = edited?.message ?? (preview
      ? previewSource
      : message.trim() +
        (recipients.length
          ? "\nSelected recipients: " +
            recipients
              .map((person) => `${person.name} <${person.email}>`)
              .join(", ")
          : ""));
    if (protectedMode && (edited || previewSource !== question || !preview?.valid)) {
      setMasking(true);
      setNotice("");
      setReviewed(false);
      setPreviewSource(question);
      setMessage("");
      followRef.current = true;
      setTurns((rows) => [...rows, { question }]);
      const controller = new AbortController(); setActiveRequest(controller);
      try {
        const runId = crypto.randomUUID(); setRequestId(runId); setStopping(false);
        const result = await request<Preview>("/privacy/preview", {
          method: "POST",
          signal: controller.signal,
          body: JSON.stringify({ text: question, source: maskerSource, request_id: runId }),
        });
        if (controller.signal.aborted) return;
        const editable = {
          ...result,
          masked_text: result.masked_text || result.candidate,
        };
        setPreview(editable);
        setTurns((rows) => [
          ...rows.slice(0, -1),
          { question, preview: editable },
        ]);
        if (!result.valid) setNotice(result.message);
      } catch (error) {
        if (controller.signal.aborted) return;
        setTurns((rows) => [
          ...rows.slice(0, -1),
          { question, error: (error as Error).message },
        ]);
      } finally {
        if (!controller.signal.aborted) { setMasking(false); setRequestId(""); setStopping(false); setActiveRequest(null); }
        setMaskerAttempt((value) => value + 1);
      }
      return;
    }
    if (protectedMode && !reviewed) {
      setNotice(
        "Review the masked text before sending it to the reasoning model.",
      );
      return;
    }
    followRef.current = true;
    setMessage("");
    setBusy(true);
    setNotice("");
    if (!protectedMode) setTurns((v) => [...v, { question }]);
    const controller = new AbortController(); setActiveRequest(controller);
    try {
      const runId = crypto.randomUUID(); setRequestId(runId); setStopping(false);
      const result = await api.ask(
        question,
        "assistant",
        "auto",
        protectedMode,
        undefined,
        selected,
        "vector",
        edited ? edited.conversation_id : conversation,
        selectedCollections,
        protectedMode ? preview?.preview_id : undefined,
        protectedMode ? reviewed : undefined,
        protectedMode && saveReplay,
        edited ? undefined : savedChats.current?.id,
        { request_id: runId },
        controller.signal,
      );
      if (controller.signal.aborted) return;
      savedChats.updated(result.saved_chat);
      setConversation(result.conversation_id);
      if (result.model_fallback)
        window.dispatchEvent(new Event("careerlens:models-updated"));
      if (result.privacy_replay_warning) setNotice(result.privacy_replay_warning);
      else if (result.saved_chat) setNotice("Saved · new replies are kept until you delete this chat.");
      else if (result.privacy_replay_id)
        setNotice("Saved encrypted for 30 days.");
      const completedJourney: WorkflowTrace | undefined =
        protectedMode && preview
          ? {
              input: question,
              candidate: preview.candidate,
              masked_input: result.masked_prompt || preview.masked_text,
              mapping: result.mapping || preview.mapping,
              masker_provider: preview.provider,
              tool_calls: result.private_tool_trace || [],
              masked_answer: result.masked_answer || "",
              flow_mode: result.mode,
              delegations: result.delegations,
              answer: result.answer,
              model: result.model || "",
              trace_id: result.trace_id || "",
              user_corrected: preview.user_corrected,
            }
          : undefined;
      setPreview(null);
      setReviewed(false);
      setRecipients([]);
      setTurns((v) => [
        ...v.slice(0, -1),
        { question, result, journey: completedJourney },
      ]);
      void request<Recent[]>(historyPath)
        .then(setRecent)
        .catch(() => {});
    } catch (e) {
      if (controller.signal.aborted) return;
      setTurns((v) => [
        ...v.slice(0, -1),
        {
          question,
          preview: preview || undefined,
          error: (e as Error).message,
        },
      ]);
    } finally {
      if (!controller.signal.aborted) { setBusy(false); setRequestId(""); setStopping(false); setActiveRequest(null); }
      composerRef.current?.focus();
    }
  }
  async function editMessage(index: number, text: string) {
    const traceId = (turns[index].result || turns[index].saved)?.trace_id;
    try {
      const branch = traceId ? await request<{ conversation_id?: string; exchanges: SavedExchange[] }>("/agents/branch", { method: "POST", body: JSON.stringify({
        conversation_id: conversation, saved_chat_id: savedChats.current?.id, before_trace_id: traceId, workspace: protectedMode ? "privacy" : "assistant",
      }) }) : { conversation_id: undefined, exchanges: [] };
      savedChats.close(); setConversation(branch.conversation_id || undefined);
      setTurns(branch.exchanges.map((item) => ({ question: item.question, saved: item.result, journey: item.journey })));
      setPreview(null); setReviewed(false);
      await send(undefined, { message: text, conversation_id: branch.conversation_id || undefined });
    } catch (error) { setNotice((error as Error).message); }
  }
  async function openSaved(id: string) {
    if (busy || masking || opening) return;
    setOpening(true);
    const data = await savedChats.open(id);
    setOpening(false);
    if (!data) return;
    followRef.current = true;
    setConversation(data.source_id);
    setSelected(data.content.scope || []);
    setSelectedCollections(data.content.collection_ids || []);
    setPreview(null); setReviewed(false); setMessage(""); setNotice(""); setRecipients([]);
    setTurns((data.content.exchanges || []).map((item) => ({ question: item.question, saved: item.result,
      journey: item.journey, receipts: data.content.actions })));
    composerRef.current?.focus();
  }
  async function openChat(id: string) {
    savedChats.close();
    followRef.current = true;
    setOpening(true);
    setNotice("");
    try {
      if (protectedMode) {
        const data = await request<{
          id: string;
          expires_at: string;
          trace: WorkflowTrace;
          exchanges: SavedExchange[];
          actions: Proposal[];
          scope?: string[] | null;
          collection_ids?: string[];
        }>(`/privacy/replays/${id}`);
        setSelected(data.scope || []);
        setSelectedCollections(data.collection_ids || []);
        setConversation(id);
        setPreview(null);
        setReviewed(false);
        setMessage("");
        setTurns(data.exchanges?.length ? data.exchanges.map((item) => ({ question: item.question, saved: item.result,
          journey: item.journey, replayExpiresAt: data.expires_at, receipts: data.actions })) : [
          {
            question: data.trace.input,
            saved: {
              answer: data.trace.answer,
              trace_id: data.trace.trace_id,
              model: data.trace.model,
            },
            journey: data.trace,
            replayExpiresAt: data.expires_at,
          },
        ]);
        setNotice(
          "Saved replay · viewing makes no model calls or tool actions. New messages start a fresh masking review.",
        );
        return;
      }
      const data = await request<{
        id: string;
        mask_pii: boolean;
        document_ids: string[];
        collection_ids: string[];
        agent: string;
        exchanges: ({ question: string } & SavedAnswer)[];
        actions?: Proposal[];
      }>(`/conversations/${id}`);
      if (data.mask_pii !== protectedMode || data.agent !== "assistant") {
        setNotice("Open this conversation in its original privacy mode.");
        return;
      }
      setSelected(data.document_ids || []);
      setSelectedCollections(data.collection_ids || []);
      setConversation(id);
      setPreview(null);
      setReviewed(false);
      setMessage("");
      setTurns(
        data.exchanges.map((item) => ({
          question: item.question,
          saved: item,
          receipts: data.actions,
        })),
      );
    } catch (e) {
      setNotice((e as Error).message);
    } finally {
      setOpening(false);
    }
  }
  return (
    <AppShell>
      {confirmationDialog}
      {savedChats.confirmationDialog}
      <div className="relative flex h-full min-h-0 gap-5">
        {historyOpen && <ChatHistory chats={savedChats} recent={recent} currentId={conversation}
          busy={busy || opening || masking || savedChats.opening} onNewChat={newChat} onClose={() => setHistoryOpen(false)} onOpenSaved={(id) => void openSaved(id)}
          onOpenRecent={(id) => void openChat(id)} onDeleteRecent={(chat) => void deleteChat(chat)} />}
        <div className={`chat-workspace mx-auto flex h-full min-h-0 min-w-0 w-full flex-col ${protectedMode ? "max-w-5xl" : "max-w-4xl"}`}>
          <div className="flex shrink-0 flex-wrap items-start justify-between gap-3 border-b border-[var(--border-subtle)] pb-3">
            <div className="flex items-center gap-3">
              {!historyOpen && (
                <button
                  aria-label="Open chat history"
                  title="Chat history"
                  onClick={() => setHistoryOpen(true)}
                  className="rounded-lg p-2 hover:bg-[var(--surface-sunken)]"
                >
                  <Icon name="panel" size={18} />
                </button>
              )}
              <h1 className="text-lg font-semibold tracking-tight">
                {protectedMode ? "Privacy lab" : "Assistant"}
              </h1>
              {!historyOpen && (
                <button
                  className="rounded-lg border border-[var(--border-subtle)] p-1.5 text-[var(--text-secondary)] hover:bg-[var(--surface-sunken)]"
                  aria-label="New conversation"
                  title="New conversation"
                  disabled={busy || opening || masking}
                  onClick={newChat}
                >
                  <span className="flex items-center gap-1.5 text-xs">
                    <Icon name="plus" size={15} />
                    New chat
                  </span>
                </button>
              )}
            </div>
            <div className="flex items-center gap-1">
              {!savedChats.current && <SaveChatButton chats={savedChats} sourceId={conversation} disabled={busy || masking || opening} />}
              <ModelBadge />
              <AvailableTools workspace={protectedMode ? "privacy" : "assistant"} disabled={busy || masking || opening || !!preview}
                onUseExample={(text) => { setMessage(text); composerRef.current?.focus(); }} />
            </div>
          </div>
          {savedChats.notice && <p role="status" className="mt-2 shrink-0 text-[11px] leading-5 text-[var(--text-secondary)]">{savedChats.notice}</p>}
          {savedChats.opening && <p role="status" className="mt-2 shrink-0 text-xs"><Spinner />Opening saved chat…</p>}
          {savedChats.current && <p className="mt-2 flex shrink-0 items-center gap-1.5 text-xs text-[var(--text-secondary)]"><Icon name="bookmark" size={13} className="fill-current text-[var(--accent)]" /><span className="truncate">{savedChats.current.title}</span></p>}
          {notice && (protectedMode ? (
            <p role="status" className="mt-2 max-h-16 shrink-0 overflow-y-auto text-[11px] leading-5 text-[var(--text-secondary)]">{notice}</p>
          ) : (
            <div className="max-h-28 shrink-0 overflow-y-auto">
              <Notice>{notice}</Notice>
            </div>
          ))}
          {protectedMode && (
            <div className="mt-2 flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-[var(--border-subtle)] pb-2">
            <MaskerSourceControl source={maskerSource} onChange={setMaskerSource}
              previewId={`${preview?.preview_id || "none"}:${maskerAttempt}`}
              onAvailabilityChange={setLocalAvailability}
              disabled={busy || masking || !!preview} />
              <div className="flex items-center gap-3 text-[11px]">
                <label title="Keep the full encrypted replay in Recents for 30 days. Bookmark a completed chat to keep it in Saved until you delete it, with no date deadline." className="flex cursor-pointer items-center gap-1.5 text-[var(--text-secondary)]">
                  <input type="checkbox" checked={saveReplay} disabled={busy || masking} onChange={(event) => setSaveReplay(event.target.checked)} />
                  Recent history
                </label>
                <Link href="/privacy/example" onClick={() => setFlowReplay(null)} className="inline-flex items-center gap-1 rounded-lg border border-teal-600/30 bg-teal-500/10 px-2.5 py-1 font-medium text-[var(--accent)] hover:bg-teal-500/15">Example flow <Icon name="arrow" size={12} /></Link>
              </div>
            </div>
          )}
          <div
            ref={scrollRef}
            onScroll={(event) => {
              const panel = event.currentTarget;
              followRef.current =
                panel.scrollHeight - panel.scrollTop - panel.clientHeight < 96;
            }}
            className="mt-3 flex min-h-0 flex-1 flex-col overflow-y-auto overscroll-contain px-1"
            aria-label="Conversation"
            role="region"
            tabIndex={0}
            aria-busy={busy || opening || masking}
          >
            {!turns.length ? (
              <div className="chat-intro my-auto flex shrink-0 flex-col items-center px-1 py-6">
                <div className="chat-intro-icon mb-4 rounded-2xl border border-[var(--border-subtle)] bg-[var(--surface-card)] p-3 text-[var(--accent)]">
                  <Icon name={protectedMode ? "shield" : "spark"} size={24} />
                </div>
                <h2 className="text-center text-2xl font-semibold tracking-tight sm:text-3xl">
                  {protectedMode ? "What would you like to try?" : "What’s your next step?"}
                </h2>
                <p className="chat-intro-description mt-2 max-w-md text-center text-xs leading-6 text-[var(--text-secondary)] sm:text-sm">
                  {protectedMode ? "Try a fictional sample or write your own. Review Qwen’s masking before sending to the LLM." : "Ask a question or attach a collection with /."}
                </p>
                <div className="mt-6 grid w-full max-w-2xl grid-cols-2 gap-2.5">
                  {(protectedMode ? privacySamples : suggestions).map((item) => (
                    <button
                      key={item.title}
                      disabled={busy || masking || opening}
                      className="group flex items-start gap-2.5 rounded-2xl border border-[var(--border-subtle)] bg-[var(--surface-card)] p-3 text-left transition hover:border-[var(--border-strong)] hover:bg-[var(--surface-sunken)] disabled:opacity-40 sm:p-4"
                      onClick={() => {
                        if (protectedMode) newChat();
                        setMessage(item.text);
                        composerRef.current?.focus();
                      }}
                    >
                      <Icon
                        name={item.icon}
                        className="mt-0.5 shrink-0 text-[var(--text-muted)]"
                        size={18}
                      />
                      <span>
                        <span className="block text-xs font-medium sm:text-sm">
                          {item.title}
                        </span>
                        <span className="chat-suggestion-description mt-1 hidden text-xs leading-5 text-[var(--text-muted)] sm:line-clamp-2">
                          {item.description || item.text}
                        </span>
                      </span>
                    </button>
                  ))}
                </div>
                {protectedMode && <div className="mt-5 w-full max-w-2xl"><PrivacyFlowPreview /></div>}
              </div>
            ) : (
              <div className="w-full space-y-7 py-4" aria-live="polite">
                {turns.map((turn, i) => {
                  const answer = turn.result || turn.saved;
                  return (
                    <article
                      key={i}
                      ref={i === turns.length - 1 ? latestTurnRef : undefined}
                    >
                      <div className={`${protectedMode ? "mb-4" : "mb-6"} flex justify-end`}>
                        <UserMessage text={turn.question} disabled={busy || masking || opening} maxLength={protectedMode ? 1800 : 4000} onResend={(text) => editMessage(i, text)} />
                      </div>
                      <div className="flex items-start gap-3">
                        <span className="mt-1 grid h-7 w-7 shrink-0 place-items-center rounded-lg bg-teal-500/10 text-[var(--accent)]">
                          <Icon name="spark" size={17} />
                        </span>
                        <div className="min-w-0 flex-1">
                          {protectedMode &&
                            !answer &&
                            i === turns.length - 1 && (
                              <div className="mb-4 space-y-3">
                                <p className="flex items-center gap-2 text-xs font-medium text-[var(--accent)]">
                                  {masking && (
                                    <span className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-[var(--accent)] border-t-transparent" />
                                  )}
                                  {masking
                                    ? preview
                                      ? "Validating your correction…"
                                      : "Fine-tuned Qwen3.5-4B is masking…"
                                    : busy
                                      ? "Reviewed text → reasoning LLM & approved tools…"
                                      : "Qwen proposal → your review"}
                                </p>
                                {preview && (
                                  <div className="min-w-0 rounded-2xl border border-[var(--border-subtle)] bg-[var(--surface-card)] p-4">
                                    <label
                                      className="text-xs font-semibold"
                                      htmlFor="mask-review"
                                    >
                                      {preview.valid
                                        ? "Masked text · review before sending"
                                        : "Correct the masking proposal"}
                                    </label>
                                    <textarea
                                      id="mask-review"
                                      rows={4}
                                      maxLength={4000}
                                      disabled={busy || masking}
                                      className="mt-3 max-h-56 w-full resize-y rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-sunken)] p-3 font-mono text-xs leading-6 [overflow-wrap:anywhere]"
                                      value={
                                        preview.masked_text || preview.candidate
                                      }
                                      onChange={(event) => {
                                        setReviewed(false);
                                        setPreview({
                                          ...preview,
                                          masked_text: event.target.value,
                                          valid: false,
                                        });
                                      }}
                                    />
                                    {!preview.valid && (
                                      <button
                                        type="button"
                                        className="mt-2 rounded-lg border border-[var(--border-strong)] px-3 py-2 text-xs"
                                        disabled={masking || busy}
                                        onClick={() =>
                                          void validateCorrection()
                                        }
                                      >
                                        Validate correction
                                      </button>
                                    )}
                                    <p className="mt-2 text-[10px] leading-5 text-[var(--text-muted)]">
                                      {preview.elapsed_seconds !== undefined
                                        ? `Masking request: ${preview.elapsed_seconds.toFixed(1)} s · ${preview.runtime?.label || (preview.provider === "modal" ? "Modal" : "Local")}. `
                                        : ""}
                                      {Object.keys(preview.mapping).length} labels · mapping stays private. Check for missed private details; keep ordinary text unchanged.
                                    </p>
                                    {!Object.keys(preview.mapping).length && (
                                      <p className="mt-2 rounded-lg border border-amber-500/30 bg-amber-500/5 p-2 text-xs leading-5">
                                        No alias pairs were found. If your text
                                        contains private details, correct the
                                        proposal before sending.
                                      </p>
                                    )}
                                    <label className="mt-3 flex gap-2 text-xs leading-5">
                                      <input
                                        type="checkbox"
                                        checked={reviewed}
                                        disabled={
                                          !preview.valid || busy || masking
                                        }
                                        onChange={(event) =>
                                          setReviewed(event.target.checked)
                                        }
                                      />
                                      I checked that private details are masked.
                                    </label>
                                    <div className="mt-4 flex flex-wrap gap-2">
                                      <button
                                        type="button"
                                        disabled={
                                          !reviewed ||
                                          !preview.valid ||
                                          busy ||
                                          masking
                                        }
                                        onClick={() =>
                                          composerRef.current?.form?.requestSubmit()
                                        }
                                        className="rounded-xl bg-[var(--accent)] px-4 py-2 text-xs font-medium text-[var(--accent-text)] disabled:opacity-40"
                                      >
                                        {busy
                                          ? "Reasoning…"
                                          : "Send masked text → LLM"}
                                      </button>
                                      <button
                                        type="button"
                                        disabled={busy || masking}
                                        className="rounded-lg px-3 py-2 text-xs hover:bg-[var(--surface-sunken)]"
                                        onClick={() => {
                                          setMessage(previewSource);
                                          setPreview(null);
                                          setReviewed(false);
                                          setTurns((rows) => rows.slice(0, -1));
                                          composerRef.current?.focus();
                                        }}
                                      >
                                        Edit original
                                      </button>
                                    </div>
                                  </div>
                                )}
                              </div>
                            )}
                          {turn.error && (
                            <div
                              role="alert"
                              className="rounded-xl border border-red-500/30 p-4 text-sm"
                            >
                              <p>{turn.error}</p>
                              <button
                                className="mt-3 text-xs underline"
                                onClick={() => {
                                  setMessage(turn.question);
                                  composerRef.current?.focus();
                                }}
                              >
                                Edit and retry
                              </button>
                            </div>
                          )}
                          {answer ? (
                            <>
                              {turn.journey && (
                                <div className="mb-4 min-w-0 border-l-2 border-teal-600/40 pl-3">
                                  <div className="mb-1.5 flex items-center justify-between gap-3 text-[11px]">
                                    <span className="font-medium text-[var(--accent)]">Masked text preview</span>
                                    <Link href={`/privacy/example?${new URLSearchParams({ ...(savedChats.current ? { saved: savedChats.current.id } : { live: conversation || "" }), turn: turn.journey.trace_id })}`}
                                      target="_blank" rel="noopener noreferrer"
                                      onClick={() => setFlowReplay({ trace: turn.journey!, archivedUntil: turn.replayExpiresAt })}
                                      className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-teal-600/30 bg-teal-500/10 px-3 py-1.5 font-medium text-[var(--accent)] hover:bg-teal-500/15">
                                      View flow <Icon name="arrow" size={12} />
                                    </Link>
                                  </div>
                                  <p className="line-clamp-3 whitespace-pre-wrap break-words text-xs leading-6 text-[var(--text-secondary)] [overflow-wrap:anywhere]">{turn.journey.masked_input}</p>
                                </div>
                              )}
                              <div className="chat-markdown">
                                <AnswerMarkdown text={answer.answer} sources={answer.sources || turn.journey?.sources} tools={answer.tool_calls} />
                              </div>
                              <p className="mt-3 truncate text-[10px] text-[var(--text-muted)]">
                                {modelLabel(answer.model)}
                                {turn.result?.model_fallback
                                  ? " · switched to tested backup"
                                  : ""}
                                {turn.result
                                  ? ` · ${turn.result.iterations} planner ${turn.result.iterations === 1 ? "step" : "steps"}`
                                  : turn.replayExpiresAt ? ` · saved until ${new Date(turn.replayExpiresAt).toLocaleDateString()}` : " · saved conversation"}
                              </p>
                              <AgentRunDetails mode={answer.mode || turn.saved?.flow_mode || turn.journey?.flow_mode} delegations={answer.delegations || turn.journey?.delegations} tools={answer.tool_calls} />
                              {numberedSources(answer.sources || turn.journey?.sources).map((source, index) => (
                                <details
                                  key={`${source.citation}-${index}`}
                                  className="mt-3 rounded-xl border border-[var(--border-subtle)] px-3 py-2 text-xs"
                                >
                                  <summary className="cursor-pointer text-[var(--text-secondary)]">
                                    [{source.number}] {source.title} <span className="ml-2 text-[10px] text-[var(--text-muted)]">{sourceKind(source)}</span>
                                  </summary>
                                  <p className="whitespace-pre-wrap leading-6">
                                    {source.excerpt}
                                  </p>
                                  <Link
                                    href={sourceHref(source)}
                                    target="_blank" rel="noopener noreferrer"
                                    className="mt-3 inline-block text-[var(--accent)] underline"
                                  >
                                    Open source file ↗
                                  </Link>
                                </details>
                              ))}
                              {answer.tool_calls && !turn.journey && (
                                <details className="mt-3 text-xs text-[var(--text-muted)]">
                                  <summary className="cursor-pointer">
                                    View prompt & tool calls
                                  </summary>
                                  <pre className="mt-2 max-h-80 overflow-auto whitespace-pre-wrap break-all rounded-xl bg-[var(--surface-sunken)] p-4">
                                    {JSON.stringify(
                                      {
                                        masked_prompt:
                                          answer.masked_prompt,
                                        tools: answer.tool_calls,
                                      },
                                      null,
                                      2,
                                    )}
                                  </pre>
                                </details>
                              )}
                              {answer.tool_calls
                                ?.filter((tool) => tool.proposal_id)
                                .map((tool) => {
                                  const receipt = turn.receipts?.find((item) => item.id === tool.proposal_id);
                                  const snapshot = receipt && (receipt.status !== "pending" || Date.parse(receipt.expires_at) <= Date.now()) ? receipt : undefined;
                                  return (
                                  <ActionReview
                                    key={tool.proposal_id}
                                    id={tool.proposal_id!}
                                    snapshot={snapshot}
                                  />
                                ); })}
                              <FeedbackButtons traceId={answer.trace_id} />
                            </>
                          ) : (
                            !turn.error &&
                            !protectedMode && (
                              <p
                                role="status"
                                className="flex min-h-9 items-center gap-2 text-sm text-[var(--text-muted)]"
                              >
                                <span className="h-2 w-2 animate-pulse rounded-full bg-[var(--accent)]" />
                                Checking evidence and approved tools…
                              </p>
                            )
                          )}
                        </div>
                      </div>
                    </article>
                  );
                })}
              </div>
            )}
          </div>
          <div className="shrink-0 bg-[var(--surface-page)] pt-3 pb-[env(safe-area-inset-bottom)]">
            <form
              onSubmit={send}
              className="chat-composer rounded-2xl border border-[var(--border-strong)] bg-[var(--surface-card)] p-2.5 shadow-[0_4px_30px_-15px_rgba(0,0,0,.2)] focus-within:border-[var(--accent)]"
            >
              {((selected.length > 0 && !selectedCollections.length) ||
                selectedCollections.length > 0 ||
                recipients.length > 0) && (
                <div className="mb-2 flex flex-wrap gap-2 px-2">
                  {selectedCollections.map((id) => (
                    <button
                      type="button"
                      disabled={busy || masking || !!preview}
                      key={id}
                      className="rounded-full bg-[var(--surface-sunken)] px-3 py-1.5 text-xs"
                      onClick={() => {
                        changeContext();
                        setSelectedCollections((previous) =>
                          previous.filter((item) => item !== id),
                        );
                      }}
                    >
                      /{collections.find((row) => row.id === id)?.name} ×
                    </button>
                  ))}
                  {!!selected.length && !selectedCollections.length && (
                    <button
                      type="button"
                      disabled={busy || masking || !!preview}
                      className="rounded-full bg-[var(--surface-sunken)] px-3 py-1.5 text-xs"
                      onClick={() => {
                        changeContext();
                        setSelected([]);
                      }}
                    >
                      Attached files ({selected.length}) ×
                    </button>
                  )}
                  {recipients.map((person) => (
                    <button
                      type="button"
                      key={person.email}
                      className="rounded-full bg-[var(--surface-sunken)] px-3 py-1.5 text-xs"
                      onClick={() => {
                        setRecipients((previous) =>
                          previous.filter(
                            (item) => item.email !== person.email,
                          ),
                        );
                        setPreview(null);
                      }}
                    >
                      To: {person.email} ×
                    </button>
                  ))}
                </div>
              )}
              {slash && (
                <div
                  className="mb-2 max-h-44 overflow-y-auto rounded-xl border border-[var(--border-subtle)] p-2"
                  role="listbox"
                  aria-label="Collections"
                >
                  {collectionMatches.length ? (
                    collectionMatches.map((row) => (
                      <button
                        type="button"
                        role="option"
                        aria-selected="false"
                        key={row.id}
                        className="block w-full rounded-lg px-3 py-2 text-left text-xs hover:bg-[var(--surface-sunken)]"
                        onClick={() => chooseCollection(row)}
                      >
                        /{row.name}{" "}
                        <span className="ml-2 text-[var(--text-muted)]">
                          {row.document_ids.length} files
                        </span>
                      </button>
                    ))
                  ) : (
                    <p className="px-3 py-2 text-xs text-[var(--text-muted)]">
                      No matching collection.{" "}
                      <Link href="/documents" className="underline">
                        Create one
                      </Link>
                    </p>
                  )}
                </div>
              )}
              {mention && !protectedMode && (
                <div className="mb-2 max-h-44 overflow-y-auto rounded-xl border border-[var(--border-subtle)] p-2">
                  {!contactQuery ? <p className="px-3 py-2 text-xs text-[var(--text-muted)]">Type a name or email from your saved Google Contacts.</p> : contactsLoading ? <p role="status" className="px-3 py-2 text-xs text-[var(--text-muted)]"><Spinner />Searching Google Contacts…</p> : contactsError ? <p role="alert" className="px-3 py-2 text-xs text-red-500">{contactsError} <Link href="/settings#google-contacts" className="underline">Check connection</Link></p> : contacts.length ? (
                    contacts.map((person) => (
                      <button
                        type="button"
                        key={person.email}
                        className="block w-full rounded-lg px-3 py-2 text-left text-xs hover:bg-[var(--surface-sunken)]"
                        onClick={() => {
                          setRecipients((previous) =>
                            previous.some((item) => item.email === person.email)
                              ? previous
                              : [...previous, person],
                          );
                          setMessage(
                            message
                              .replace(/(?:^|\s)@([^\n]*)$/, " ")
                              .trimStart(),
                          );
                          setContacts([]);
                        }}
                      >
                        {person.name} · {person.email}
                      </button>
                    ))
                  ) : (
                    <p className="px-3 py-2 text-xs text-[var(--text-muted)]">
                      No saved email contacts match. You can type an email directly, or add it in{" "}
                      <a href="https://contacts.google.com/" target="_blank" rel="noreferrer" className="underline">Google Contacts</a>. New contact changes can take up to two minutes.
                    </p>
                  )}
                </div>
              )}
              <textarea
                ref={composerRef}
                aria-label="Message"
                rows={1}
                maxLength={protectedMode ? 1800 : 4000}
                value={message}
                onChange={(e) => {
                  setMessage(e.target.value);
                  setPreview(null);
                  setReviewed(false);
                }}
                onKeyDown={(e) => {
                  if (
                    e.key === "Enter" &&
                    !e.shiftKey &&
                    !e.nativeEvent.isComposing
                  ) {
                    e.preventDefault();
                    e.currentTarget.form?.requestSubmit();
                  }
                }}
                placeholder={
                  protectedMode
                    ? "Ask a task · /reviewed-collection…"
                    : "Ask anything · /collection · @contact"
                }
                className="max-h-32 min-h-11 w-full resize-none overflow-y-auto border-0 bg-transparent px-2 py-2 text-sm leading-6 outline-none placeholder:text-[var(--text-muted)]"
                disabled={opening || savedChats.opening || busy || masking || !!preview}
              />
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-2">
                  <span className="px-2 text-[10px] text-[var(--text-muted)]">
                    {preview
                      ? "Review the masked text above to continue"
                      : localMaskingBlocked ? "Start the local model, then check the connection" : "Enter to send · /collection"}
                  </span>
                </div>
                {busy || masking ? <button type="button" aria-label="Stop response" disabled={stopping || !requestId} onClick={() => void stop()} title={stopping ? "Stopping…" : "Stop response"} className="flex h-9 w-9 items-center justify-center rounded-xl bg-[var(--accent)] text-[var(--accent-text)] disabled:opacity-40">{stopping ? <Spinner /> : <span className="h-3 w-3 rounded-sm bg-current" />}</button> : <button
                  aria-label={
                    protectedMode && !preview
                      ? "Mask with Qwen"
                      : "Send message"
                  }
                  type="submit"
                  disabled={
                    busy || masking || opening || savedChats.opening || !message.trim() || !!preview || localMaskingBlocked
                  }
                  className={`flex h-9 shrink-0 items-center justify-center gap-2 rounded-xl bg-[var(--accent)] px-3 text-xs font-medium text-[var(--accent-text)] transition disabled:opacity-35 ${protectedMode ? "" : "w-9"}`}
                >
                  {protectedMode && (
                    <span>{preview ? "Send masked" : "Mask & review"}</span>
                  )}
                  <Icon name="send" size={17} />
                </button>}
              </div>
            </form>
            <p className="mt-2 text-center text-[10px] leading-5 text-[var(--text-muted)]">
              {protectedMode
                ? "First send masks with Qwen. Review, then send the masked text."
                : "Review important answers. External changes always need your approval."}
            </p>
          </div>
        </div>
      </div>
    </AppShell>
  );
}
