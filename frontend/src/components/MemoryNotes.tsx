"use client";
import { useEffect, useState } from "react";
import { request } from "@/lib/api";
import { button, input, secondary } from "./WorkspaceUI";
export default function MemoryNotes() {
  const [notes, setNotes] = useState<{ id: string; content: string }[]>([]),
    [text, setText] = useState(""),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false);
  useEffect(() => {
    void request<typeof notes>("/memory")
      .then(setNotes)
      .catch((e) => setError(e.message));
  }, []);
  async function save(id?: string) {
    setBusy(true);
    setError("");
    try {
      await request(id ? `/memory/${id}` : "/memory", {
        method: id ? "DELETE" : "POST",
        ...(id ? {} : { body: JSON.stringify({ content: text }) }),
      });
      setNotes(await request<typeof notes>("/memory"));
      if (!id) setText("");
    } catch (error) {
      setError((error as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <details className="mt-6 rounded-2xl border border-[var(--border-subtle)] bg-[var(--surface-card)] p-5">
      <summary className="cursor-pointer text-sm font-semibold">
        Saved preferences · {notes.length}
      </summary>
      <p className="my-3 text-xs leading-6 text-[var(--text-secondary)]">
        Only notes you save here become assistant memory. Standard mode can
        share them with your AI provider.
      </p>
      <textarea
        aria-label="Preference to remember"
        rows={2}
        maxLength={1000}
        placeholder="I prefer remote Python and SQL roles…"
        className={input}
        value={text}
        onChange={(e) => setText(e.target.value)}
      />
      <button
        className={button + " mt-2"}
        disabled={busy || !text.trim()}
        onClick={() => void save()}
      >
        Remember
      </button>
      <div className="mt-4 space-y-3">
        {notes.map((note) => (
          <div
            key={note.id}
            className="flex items-start justify-between gap-3 text-xs"
          >
            <p className="whitespace-pre-wrap leading-6">{note.content}</p>
            <button
              className={secondary}
              disabled={busy}
              onClick={() => void save(note.id)}
            >
              Forget
            </button>
          </div>
        ))}
      </div>
      {error && (
        <p role="alert" className="mt-3 text-xs text-red-500">
          {error}
        </p>
      )}
    </details>
  );
}
