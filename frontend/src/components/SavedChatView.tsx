"use client";
import { useState } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import ActionReview from "./ActionReview";
import AgentRunDetails from "./AgentRunDetails";
import PrivacyJourney from "./PrivacyJourney";
import Icon from "./Icon";
import { secondary, modelLabel } from "./WorkspaceUI";
import type { SavedChat } from "@/lib/useSavedChats";

function Question({ text }: { text: string }) {
  return <div className="mb-5 flex justify-end"><p className="max-w-[90%] whitespace-pre-wrap break-words rounded-2xl rounded-br-md border border-[var(--border-subtle)] bg-[var(--surface-sunken)] px-5 py-3 text-sm leading-7 [overflow-wrap:anywhere]">{text}</p></div>;
}
function Reply({ text }: { text: string }) {
  return <div className="flex items-start gap-3"><span className="mt-1 grid h-7 w-7 shrink-0 place-items-center rounded-lg bg-teal-500/10 text-[var(--accent)]"><Icon name="spark" size={17} /></span><div className="chat-markdown min-w-0 flex-1 text-sm"><ReactMarkdown remarkPlugins={[remarkGfm]}>{text}</ReactMarkdown></div></div>;
}

export default function SavedChatView({ chat, onClose }: { chat: SavedChat; onClose: () => void }) {
  const [flow, setFlow] = useState(false);
  const trace = chat.content.trace;
  return <section aria-label="Saved conversation" className="min-h-0 min-w-0 flex-1 overflow-y-auto py-4">
    <div className="mb-5 flex items-start justify-between gap-3">
      <div className="min-w-0"><h2 className="truncate text-sm font-medium">{chat.title}</h2><p className="mt-2 flex flex-wrap items-center gap-1.5 text-[10px] text-[var(--text-muted)]"><Icon name="bookmark" size={12} />Saved · no expiry · read-only · {new Date(chat.updated_at || chat.created_at).toLocaleDateString()}</p></div>
      <button onClick={onClose} title="Return to current chat" className="shrink-0 rounded-lg p-2 text-[var(--text-muted)] hover:bg-[var(--surface-sunken)]" aria-label="Close saved conversation"><Icon name="close" size={17} /></button>
    </div>
    {trace && <>
      <div className="mb-5 flex flex-wrap items-center gap-3"><button onClick={() => setFlow(!flow)} className={secondary}>{flow ? "Return to conversation" : "View masking flow"}</button><span className="text-xs text-[var(--text-muted)]">{modelLabel(trace.model)}</span></div>
      {flow ? <PrivacyJourney trace={trace} retained /> : <>
        <Question text={trace.input} />
        <details className="mb-4 text-xs"><summary className="cursor-pointer text-[var(--accent)]">Reviewed masked message</summary><pre className="mt-3 whitespace-pre-wrap break-words leading-6">{trace.masked_input}</pre></details>
        <Reply text={trace.answer} />
        <AgentRunDetails mode={trace.flow_mode} delegations={trace.delegations} />
      </>}
    </>}
    {chat.content.exchanges?.map((turn, index) => <article key={index} className="mb-8 min-w-0">
      <Question text={turn.question} />
      <Reply text={turn.result.answer} />
      <p className="mt-3 text-xs text-[var(--text-muted)]">{modelLabel(turn.result.model)}</p>
      <AgentRunDetails mode={turn.result.mode} delegations={turn.result.delegations} />
      <details className="mt-4 text-xs"><summary className="cursor-pointer">Recorded tools & sources</summary><pre className="mt-3 max-h-96 overflow-y-auto whitespace-pre-wrap break-words leading-6 [overflow-wrap:anywhere]">{JSON.stringify({ tools: turn.result.tool_calls, sources: turn.result.sources }, null, 2)}</pre></details>
    </article>)}
    {chat.content.actions.map((action) => <ActionReview key={action.id} id={action.id} snapshot={action} />)}
    <p className="mt-5 text-[10px] leading-5 text-[var(--text-muted)]">Recorded messages and receipts. Viewing never uses model credits or repeats an action. New tasks need a new chat or a recent live conversation.</p>
  </section>;
}
