"use client";
import { useCallback, useEffect, useId, useRef, useState } from "react";
import Icon from "./Icon";

interface Confirmation { title: string; description: string; item?: string; confirmLabel?: string }
function ConfirmationModal({ prompt, onAnswer }: { prompt: Confirmation; onAnswer: (answer: boolean) => void }) {
  const dialog = useRef<HTMLDialogElement>(null), titleId = useId(), descriptionId = useId();
  useEffect(() => {
    const element = dialog.current;
    if (element && !element.open) element.showModal();
    return () => { if (element?.open) element.close(); };
  }, []);
  return (
    <dialog ref={dialog} role="alertdialog" aria-labelledby={titleId} aria-describedby={descriptionId}
      onCancel={(event) => { event.preventDefault(); onAnswer(false); }}
      onClick={(event) => { if (event.target !== event.currentTarget) return; const box = event.currentTarget.getBoundingClientRect(); if (event.clientX < box.left || event.clientX > box.right || event.clientY < box.top || event.clientY > box.bottom) onAnswer(false); }}
      className="m-auto max-h-[calc(100dvh-2rem)] w-[26rem] max-w-[calc(100vw-2rem)] overflow-y-auto rounded-2xl border border-[var(--border-subtle)] bg-[var(--surface-card)] p-6 text-[var(--text-primary)] shadow-2xl backdrop:bg-black/50 backdrop:backdrop-blur-sm">
      <span className="mb-4 grid h-10 w-10 place-items-center rounded-xl bg-red-500/10 text-red-500"><Icon name="trash" size={20} /></span>
      <h2 id={titleId} className="text-lg font-semibold">{prompt.title}</h2>
      {prompt.item && <p className="mt-3 line-clamp-3 break-words rounded-lg bg-[var(--surface-sunken)] px-3 py-2 text-xs leading-6 [overflow-wrap:anywhere]">{prompt.item}</p>}
      <p id={descriptionId} className="mt-3 text-sm leading-6 text-[var(--text-secondary)]">{prompt.description}</p>
      <div className="mt-6 flex justify-end gap-2">
        <button type="button" onClick={() => onAnswer(false)} className="rounded-xl border border-[var(--border-strong)] px-4 py-2 text-sm hover:bg-[var(--surface-sunken)]">Cancel</button>
        <button type="button" onClick={() => onAnswer(true)} className="rounded-xl bg-red-600 px-4 py-2 text-sm font-medium text-white hover:bg-red-700">{prompt.confirmLabel || "Delete"}</button>
      </div>
    </dialog>
  );
}
export function useConfirmDialog() {
  const [prompt, setPrompt] = useState<Confirmation | null>(null);
  const resolve = useRef<((answer: boolean) => void) | null>(null);
  useEffect(() => () => { resolve.current?.(false); }, []);
  const confirm = useCallback((next: Confirmation) => new Promise<boolean>((answer) => {
    resolve.current?.(false);
    resolve.current = answer;
    setPrompt(next);
  }), []);
  const onAnswer = useCallback((answer: boolean) => { resolve.current?.(answer); resolve.current = null; setPrompt(null); }, []);
  return { confirm, confirmationDialog: prompt ? <ConfirmationModal prompt={prompt} onAnswer={onAnswer} /> : null };
}
