"use client";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import Link from "next/link";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import AppShell from "@/components/AppShell";
import Icon from "@/components/Icon";
import ActionReview from "@/components/ActionReview";
import PrivacyJourney, { WorkflowTrace } from "@/components/PrivacyJourney";
import { ModelBadge, FeedbackButtons, Notice } from "@/components/WorkspaceUI";
import { api, request, AgentAnswer, uploadFile } from "@/lib/api";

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
}
interface Doc {
  id: string;
  title: string;
  approved: boolean;
  status: string;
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
    icon: "user",
    title: "Improve my resume",
    text: "Read my resume and suggest improvements grounded in my actual experience.",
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
  user_corrected?: boolean;
}
export default function AssistantWorkspace({
  protectedMode = false,
}: {
  protectedMode?: boolean;
}) {
  const [message, setMessage] = useState(""),
    [turns, setTurns] = useState<Turn[]>([]),
    [busy, setBusy] = useState(false);
  const [agent, setAgent] = useState("assistant"),
    [mode, setMode] = useState("vector");
  const [docs, setDocs] = useState<Doc[]>([]),
    [selected, setSelected] = useState<string[]>([]),
    [options, setOptions] = useState(false);
  const [collections, setCollections] = useState<Collection[]>([]),
    [selectedCollections, setSelectedCollections] = useState<string[]>([]);
  const [preview, setPreview] = useState<Preview | null>(null),
    [previewSource, setPreviewSource] = useState(""),
    [reviewed, setReviewed] = useState(false),
    [masking, setMasking] = useState(false);
  const [contacts, setContacts] = useState<{ name: string; email: string }[]>(
      [],
    ),
    [recipients, setRecipients] = useState<{ name: string; email: string }[]>(
      [],
    );
  const [journey, setJourney] = useState<WorkflowTrace | null>(null);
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
    void request<Collection[]>("/collections")
      .then(setCollections)
      .catch(() => {});
  }, []);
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
  }, []);
  const [conversation, setConversation] = useState<string | undefined>(),
    [recent, setRecent] = useState<Recent[]>([]);
  const [notice, setNotice] = useState(""),
    [uploading, setUploading] = useState(false),
    [opening, setOpening] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null),
    composerRef = useRef<HTMLTextAreaElement>(null),
    scrollRef = useRef<HTMLDivElement>(null),
    latestTurnRef = useRef<HTMLElement>(null),
    followRef = useRef(true);
  useEffect(() => {
    request<Doc[]>("/documents")
      .then(setDocs)
      .catch((e) => setNotice(e.message));
    request<Recent[]>("/conversations")
      .then(setRecent)
      .catch(() => {});
  }, []);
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
  }, [turns, busy]);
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
          masked_text: preview.masked_text || preview.candidate,
        }),
      });
      setPreview(result);
      setNotice(result.message);
    } catch (error) {
      setNotice((error as Error).message);
    } finally {
      setMasking(false);
    }
  }
  async function send(e: React.FormEvent) {
    e.preventDefault();
    if (!message.trim() || busy) return;
    const question =
      message.trim() +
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
      try {
        const result = await request<Preview>("/privacy/preview", {
          method: "POST",
          body: JSON.stringify({ text: question }),
        });
        setPreview(result);
        setPreviewSource(question);
        if (!result.valid) setNotice(result.message);
      } catch (error) {
        setNotice((error as Error).message);
      } finally {
        setMasking(false);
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
    setTurns((v) => [...v, { question }]);
    try {
      const result = await api.ask(
        question,
        agent,
        "auto",
        protectedMode,
        undefined,
        selected,
        mode,
        protectedMode ? undefined : conversation,
        selectedCollections,
        protectedMode ? preview?.preview_id : undefined,
        protectedMode ? reviewed : undefined,
      );
      setConversation(result.conversation_id);
      if (protectedMode && preview)
        setJourney({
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
        });
      setPreview(null);
      setReviewed(false);
      setRecipients([]);
      setTurns((v) => [...v.slice(0, -1), { question, result }]);
      void request<Recent[]>("/conversations")
        .then(setRecent)
        .catch(() => {});
    } catch (e) {
      setTurns((v) => [
        ...v.slice(0, -1),
        { question, error: (e as Error).message },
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
      const data = await request<{
        id: string;
        mask_pii: boolean;
        document_ids: string[];
        exchanges: ({ question: string } & SavedAnswer)[];
      }>(`/conversations/${id}`);
      if (data.mask_pii !== protectedMode) {
        setNotice("Open this conversation in its original privacy mode.");
        return;
      }
      setSelected(data.document_ids || []);
      setSelectedCollections([]);
      setConversation(id);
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
  async function attach(file: File) {
    setUploading(true);
    setNotice("");
    try {
      const document = await uploadFile<Doc & { source?: string }>(
        "/documents/upload",
        file,
      );
      await request(`/documents/${document.id}/index`, { method: "POST" });
      setDocs(await request<Doc[]>("/documents"));
      changeContext();
      setSelected((previous) =>
        previous.includes(document.id) ? previous : [...previous, document.id],
      );
      setNotice(
        protectedMode
          ? "Uploaded. Review this file's private details in Documents before protected retrieval."
          : `${file.name} attached and searchable${document.source === "image_ocr" ? " as OCR text. Check extracted text in Documents." : "."}`,
      );
    } catch (e) {
      setNotice((e as Error).message);
    } finally {
      setUploading(false);
      if (fileRef.current) fileRef.current.value = "";
    }
  }
  const ready = docs.filter(
    (d) => (!protectedMode || d.approved) && d.status === "indexed",
  );
  return (
    <AppShell>
      <div className="chat-workspace mx-auto flex h-full min-h-0 w-full max-w-4xl flex-col">
        <div className="flex shrink-0 flex-wrap items-start justify-between gap-3 border-b border-[var(--border-subtle)] pb-3">
          <div className="flex items-center gap-3">
            <h1 className="text-lg font-semibold tracking-tight">
              {protectedMode ? "Privacy lab" : "Assistant"}
            </h1>
            <button
              className="rounded-lg border border-[var(--border-subtle)] p-1.5 text-[var(--text-secondary)] hover:bg-[var(--surface-sunken)]"
              aria-label="New conversation"
              title="New conversation"
              disabled={busy || opening}
              onClick={() => {
                setTurns([]);
                setConversation(undefined);
                setMessage("");
                setNotice("");
                composerRef.current?.focus();
              }}
            >
              <Icon name="plus" size={17} />
            </button>
          </div>
          <ModelBadge />
        </div>
        <div className="mt-3 flex shrink-0 flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <button
              className={`flex items-center gap-2 rounded-full border px-3 py-1.5 text-xs ${options ? "border-[var(--accent)] text-[var(--accent)]" : "border-[var(--border-subtle)] text-[var(--text-secondary)]"}`}
              onClick={() => setOptions((v) => !v)}
              aria-expanded={options}
            >
              <Icon name="file" size={14} />
              {selected.length
                ? `${selected.length} documents selected`
                : `${ready.length} documents ready`}
              <span>{options ? "−" : "+"}</span>
            </button>
            <select
              aria-label="Assistant task"
              className="rounded-full border border-[var(--border-subtle)] bg-[var(--surface-page)] px-3 py-1.5 text-xs"
              value={agent}
              disabled={busy}
              onChange={(e) => setAgent(e.target.value)}
            >
              <option value="assistant">General assistant</option>
              <option value="resume_tailor">Resume draft</option>
            </select>
          </div>
          {recent.length > 0 && (
            <select
              aria-label="Recent conversations"
              value={conversation || ""}
              disabled={busy || opening}
              onChange={(e) => {
                if (e.target.value) void openChat(e.target.value);
              }}
              className="max-w-56 truncate rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-page)] px-2 py-1.5 text-xs text-[var(--text-secondary)]"
            >
              <option value="">Recent conversations</option>
              {recent.map((chat) => (
                <option key={chat.id} value={chat.id}>
                  {chat.title}
                </option>
              ))}
            </select>
          )}
        </div>
        {options && (
          <div className="mt-3 max-h-40 shrink-0 overflow-y-auto rounded-2xl border border-[var(--border-subtle)] bg-[var(--surface-card)] p-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <p className="text-xs text-[var(--text-secondary)]">
                No selection searches all ready documents. Type / to attach a
                collection.
              </p>
              <Link href="/documents" className="text-xs text-[var(--accent)]">
                Manage documents ↗
              </Link>
            </div>
            <div className="my-3 flex flex-wrap gap-2">
              {ready.length ? (
                ready.map((doc) => (
                  <label
                    key={doc.id}
                    className="flex max-w-full items-center gap-2 rounded-lg border border-[var(--border-subtle)] px-3 py-2 text-xs"
                  >
                    <input
                      type="checkbox"
                      checked={selected.includes(doc.id)}
                      disabled={busy}
                      onChange={(e) => {
                        changeContext();
                        setSelected((v) =>
                          e.target.checked
                            ? [...v, doc.id]
                            : v.filter((id) => id !== doc.id),
                        );
                      }}
                    />
                    <span className="truncate">{doc.title}</span>
                  </label>
                ))
              ) : (
                <p className="text-xs text-[var(--text-muted)]">
                  Add a file in Documents to start using your own evidence.
                </p>
              )}
            </div>
            <label className="flex items-center gap-3 text-xs text-[var(--text-muted)]">
              Retrieval
              <select
                className="rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-page)] px-2 py-1"
                value={mode}
                onChange={(e) => setMode(e.target.value)}
                disabled={busy}
              >
                <option value="vector">Semantic + keyword</option>
                <option value="keyword">Keyword only</option>
              </select>
            </label>
          </div>
        )}
        {notice && (
          <div className="max-h-28 shrink-0 overflow-y-auto">
            <Notice>
              {notice}{" "}
              <Link href="/documents" className="underline">
                Open documents ↗
              </Link>
            </Notice>
          </div>
        )}
        <p className="mt-3 shrink-0 text-[10px] leading-5 text-[var(--text-muted)]">
          {protectedMode
            ? "Protected run · Qwen masks your input; approved document aliases are reused. New external read results need a separate privacy review, so use reviewed collections here. Maps expire after 20 minutes."
            : "Standard mode · Original context is shared with your selected AI provider. Use Privacy Lab to test masking."}
        </p>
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
          aria-busy={busy || opening}
        >
          {!turns.length ? (
            <div className="chat-intro my-auto flex shrink-0 flex-col items-center px-1 py-6">
              <div className="chat-intro-icon mb-4 rounded-2xl border border-[var(--border-subtle)] bg-[var(--surface-card)] p-3 text-[var(--accent)]">
                <Icon name="spark" size={24} />
              </div>
              <h2 className="text-center text-2xl font-semibold tracking-tight sm:text-3xl">
                What’s your next step?
              </h2>
              <p className="chat-intro-description mt-2 max-w-md text-center text-xs leading-6 text-[var(--text-secondary)] sm:text-sm">
                Find answers in your documents. Make progress on your career.
              </p>
              <div className="mt-6 grid w-full max-w-2xl grid-cols-2 gap-2.5">
                {(protectedMode
                  ? [
                      {
                        icon: "link",
                        title: "Validate a contact",
                        text: "Check the email format for Maya Patel at maya@example.com. Use validate_contact, without sending an email.",
                      },
                      ...suggestions.slice(1),
                    ]
                  : suggestions
                ).map((item) => (
                  <button
                    key={item.title}
                    className="group flex items-start gap-2.5 rounded-2xl border border-[var(--border-subtle)] bg-[var(--surface-card)] p-3 text-left transition hover:border-[var(--border-strong)] hover:bg-[var(--surface-sunken)] sm:p-4"
                    onClick={() => {
                      setMessage(item.text);
                      if (item.icon === "user") setAgent("resume_tailor");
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
                      <div className="max-w-[90%] whitespace-pre-wrap rounded-2xl rounded-br-md border border-[var(--border-subtle)] bg-[var(--surface-sunken)] px-5 py-3 text-sm leading-7">
                        {turn.question}
                      </div>
                    </div>
                    <div className="flex items-start gap-3">
                      <span className="mt-1 grid h-7 w-7 shrink-0 place-items-center rounded-lg bg-teal-500/10 text-[var(--accent)]">
                        <Icon name="spark" size={17} />
                      </span>
                      <div className="min-w-0 flex-1">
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
                            <div className="chat-markdown">
                              <ReactMarkdown remarkPlugins={[remarkGfm]}>
                                {answer.answer}
                              </ReactMarkdown>
                            </div>
                            <p className="mt-3 truncate text-[10px] text-[var(--text-muted)]">
                              {answer.model}
                              {turn.result
                                ? ` · ${turn.result.iterations} planner steps`
                                : " · saved conversation"}
                            </p>
                            {turn.result?.sources?.map((source, index) => (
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
                                <pre className="mt-2 max-h-80 overflow-auto whitespace-pre-wrap rounded-xl bg-[var(--surface-sunken)] p-4">
                                  {JSON.stringify(
                                    {
                                      masked_prompt: turn.result.masked_prompt,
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
                          !turn.error && (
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
        {protectedMode && journey && (
          <details className="my-2 max-h-[55vh] shrink-0 overflow-y-auto rounded-xl border border-[var(--border-subtle)] p-3">
            <summary className="cursor-pointer text-xs font-medium">
              Replay the actual masked run
            </summary>
            <PrivacyJourney trace={journey} />
          </details>
        )}
        <div className="shrink-0 bg-[var(--surface-page)] pt-3 pb-[env(safe-area-inset-bottom)]">
          <form
            onSubmit={send}
            className="chat-composer rounded-2xl border border-[var(--border-strong)] bg-[var(--surface-card)] p-2.5 shadow-[0_4px_30px_-15px_rgba(0,0,0,.2)] focus-within:border-[var(--accent)]"
          >
            {(selected.length > 0 ||
              selectedCollections.length > 0 ||
              recipients.length > 0) && (
              <div className="mb-2 flex flex-wrap gap-2 px-2">
                {selectedCollections.map((id) => (
                  <button
                    type="button"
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
                {selected.map((id) => (
                  <button
                    type="button"
                    key={id}
                    className="max-w-64 truncate rounded-full bg-[var(--surface-sunken)] px-3 py-1.5 text-xs"
                    onClick={() => {
                      changeContext();
                      setSelected((previous) =>
                        previous.filter((item) => item !== id),
                      );
                    }}
                  >
                    ▤ {docs.find((doc) => doc.id === id)?.title} ×
                  </button>
                ))}
                {recipients.map((person) => (
                  <button
                    type="button"
                    key={person.email}
                    className="rounded-full bg-[var(--surface-sunken)] px-3 py-1.5 text-xs"
                    onClick={() => {
                      setRecipients((previous) =>
                        previous.filter((item) => item.email !== person.email),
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
                    <Link href="/settings" className="underline">
                      Manage Contacts
                    </Link>
                  </p>
                )}
              </div>
            )}
            {protectedMode && preview && (
              <div className="mb-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-sunken)] p-3">
                <p className="mb-2 text-xs font-semibold">
                  {preview.valid
                    ? "Fine-tuned Qwen → validated masked input"
                    : "Qwen proposal · correction needed"}
                </p>
                <textarea
                  aria-label="Masked input to review"
                  rows={3}
                  maxLength={4000}
                  className="max-h-40 w-full resize-none rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-card)] p-2 font-mono text-xs leading-6"
                  value={preview.masked_text || preview.candidate}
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
                    disabled={masking}
                    onClick={() => void validateCorrection()}
                  >
                    Validate corrected masking
                  </button>
                )}
                <p className="mt-1 text-[10px] leading-5 text-[var(--text-muted)]">
                  Keep ordinary text unchanged. Replace private spans with
                  [PERSON_NAME_1], [EMAIL_1] or another typed label.
                </p>
                <label className="mt-2 flex gap-2 text-xs leading-5">
                  <input
                    type="checkbox"
                    checked={reviewed}
                    disabled={!preview.valid}
                    onChange={(e) => setReviewed(e.target.checked)}
                  />
                  I checked that private details are masked. The reasoning model
                  will receive this version.
                </label>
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
                  ? "Try the same task with reviewed masked context…"
                  : "Ask anything · /collection · @contact"
              }
              className="max-h-32 min-h-11 w-full resize-none overflow-y-auto border-0 bg-transparent px-2 py-2 text-sm leading-6 outline-none placeholder:text-[var(--text-muted)]"
              disabled={opening}
            />
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <input
                  ref={fileRef}
                  type="file"
                  accept=".pdf,.docx,.txt,.md,.png,.jpg,.jpeg,.webp"
                  className="hidden"
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    if (file) void attach(file);
                  }}
                />
                <button
                  type="button"
                  aria-label="Upload a document"
                  title="Upload a document or an image of text. Review extracted text and masking before AI use."
                  className="rounded-lg p-2 text-[var(--text-secondary)] hover:bg-[var(--surface-sunken)]"
                  disabled={uploading || busy}
                  onClick={() => fileRef.current?.click()}
                >
                  <Icon name="plus" size={18} />
                </button>
                <span className="text-[10px] text-[var(--text-muted)]">
                  {uploading || masking
                    ? masking
                      ? "Preparing private text…"
                      : "Uploading…"
                    : "Enter to send · Shift + Enter for a new line"}
                </span>
              </div>
              <button
                aria-label={
                  protectedMode && !preview ? "Mask with Qwen" : "Send message"
                }
                type="submit"
                disabled={
                  busy ||
                  masking ||
                  opening ||
                  !message.trim() ||
                  (protectedMode && !!preview && !reviewed)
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
    </AppShell>
  );
}
