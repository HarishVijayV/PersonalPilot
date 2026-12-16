"use client";
import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import Link from "next/link";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import AppShell from "@/components/AppShell";
import Icon from "@/components/Icon";
import ActionReview from "@/components/ActionReview";
import PrivacyJourney, { WorkflowTrace } from "@/components/PrivacyJourney";
import MaskerSourceControl, { LocalMaskerAvailability, MaskerSource } from "@/components/MaskerSourceControl";
import {
  ModelBadge,
  FeedbackButtons,
  Notice,
  modelLabel,
} from "@/components/WorkspaceUI";
import { api, request, AgentAnswer } from "@/lib/api";
import { useWorkspaceState } from "@/lib/useWorkspaceState";
import {
  getSessionSnapshot,
  getServerSessionSnapshot,
  subscribeSession,
} from "@/lib/session";

interface SavedAnswer {
  answer: string;
  trace_id: string;
  model?: string;
}
interface Turn {
  question: string;
  result?: AgentAnswer;
  saved?: SavedAnswer;
  error?: string;
  preview?: Preview;
  journey?: WorkflowTrace;
  replayExpiresAt?: string;
}
interface Recent {
  id: string;
  title: string;
  updated_at: string;
}
const suggestions = [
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
const privacySamples = [
  {
    title: "Personal information",
    text: "Contact Maya Patel at maya.patel@example.com. Her phone number is +1 202-555-0146 and her home address is 42 Example Lane, Sampletown. Her candidate reference is CAND-DEMO-1042.\n\nThis personal profile belongs to a Python developer preparing a job application. The requested assistance is an email-format check and a brief introduction containing the person's name and email. The address, phone number and candidate reference are not needed in the introduction. This is a draft-only request; no messages or external changes are authorized.",
  },
  {
    title: "Company information",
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
  const [maskerSource, setMaskerSource] = useWorkspaceState<MaskerSource>(
    workspaceMode, "maskerSource", "auto",
  );
  const [exampleOpen, setExampleOpen] = useWorkspaceState(workspaceMode, "exampleOpen", true);
  const [samplesOpen, setSamplesOpen] = useState(false);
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
  const slash = message.match(/(?:^|\s)\/([^\n/]*)$/);
  const mention = message.match(/(?:^|\s)@([^@\n]*)$/);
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
    void request<Collection[]>("/collections")
      .then(setCollections)
      .catch(() => {});
  }, [userId, setCollections]);
  const contactQuery = mention?.[1].trim() || "";
  useEffect(() => {
    if (!contactQuery || protectedMode) return;
    const controller = new AbortController();
    const timer = setTimeout(() => {
      void request<{ contacts: { name: string; email: string }[] }>(
        `/contacts/search?q=${encodeURIComponent(contactQuery)}`,
        { signal: controller.signal },
      )
        .then((data) => setContacts(data.contacts))
        .catch(() => setContacts([]));
    }, 350);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [contactQuery, protectedMode]);
  useEffect(() => {
    if (!userId) return;
    void Promise.resolve().then(() => {
      const query = new URLSearchParams(window.location.search),
        fileId = query.get("drive_file");
      if (fileId && /^[A-Za-z0-9_-]{8,200}$/.test(fileId))
        setMessage(
          query.get("kind") === "sheets"
            ? `Inspect spreadsheet ${fileId}: read its sheet names first, then summarize a small relevant range.`
            : `Read Google document ${fileId} and summarize its main points.`,
        );
    });
  }, [userId, setMessage]);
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
  }, [historyPath, userId, setRecent, setHistoryOpen]);
  function newChat() {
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
    if (!window.confirm(`Delete chat “${chat.title}”?`)) return;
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
  async function send(e: React.FormEvent) {
    e.preventDefault();
    if ((!message.trim() && !preview) || busy || masking) return;
    if (localMaskingBlocked) {
      setNotice("The local connection is not ready. Start start-masker.bat and check the connection, or choose Modal explicitly.");
      return;
    }
    const question = preview
      ? previewSource
      : message.trim() +
        (recipients.length
          ? "\nSelected recipients: " +
            recipients
              .map((person) => `${person.name} <${person.email}>`)
              .join(", ")
          : "");
    if (protectedMode && (previewSource !== question || !preview?.valid)) {
      setMasking(true);
      setNotice("");
      setReviewed(false);
      setPreviewSource(question);
      setMessage("");
      followRef.current = true;
      setTurns((rows) => [...rows, { question }]);
      try {
        const result = await request<Preview>("/privacy/preview", {
          method: "POST",
          body: JSON.stringify({ text: question, source: maskerSource }),
        });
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
        setTurns((rows) => [
          ...rows.slice(0, -1),
          { question, error: (error as Error).message },
        ]);
      } finally {
        setMasking(false);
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
    try {
      const result = await api.ask(
        question,
        "assistant",
        "auto",
        protectedMode,
        undefined,
        selected,
        "vector",
        protectedMode ? undefined : conversation,
        selectedCollections,
        protectedMode ? preview?.preview_id : undefined,
        protectedMode ? reviewed : undefined,
        protectedMode && saveReplay,
      );
      setConversation(result.conversation_id);
      if (result.model_fallback)
        window.dispatchEvent(new Event("careerlens:models-updated"));
      if (result.privacy_replay_warning) setNotice(result.privacy_replay_warning);
      else if (result.privacy_replay_id)
        setNotice("Full demo saved encrypted for 30 days. Reopen it from Saved demos.");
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
      setTurns((v) => [
        ...v.slice(0, -1),
        {
          question,
          preview: preview || undefined,
          error: (e as Error).message,
        },
      ]);
    } finally {
      setBusy(false);
      composerRef.current?.focus();
    }
  }
  async function openChat(id: string) {
    followRef.current = true;
    setOpening(true);
    setNotice("");
    try {
      if (protectedMode) {
        const data = await request<{
          id: string;
          expires_at: string;
          trace: WorkflowTrace;
        }>(`/privacy/replays/${id}`);
        setSelected([]);
        setSelectedCollections([]);
        setConversation(id);
        setPreview(null);
        setReviewed(false);
        setMessage("");
        setTurns([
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
      <div className="relative flex h-full min-h-0 gap-5">
        {historyOpen && (
          <aside
            aria-label={protectedMode ? "Private run history" : "Chat history"}
            className="absolute inset-y-0 left-0 z-30 flex w-60 shrink-0 flex-col rounded-2xl border border-[var(--border-subtle)] bg-[var(--surface-sidebar)] p-3 shadow-lg md:relative md:w-52 md:shadow-none"
          >
            <div className="flex items-center justify-between gap-2">
              <button
                onClick={newChat}
                disabled={busy || opening || masking}
                className="flex items-center gap-2 rounded-xl px-2 py-2 text-sm font-medium hover:bg-[var(--surface-sunken)]"
              >
                <Icon name="plus" size={17} />
                New chat
              </button>
              <button
                aria-label="Close chat history"
                onClick={() => setHistoryOpen(false)}
                className="rounded-lg p-2 hover:bg-[var(--surface-sunken)]"
              >
                <Icon name="panel" size={16} />
              </button>
            </div>
            <p className="mb-2 mt-5 px-2 text-[10px] uppercase tracking-wider text-[var(--text-muted)]">
              {protectedMode
                ? "Saved demos · 30 days"
                : "Recent chats · 30 days"}
            </p>
            <div className="min-h-0 flex-1 space-y-1 overflow-y-auto">
              {!recent.length && (
                <p className="px-2 py-3 text-xs text-[var(--text-muted)]">
                  Your conversations will appear here.
                </p>
              )}
              {recent.map((chat) => (
                <div
                  key={chat.id}
                  className={`group flex items-center rounded-lg ${conversation === chat.id ? "bg-[var(--surface-sunken)]" : "hover:bg-[var(--surface-sunken)]"}`}
                >
                  <button
                    disabled={busy || opening || masking}
                    onClick={() => void openChat(chat.id)}
                    className="min-w-0 flex-1 truncate px-2 py-2.5 text-left text-xs"
                    title={chat.title}
                  >
                    {chat.title}
                  </button>
                  <button
                    disabled={busy || opening || masking}
                    aria-label={`Delete chat ${chat.title}`}
                    title="Delete chat"
                    onClick={() => void deleteChat(chat)}
                    className="mr-1 rounded-md p-1.5 text-[var(--text-muted)] hover:text-red-500 md:opacity-0 md:group-hover:opacity-100 md:focus:opacity-100"
                  >
                    <Icon name="trash" size={14} />
                  </button>
                </div>
              ))}
            </div>
          </aside>
        )}
        <div className="chat-workspace mx-auto flex h-full min-h-0 min-w-0 w-full max-w-4xl flex-col">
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
            <ModelBadge />
          </div>
          {notice && (
            <div className="max-h-28 shrink-0 overflow-y-auto">
              <Notice>{notice}</Notice>
            </div>
          )}
          {protectedMode && (
            <MaskerSourceControl source={maskerSource} onChange={setMaskerSource}
              previewId={`${preview?.preview_id || "none"}:${maskerAttempt}`}
              onAvailabilityChange={setLocalAvailability}
              disabled={busy || masking || !!preview} />
          )}
          {protectedMode && (
            <div className="mt-2 flex shrink-0 flex-wrap items-center justify-between gap-2">
              <p className="text-[10px] leading-5 text-[var(--text-muted)]">
                Saved demos are encrypted and kept for 30 days.{" "}
                <Link href="/privacy/example" className="text-[var(--accent)] underline underline-offset-2">Full example ↗</Link>
              </p>
              <button type="button" aria-expanded={samplesOpen} aria-controls="privacy-samples"
                className="flex items-center gap-1.5 rounded-lg px-2 py-1 text-[11px] text-[var(--accent)] hover:bg-[var(--surface-sunken)]"
                onClick={() => {
                  setSamplesOpen((value) => !value);
                  if (!samplesOpen) {
                    followRef.current = false;
                    scrollRef.current?.scrollTo({ top: 0, behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth" });
                  }
                }}>
                <Icon name="file" size={13} />
                {samplesOpen ? "Hide samples" : "Sample prompts"}
              </button>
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
            {protectedMode && samplesOpen && (
              <section id="privacy-samples" aria-label="Sample prompts" className="my-2 shrink-0 rounded-2xl border border-[var(--border-subtle)] bg-[var(--surface-card)] p-3">
                <p className="mb-3 text-[11px] leading-5 text-[var(--text-muted)]">Fictional data for testing. Choose a sample to fill a new chat; nothing is sent automatically. Review the masking before sending to the LLM.</p>
                <div className="grid gap-3 md:grid-cols-2">
                  {privacySamples.map((sample) => (
                    <article key={sample.title} className="min-w-0 rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-sunken)] p-3">
                      <h2 className="mb-2 text-xs font-semibold">{sample.title}</h2>
                      <div className="max-h-48 space-y-3 overflow-y-auto text-xs leading-6 text-[var(--text-secondary)] [overflow-wrap:anywhere]">
                        {sample.text.split("\n\n").map((paragraph) => <p key={paragraph}>{paragraph}</p>)}
                      </div>
                      <button type="button" disabled={busy || masking || opening}
                        className="mt-3 rounded-lg border border-[var(--border-strong)] px-3 py-1.5 text-[11px] font-medium text-[var(--accent)] hover:bg-[var(--surface-card)] disabled:opacity-40"
                        onClick={() => {
                          newChat();
                          setMessage(sample.text);
                          setSamplesOpen(false);
                          requestAnimationFrame(() => composerRef.current?.focus());
                        }}>Use in a new chat</button>
                    </article>
                  ))}
                </div>
              </section>
            )}
            {protectedMode && (
              <details open={exampleOpen} onToggle={(event) => setExampleOpen(event.currentTarget.open)}
                className="my-2 shrink-0 rounded-2xl border border-[var(--border-subtle)] bg-[var(--surface-card)] p-2">
                <summary className="cursor-pointer text-xs font-semibold text-[var(--accent)]">Animated example · masking → LLM → Python remapping</summary>
                {exampleOpen && <div className="mt-2"><PrivacyJourney compact loop /></div>}
              </details>
            )}
            {!turns.length ? (
              !protectedMode && <div className="chat-intro my-auto flex shrink-0 flex-col items-center px-1 py-6">
                <div className="chat-intro-icon mb-4 rounded-2xl border border-[var(--border-subtle)] bg-[var(--surface-card)] p-3 text-[var(--accent)]">
                  <Icon name="spark" size={24} />
                </div>
                <h2 className="text-center text-2xl font-semibold tracking-tight sm:text-3xl">
                  What’s your next step?
                </h2>
                <p className="chat-intro-description mt-2 max-w-md text-center text-xs leading-6 text-[var(--text-secondary)] sm:text-sm">
                  Ask a question or attach a collection with /.
                </p>
                <div className="mt-6 grid w-full max-w-2xl grid-cols-2 gap-2.5">
                  {suggestions.map((item) => (
                    <button
                      key={item.title}
                      className="group flex items-start gap-2.5 rounded-2xl border border-[var(--border-subtle)] bg-[var(--surface-card)] p-3 text-left transition hover:border-[var(--border-strong)] hover:bg-[var(--surface-sunken)] sm:p-4"
                      onClick={() => {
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
                          {item.text}
                        </span>
                      </span>
                    </button>
                  ))}
                </div>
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
                      <div className="mb-6 flex justify-end">
                        <div className="max-w-[90%] whitespace-pre-wrap break-words [overflow-wrap:anywhere] rounded-2xl rounded-br-md border border-[var(--border-subtle)] bg-[var(--surface-sunken)] px-5 py-3 text-sm leading-7">
                          {turn.question}
                        </div>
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
                                        ? "Source-aligned masking proposal"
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
                                      Keep ordinary text unchanged. Replace
                                      private spans with typed labels.
                                    </p>
                                    <p className="mt-2 text-[10px] leading-5 text-[var(--text-muted)]">
                                      {preview.elapsed_seconds !== undefined
                                        ? `Masking request: ${preview.elapsed_seconds.toFixed(1)} s · ${preview.runtime?.label || (preview.provider === "modal" ? "Modal" : "Local")}. `
                                        : ""}
                                      Source alignment checks formatting, not
                                      complete privacy coverage.
                                    </p>
                                    {!Object.keys(preview.mapping).length && (
                                      <p className="mt-2 rounded-lg border border-amber-500/30 bg-amber-500/5 p-2 text-xs leading-5">
                                        No alias pairs were found. If your text
                                        contains private details, correct the
                                        proposal before sending.
                                      </p>
                                    )}
                                    {preview.valid && (
                                      <details className="mt-3 text-xs">
                                        <summary className="cursor-pointer text-[var(--text-secondary)]">
                                          Private mapping saved · Python only
                                        </summary>
                                        <p className="mt-2 text-[10px] leading-5 text-[var(--text-muted)]">
                                          Encrypted in Supabase before
                                          reasoning. Scoped to you and this run;
                                          usable for 20 minutes. Never included
                                          in the reasoning prompt.
                                        </p>
                                        <pre className="mt-2 max-h-36 overflow-auto whitespace-pre-wrap break-all rounded-lg bg-[var(--surface-sunken)] p-3">
                                          {JSON.stringify(
                                            preview.mapping,
                                            null,
                                            2,
                                          )}
                                        </pre>
                                      </details>
                                    )}
                                    <label className="mt-3 flex gap-2 text-xs leading-5">
                                      <input
                                        type="checkbox"
                                        checked={saveReplay}
                                        disabled={busy || masking}
                                        onChange={(event) => setSaveReplay(event.target.checked)}
                                      />
                                      Save the full demo for 30 days — original
                                      text, mappings and restored result, encrypted
                                      for my account.
                                    </label>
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
                                <div className="mb-4 min-w-0 rounded-xl border border-[var(--border-subtle)] p-3 text-xs">
                                  {turn.replayExpiresAt && (
                                    <p className="mb-2 text-[10px] text-[var(--text-muted)]">
                                      Read-only saved demo · expires{" "}
                                      {new Date(turn.replayExpiresAt).toLocaleDateString()}
                                    </p>
                                  )}
                                  <p className="font-medium text-[var(--accent)]">
                                    Map saved → masked reasoning → Python
                                    restored
                                  </p>
                                  <details className="mt-3">
                                    <summary className="cursor-pointer">
                                      What the reasoning LLM returned
                                    </summary>
                                    <pre className="mt-2 max-h-52 overflow-auto whitespace-pre-wrap break-words [overflow-wrap:anywhere] rounded-lg bg-[var(--surface-sunken)] p-3 leading-6">
                                      {turn.journey.masked_answer}
                                    </pre>
                                  </details>
                                  {!!turn.journey.tool_calls.length && (
                                    <details className="mt-3">
                                      <summary className="cursor-pointer">
                                        Tool calls · aliases → Python arguments
                                        → remasked result
                                      </summary>
                                      <pre className="mt-2 max-h-72 overflow-auto whitespace-pre-wrap break-all rounded-lg bg-[var(--surface-sunken)] p-3">
                                        {JSON.stringify(
                                          turn.journey.tool_calls,
                                          null,
                                          2,
                                        )}
                                      </pre>
                                    </details>
                                  )}
                                  <details className="mt-3">
                                    <summary className="cursor-pointer">
                                      Replay this completed run
                                    </summary>
                                    <div className="mt-3 min-w-0">
                                      <PrivacyJourney
                                        compact
                                        key={turn.journey.trace_id}
                                        trace={turn.journey}
                                        archivedUntil={turn.replayExpiresAt}
                                      />
                                    </div>
                                  </details>
                                  <p className="mt-3 text-[10px] text-[var(--text-muted)]">
                                    Restored answer for you ↓
                                  </p>
                                </div>
                              )}
                              <div className="chat-markdown">
                                <ReactMarkdown remarkPlugins={[remarkGfm]}>
                                  {answer.answer}
                                </ReactMarkdown>
                              </div>
                              <p className="mt-3 truncate text-[10px] text-[var(--text-muted)]">
                                {modelLabel(answer.model)}
                                {turn.result?.model_fallback
                                  ? " · switched to tested backup"
                                  : ""}
                                {turn.result
                                  ? ` · ${turn.result.iterations} planner ${turn.result.iterations === 1 ? "step" : "steps"}`
                                  : " · saved conversation"}
                              </p>
                              {(turn.result?.sources || turn.journey?.sources)?.map((source, index) => (
                                <details
                                  key={`${source.citation}-${index}`}
                                  className="mt-3 rounded-xl border border-[var(--border-subtle)] px-3 py-2 text-xs"
                                >
                                  <summary className="cursor-pointer text-[var(--text-secondary)]">
                                    Source · {source.title}
                                  </summary>
                                  <p className="my-2 text-[10px] text-[var(--text-muted)]">
                                    {source.citation}
                                  </p>
                                  <p className="whitespace-pre-wrap leading-6">
                                    {source.excerpt}
                                  </p>
                                  <Link
                                    href={`/documents?document=${encodeURIComponent(source.document_id)}`}
                                    className="mt-3 inline-block text-[var(--accent)] underline"
                                  >
                                    Open source file ↗
                                  </Link>
                                </details>
                              ))}
                              {turn.result && (
                                <details className="mt-3 text-xs text-[var(--text-muted)]">
                                  <summary className="cursor-pointer">
                                    View prompt & tool calls
                                  </summary>
                                  <pre className="mt-2 max-h-80 overflow-auto whitespace-pre-wrap break-all rounded-xl bg-[var(--surface-sunken)] p-4">
                                    {JSON.stringify(
                                      {
                                        masked_prompt:
                                          turn.result.masked_prompt,
                                        tools: turn.result.tool_calls,
                                      },
                                      null,
                                      2,
                                    )}
                                  </pre>
                                </details>
                              )}
                              {turn.result?.tool_calls
                                .filter((tool) => tool.proposal_id)
                                .map((tool) => (
                                  <ActionReview
                                    key={tool.proposal_id}
                                    id={tool.proposal_id!}
                                  />
                                ))}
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
              {contactQuery && !protectedMode && (
                <div className="mb-2 max-h-44 overflow-y-auto rounded-xl border border-[var(--border-subtle)] p-2">
                  {contacts.length ? (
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
                              .replace(/(?:^|\s)@([^@\n]*)$/, " ")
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
                      No matching connected contacts.{" "}
                      <Link
                        href="/settings#google-contacts"
                        className="underline"
                      >
                        Manage Contacts
                      </Link>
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
                disabled={opening || busy || masking || !!preview}
              />
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-2">
                  <span className="px-2 text-[10px] text-[var(--text-muted)]">
                    {preview
                      ? "Review the masked text above to continue"
                      : localMaskingBlocked ? "Start the local model, then check the connection" : "Enter to send · /collection"}
                  </span>
                </div>
                <button
                  aria-label={
                    protectedMode && !preview
                      ? "Mask with Qwen"
                      : "Send message"
                  }
                  type="submit"
                  disabled={
                    busy || masking || opening || !message.trim() || !!preview || localMaskingBlocked
                  }
                  className={`flex h-9 shrink-0 items-center justify-center gap-2 rounded-xl bg-[var(--accent)] px-3 text-xs font-medium text-[var(--accent-text)] transition disabled:opacity-35 ${protectedMode ? "" : "w-9"}`}
                >
                  {protectedMode && (
                    <span>{preview ? "Send masked" : "Mask & review"}</span>
                  )}
                  <Icon name="send" size={17} />
                </button>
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
