"use client";
import { useState } from "react";
import Icon from "./Icon";

export default function UserMessage({ text, disabled, onResend, maxLength = 4000 }: { text: string; disabled?: boolean; onResend: (text: string) => Promise<void>; maxLength?: number }) {
  const [editing, setEditing] = useState(false), [draft, setDraft] = useState(text), [copied, setCopied] = useState(false), [sending, setSending] = useState(false);
  async function resend() {
    if (!draft.trim() || disabled || sending) return;
    setSending(true);
    try { await onResend(draft.trim()); setEditing(false); }
    finally { setSending(false); }
  }
  return <div className="group ml-auto w-fit max-w-[92%]">
    {editing ? <div className="w-[min(38rem,75vw)] rounded-2xl border border-[var(--border-strong)] bg-[var(--surface-sunken)] p-3"><textarea aria-label="Edit message" autoFocus maxLength={maxLength} rows={4} value={draft} onChange={(event) => setDraft(event.target.value)} className="max-h-64 w-full resize-y bg-transparent text-sm leading-6 outline-none" /><p className="my-2 text-[10px] text-[var(--text-muted)]">Starts a new chat branch. Completed actions stay recorded.</p><div className="flex justify-end gap-2 text-xs"><button disabled={sending} onClick={() => { setEditing(false); setDraft(text); }} className="rounded-lg px-3 py-2 hover:bg-[var(--surface-card)]">Cancel</button><button disabled={disabled || sending || !draft.trim()} onClick={() => void resend()} className="rounded-lg bg-[var(--accent)] px-3 py-2 text-[var(--accent-text)] disabled:opacity-40">{sending ? "Sending…" : "Send"}</button></div></div> : <>
      <p className="whitespace-pre-wrap break-words rounded-2xl rounded-br-md border border-[var(--border-subtle)] bg-[var(--surface-sunken)] px-5 py-3 text-sm leading-7 [overflow-wrap:anywhere]">{text}</p>
      <div className="mt-1 flex justify-end gap-1 opacity-100 transition-opacity sm:opacity-0 sm:group-hover:opacity-100 sm:group-focus-within:opacity-100"><button type="button" title={copied ? "Copied" : "Copy message"} aria-label="Copy message" onClick={() => { void navigator.clipboard.writeText(text).then(() => { setCopied(true); setTimeout(() => setCopied(false), 1800); }); }} className="rounded-md p-1.5 text-[var(--text-muted)] hover:bg-[var(--surface-sunken)]"><Icon name={copied ? "check" : "copy"} size={14} /></button><button type="button" title="Edit message" aria-label="Edit message" disabled={disabled} onClick={() => { setDraft(text); setEditing(true); }} className="rounded-md p-1.5 text-[var(--text-muted)] hover:bg-[var(--surface-sunken)] disabled:opacity-30"><Icon name="edit" size={14} /></button></div>
    </>}
  </div>;
}
