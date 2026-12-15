"use client";
import { useCallback, useEffect, useState } from "react";
import AppShell from "@/components/AppShell";
import {
  Panel,
  Notice,
  input,
  button,
  secondary,
} from "@/components/WorkspaceUI";
import { request, uploadFile } from "@/lib/api";
import { pickDriveFile } from "@/lib/drivePicker";
interface Doc {
  id: string;
  title: string;
  source: string;
  status: string;
  approved: boolean;
  characters: number;
  error: string | null;
  embedding_model: string | null;
  text?: string;
  masked_text?: string;
}
interface Drive {
  configured: boolean;
  connected: boolean;
  google_email: string | null;
  picker_available: boolean;
}
interface Search {
  mode: string;
  results: {
    document_id: string;
    title: string;
    ordinal: number;
    score: number;
    text: string;
  }[];
}
export default function DocumentsPage() {
  const [savedImageText, setSavedImageText] = useState("");
  const [docs, setDocs] = useState<Doc[]>([]),
    [drive, setDrive] = useState<Drive | null>(null),
    [notes, setNotes] = useState<{ id: string; content: string }[]>([]),
    [note, setNote] = useState(""),
    [selected, setSelected] = useState<Doc | null>(null),
    [names, setNames] = useState("");
  const [title, setTitle] = useState(""),
    [text, setText] = useState(""),
    [message, setMessage] = useState(""),
    [busy, setBusy] = useState(false),
    [files, setFiles] = useState<{ id: string; name: string }[]>([]),
    [fileId, setFileId] = useState(""),
    [query, setQuery] = useState(""),
    [mode, setMode] = useState("vector"),
    [results, setResults] = useState<Search | null>(null);
  const load = useCallback(async () => {
    const [a, b, c] = await Promise.all([
      request<Doc[]>("/documents"),
      request<Drive>("/drive/status"),
      request<{ id: string; content: string }[]>("/memory"),
    ]);
    setDocs(a);
    setDrive(b);
    setNotes(c);
  }, []);
  useEffect(() => {
    Promise.resolve()
      .then(load)
      .catch((e) => setMessage(e.message));
  }, [load]);
  async function action(work: () => Promise<unknown>, success: string) {
    setBusy(true);
    try {
      await work();
      setMessage(success);
      await load();
    } catch (e) {
      setMessage((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  async function open(id: string) {
    try {
      const document = await request<Doc>(`/documents/${id}`);
      setSelected(document);
      setSavedImageText(document.text || "");
      setNames("");
    } catch (e) {
      setMessage((e as Error).message);
    }
  }
  async function importDrive(id: string) {
    await action(
      () =>
        request("/drive/import", {
          method: "POST",
          body: JSON.stringify({ file_id: id }),
        }),
      "Imported. Review privacy and build its search index below.",
    );
  }
  return (
    <AppShell>
      <h1 className="text-2xl font-semibold">Documents</h1>
      <p className="mt-1 text-sm text-[var(--text-muted)]">
        Upload a file, review its privacy settings and make it searchable.
      </p>
      {message && <Notice>{message}</Notice>}
      {busy && (
        <Notice>Preparing your document… this can take a moment.</Notice>
      )}
      <div className="mt-6 grid gap-6 lg:grid-cols-2">
        <Panel title="Add a document">
          <div className="space-y-3">
            <label className="block text-sm">
              PDF, DOCX, text or image · max 3 MB
              <input
                className={input}
                type="file"
                accept=".pdf,.docx,.txt,.md,.png,.jpg,.jpeg,.webp"
                disabled={busy}
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file)
                    action(
                      () => uploadFile("/documents/upload", file),
                      "Uploaded. Select it below to review.",
                    );
                  e.target.value = "";
                }}
              />
            </label>
            <details className="border-t border-[var(--border-subtle)] pt-3">
              <summary className="cursor-pointer text-sm text-[var(--text-secondary)]">
                Paste text instead
              </summary>
              <div className="mt-3 space-y-3">
                <input
                  aria-label="Document title"
                  className={input}
                  placeholder="Document title"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                />
                <textarea
                  aria-label="Document content"
                  className={input}
                  rows={5}
                  value={text}
                  onChange={(e) => setText(e.target.value)}
                  placeholder="A policy, interview notes, job requirements…"
                />
                <button
                  disabled={busy || !title || !text}
                  className={button}
                  onClick={() =>
                    action(async () => {
                      await request("/documents/text", {
                        method: "POST",
                        body: JSON.stringify({ title, text }),
                      });
                      setText("");
                      setTitle("");
                    }, "Document added.")
                  }
                >
                  Add text
                </button>
              </div>
            </details>
          </div>
        </Panel>
        <Panel title="Google Drive">
          <p className="mb-3 text-sm">
            {drive?.connected
              ? `Connected: ${drive.google_email}`
              : "Connect your own account to select documents or upload files to your Drive."}
          </p>
          <p className="mb-3 text-xs text-[var(--text-muted)]">
            Only files you select or create through this app are accessible.
          </p>
          {!drive?.connected ? (
            <button
              className={button}
              disabled={busy || !drive?.configured}
              onClick={() =>
                action(async () => {
                  const r = await request<{ authorization_url: string }>(
                    "/drive/connect",
                  );
                  window.location.href = r.authorization_url;
                }, "Opening Google…")
              }
            >
              Connect Google Drive
            </button>
          ) : (
            <div className="space-y-3">
              <div className="flex flex-wrap gap-2">
                <button
                  className={button}
                  disabled={busy || !drive.picker_available}
                  onClick={() =>
                    action(
                      () => pickDriveFile((id) => void importDrive(id)),
                      "Picker opened. Select a file to import.",
                    )
                  }
                >
                  Choose with Google Picker
                </button>
                <button
                  className={secondary}
                  onClick={() =>
                    action(
                      async () =>
                        setFiles(
                          (
                            await request<{
                              files: { id: string; name: string }[];
                            }>("/drive/files")
                          ).files,
                        ),
                      "Showing files already permitted to this app.",
                    )
                  }
                >
                  List permitted files
                </button>
                <button
                  className={secondary}
                  onClick={() =>
                    action(
                      () => request("/drive/disconnect", { method: "DELETE" }),
                      "Drive disconnected.",
                    )
                  }
                >
                  Disconnect
                </button>
              </div>
              {!drive.picker_available && (
                <p className="text-xs">
                  Owner must configure the Picker key/project number in Settings
                  to select existing files.
                </p>
              )}
              {files.map((f) => (
                <div
                  key={f.id}
                  className="flex items-center justify-between gap-2 text-sm"
                >
                  <span>{f.name}</span>
                  <button
                    className={secondary}
                    disabled={busy}
                    onClick={() => importDrive(f.id)}
                  >
                    Import
                  </button>
                </div>
              ))}
              <details className="text-xs">
                <summary className="cursor-pointer">Import by file ID</summary>
                <div className="mt-3 flex gap-2">
                  <input
                    className={input}
                    placeholder="Already-permitted Drive file ID"
                    aria-label="Drive file ID"
                    value={fileId}
                    onChange={(e) => setFileId(e.target.value)}
                  />
                  <button
                    className={secondary}
                    disabled={busy || !fileId}
                    onClick={() => importDrive(fileId)}
                  >
                    Import
                  </button>
                </div>
              </details>
              <label className="block text-sm">
                Upload a file to your Drive
                <input
                  type="file"
                  className={input}
                  disabled={busy}
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    if (file)
                      action(
                        () => uploadFile("/drive/upload", file),
                        "Uploaded to your Drive.",
                      );
                    e.target.value = "";
                  }}
                />
              </label>
            </div>
          )}
          {!drive?.configured && (
            <p className="mt-3 text-xs">
              The owner needs to save Google OAuth credentials in Settings.
            </p>
          )}
        </Panel>
        <Panel title="Documents">
          <div className="space-y-3">
            {!docs.length && (
              <p className="text-sm">
                No documents yet. Try a short policy or interview notes.
              </p>
            )}
            {docs.map((d) => (
              <div
                key={d.id}
                className="rounded-lg border border-[var(--border-subtle)] p-3"
              >
                <button
                  className="text-left font-medium underline-offset-4 hover:underline"
                  onClick={() => open(d.id)}
                >
                  {d.title}
                </button>
                <p className="my-1 text-xs text-[var(--text-muted)]">
                  {d.source} · {d.characters.toLocaleString()} characters ·{" "}
                  {d.status} ·{" "}
                  {d.approved ? "privacy approved" : "needs privacy review"}
                </p>
                {d.error && <p className="text-xs text-red-600">{d.error}</p>}
                <div className="mt-2 flex gap-2">
                  <button className={secondary} onClick={() => open(d.id)}>
                    Review
                  </button>
                  <button
                    className={secondary}
                    disabled={busy}
                    onClick={() =>
                      action(
                        () =>
                          request(`/documents/${d.id}/index`, {
                            method: "POST",
                          }),
                        "Search index ready.",
                      )
                    }
                  >
                    Build index
                  </button>
                  <button
                    className={secondary}
                    disabled={busy}
                    onClick={() => {
                      if (
                        window.confirm(
                          `Delete ${d.title} and its search index?`,
                        )
                      ) {
                        if (selected?.id === d.id) setSelected(null);
                        action(
                          () =>
                            request(`/documents/${d.id}`, { method: "DELETE" }),
                          "Document deleted.",
                        );
                      }
                    }}
                  >
                    Delete
                  </button>
                </div>
              </div>
            ))}
          </div>
        </Panel>
        <Panel title="Saved memory">
          <p className="mb-3 text-sm">
            Only notes you explicitly save are remembered. These notes can be
            read by the assistant; avoid secrets.
          </p>
          <textarea
            className={input}
            aria-label="Saved preference"
            rows={3}
            maxLength={1000}
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder="I prefer remote Python / SQL roles…"
          />
          <button
            className={button + " mt-2"}
            disabled={busy || !note}
            onClick={() =>
              action(async () => {
                await request("/memory", {
                  method: "POST",
                  body: JSON.stringify({ content: note }),
                });
                setNote("");
              }, "Note saved.")
            }
          >
            Remember
          </button>
          <div className="mt-4 space-y-3">
            {notes.map((n) => (
              <div
                key={n.id}
                className="flex items-start justify-between gap-3 text-sm"
              >
                <p className="whitespace-pre-wrap">{n.content}</p>
                <button
                  className={secondary}
                  onClick={() =>
                    action(
                      () => request(`/memory/${n.id}`, { method: "DELETE" }),
                      "Note removed.",
                    )
                  }
                >
                  Forget
                </button>
              </div>
            ))}
          </div>
        </Panel>
      </div>
      {selected && (
        <div className="mt-6">
          <Panel title={`Privacy review · ${selected.title}`}>
            <p className="mb-3 text-sm">
              Contact masking finds known profile names, emails and phones.
              Review all other sensitive content yourself. Replace exact
              sensitive spans with labels such as [PERSON_NAME_1] or [SALARY_1];
              keep ordinary text unchanged.
            </p>
            {selected.source === "image_ocr" && (
              <div className="mb-4 rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-sunken)] p-3">
                <p className="text-xs leading-6">
                  Text was extracted from your image inside the workspace. Check
                  names and numbers against your image. Save corrections before
                  reviewing masking; corrections reset approval and the search
                  index. Image pixels are not sent to the reasoning model.
                </p>
                <button
                  className={secondary + " mt-2"}
                  disabled={
                    busy ||
                    selected.text === savedImageText ||
                    !selected.text?.trim()
                  }
                  onClick={() =>
                    action(async () => {
                      await request(`/documents/${selected.id}/image-text`, {
                        method: "PATCH",
                        body: JSON.stringify({ text: selected.text }),
                      });
                      await open(selected.id);
                    }, "Corrected text saved. Review masking and rebuild the index.")
                  }
                >
                  Save corrected text
                </button>
              </div>
            )}
            <div className="grid gap-4 md:grid-cols-2">
              <label className="text-sm">
                {selected.source === "image_ocr"
                  ? "Extracted image text · editable"
                  : "Original"}
                <textarea
                  readOnly={selected.source !== "image_ocr"}
                  className={input + " mt-1 font-mono text-xs"}
                  rows={14}
                  value={selected.text || ""}
                  onChange={(e) =>
                    setSelected({ ...selected, text: e.target.value })
                  }
                />
              </label>
              <label className="text-sm">
                Masked version sent to the LLM
                <textarea
                  className={input + " mt-1 font-mono text-xs"}
                  rows={14}
                  value={selected.masked_text || ""}
                  onChange={(e) =>
                    setSelected({ ...selected, masked_text: e.target.value })
                  }
                />
              </label>
            </div>
            <label className="mt-3 block text-sm">
              Additional full names (comma-separated)
              <input
                className={input}
                value={names}
                onChange={(e) => setNames(e.target.value)}
              />
            </label>
            <div className="mt-3 flex flex-wrap gap-2">
              <button
                disabled={
                  busy ||
                  (selected.source === "image_ocr" &&
                    selected.text !== savedImageText)
                }
                className={button}
                onClick={() =>
                  action(
                    () =>
                      request(`/documents/${selected.id}/approve`, {
                        method: "POST",
                        body: JSON.stringify({
                          masked_text: selected.masked_text,
                          known_names: names
                            .split(",")
                            .map((n) => n.trim())
                            .filter(Boolean),
                        }),
                      }),
                    "Privacy review approved. The agent can use its masked excerpts.",
                  )
                }
              >
                Approve reviewed masking
              </button>
              <button
                disabled={
                  busy ||
                  (selected.text?.length || 0) > 1800 ||
                  (selected.source === "image_ocr" &&
                    selected.text !== savedImageText)
                }
                className={secondary}
                onClick={() =>
                  action(async () => {
                    const r = await request<{
                      valid: boolean;
                      masked_text: string;
                      message: string;
                    }>("/privacy/preview", {
                      method: "POST",
                      body: JSON.stringify({
                        text: selected.text,
                        known_names: names
                          .split(",")
                          .map((n) => n.trim())
                          .filter(Boolean),
                      }),
                    });
                    if (!r.valid) throw new Error(r.message);
                    setSelected({ ...selected, masked_text: r.masked_text });
                  }, "Model proposal ready. Check it before approval.")
                }
              >
                Suggest masking with Qwen · max 1,800 characters
              </button>
              <button className={secondary} onClick={() => setSelected(null)}>
                Close review
              </button>
            </div>
          </Panel>
        </div>
      )}
      <div className="mt-6">
        <Panel title="Search documents">
          <form
            className="flex flex-wrap gap-3"
            onSubmit={(e) => {
              e.preventDefault();
              action(
                async () =>
                  setResults(
                    await request<Search>("/documents/search", {
                      method: "POST",
                      body: JSON.stringify({ query, mode }),
                    }),
                  ),
                "Retrieval complete.",
              );
            }}
          >
            <input
              className={input + " flex-1"}
              aria-label="Retrieval query"
              placeholder="What is the retention period?"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
            <select
              className={input + " w-auto"}
              aria-label="Retrieval mode"
              value={mode}
              onChange={(e) => setMode(e.target.value)}
            >
              <option value="vector">Vector + keyword</option>
              <option value="keyword">Keyword only</option>
            </select>
            <button disabled={busy || !query} className={button}>
              Search
            </button>
          </form>
          {results && (
            <div className="mt-4 space-y-3">
              <p className="text-xs">
                Mode: {results.mode} · these original excerpts are visible only
                to you.
              </p>
              {!results.results.length && <p>No matching indexed evidence.</p>}
              {results.results.map((r) => (
                <div
                  key={`${r.document_id}:${r.ordinal}`}
                  className="rounded-lg bg-[var(--surface-sunken)] p-3"
                >
                  <p className="text-xs font-medium">
                    {r.title} · chunk {r.ordinal} · score {r.score}
                  </p>
                  <p className="mt-2 whitespace-pre-wrap text-sm">{r.text}</p>
                </div>
              ))}
            </div>
          )}
        </Panel>
      </div>
    </AppShell>
  );
}
