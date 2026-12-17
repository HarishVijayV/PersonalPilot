"use client";
import { useCallback, useEffect, useState, useSyncExternalStore } from "react";
import Link from "next/link";
import AppShell from "@/components/AppShell";
import Icon from "@/components/Icon";
import DocumentReview from "@/components/DocumentReview";
import { useConfirmDialog } from "@/components/ConfirmDialog";
import {
  FilePicker,
  Notice,
  input,
  button,
  secondary,
  LoadingIndicator,
  Spinner,
} from "@/components/WorkspaceUI";
import { request, uploadFile } from "@/lib/api";
import { pickDriveFiles } from "@/lib/drivePicker";
import { importDriveSelection } from "@/lib/driveSelection";
import { getSessionRevision, getSessionSnapshot, getServerSessionSnapshot, subscribeSession } from "@/lib/session";
import { loadCatalogue } from "@/lib/browserCatalogues";

interface Collection {
  id: string;
  name: string;
  document_ids: string[];
  count: number;
}
interface Doc {
  id: string;
  title: string;
  source: string;
  status: string;
  approved: boolean;
  characters: number;
  error?: string;
}
interface Drive {
  connected: boolean;
  picker_available: boolean;
}
function DocumentsWorkspace() {
  const { confirm, confirmationDialog } = useConfirmDialog();
  const [collections, setCollections] = useState<Collection[]>([]),
    [docs, setDocs] = useState<Doc[]>([]);
  const [current, setCurrent] = useState<string | null>(null),
    [review, setReview] = useState("");
  const [name, setName] = useState(""),
    [creating, setCreating] = useState(false),
    [busy, setBusy] = useState(false),
    [message, setMessage] = useState("");
  const [pending, setPending] = useState("Working…"), [picking, setPicking] = useState(false);
  const [loading, setLoading] = useState(true);
  const [drive, setDrive] = useState<Drive | null>(null),
    [driveFiles, setDriveFiles] = useState<{ id: string; name: string }[]>([]);
  const [text, setText] = useState(""),
    [title, setTitle] = useState("");
  const load = useCallback(async (force = false) => {
    const { value: values } = await loadCatalogue("document-index", () => Promise.all([
      request<Collection[]>("/collections"),
      request<Doc[]>("/documents"),
    ]), force);
    setCollections(values[0]);
    setDocs(values[1]);
    setLoading(false);
  }, []);
  useEffect(() => {
    void Promise.resolve()
      .then(() => load())
      .then(() => {
        const id = new URLSearchParams(window.location.search).get("document");
        if (id) setReview(id);
      })
      .catch((e) => { setMessage(e.message); setLoading(false); });
    void request<Drive>("/drive/status")
      .then(setDrive)
      .catch(() => {});
  }, [load]);
  async function action(work: () => Promise<unknown>, success: string, progress = "Working…") {
    if (busy) return;
    setBusy(true);
    setPending(progress);
    setMessage("");
    try {
      await work();
      window.dispatchEvent(new Event("personalpilot:documents-updated"));
      await load(true);
      setMessage(success);
    } catch (error) {
      setMessage((error as Error).message);
    } finally {
      setBusy(false);
    }
  }
  async function prepare(row: Doc) {
    if (row.status !== "indexed")
      await request(`/documents/${row.id}/index`, { method: "POST" });
  }
  async function upload(file: File) {
    if (!current || current === "unfiled") return;
    await action(async () => {
      const row = await uploadFile<Doc>("/documents/upload", file, {
        collection_id: current,
      });
      await prepare(row);
      if (row.source === "image_ocr") setReview(row.id);
    }, "Ready for Standard chat. Review private details before using Privacy Lab.", "Uploading and indexing your file…");
  }
  async function importFiles(ids: string[]) {
    if (!current || current === "unfiled" || busy) return;
    const collectionId = current, revision = getSessionRevision();
    setBusy(true);
    setPending(`Importing and indexing ${ids.length} ${ids.length === 1 ? "file" : "files"}…`);
    setMessage(`Importing ${ids.length} ${ids.length === 1 ? "file" : "files"}…`);
    try {
      const result = await importDriveSelection(ids, (id) => request<Doc>("/drive/import", {
        method: "POST", body: JSON.stringify({ file_id: id, collection_id: collectionId }),
      }), prepare, () => revision === getSessionRevision());
      if (revision !== getSessionRevision()) return;
      window.dispatchEvent(new Event("personalpilot:documents-updated"));
      await load(true);
      setDriveFiles([]);
      setMessage(`${result.imported.length} imported; ${result.indexed.length} searchable.${result.failures.length ? ` ${result.failures.length} failed: ${result.failures.map((item) => item.message).join(" ")}` : ""} Review private details before using Privacy Lab.`);
    } catch (error) { setMessage((error as Error).message); }
    finally { setBusy(false); }
  }
  async function chooseDriveFiles() {
    if (busy || picking) return;
    setPicking(true);
    setMessage("");
    try { await pickDriveFiles(importFiles); }
    catch (error) { setMessage((error as Error).message); }
    finally { setPicking(false); }
  }
  const collection = collections.find((item) => item.id === current);
  const filed = new Set(collections.flatMap((item) => item.document_ids));
  const unfiled = docs.filter((doc) => !filed.has(doc.id));
  const shown =
    current === "unfiled"
      ? unfiled
      : docs.filter((doc) => collection?.document_ids.includes(doc.id));
  function openCollection(id: string | null) {
    setCurrent(id);
    setReview("");
    setDriveFiles([]);
    setText("");
    setTitle("");
    setMessage("");
  }
  return (
    <AppShell>
      {confirmationDialog}
      <div className="mb-7 flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold">Documents</h1>
          <p className="mt-2 text-sm text-[var(--text-secondary)]">
            Organize your files. Ask questions with /collection in Assistant.
          </p>
        </div>
        <div className="flex items-center gap-2"><button title="Refresh collections and files" className={secondary} disabled={busy || picking || loading} onClick={() => { setLoading(true); void load(true).catch((error) => setMessage(error.message)).finally(() => setLoading(false)); }}>{loading ? <Spinner /> : <Icon name="clock" size={14} />}Refresh</button><button className={secondary} disabled={busy || picking} onClick={() => setCreating(!creating)}>
          + New collection
        </button></div>
      </div>
      {creating && (
        <form
          className="mb-5 flex max-w-lg gap-2"
          onSubmit={(event) => {
            event.preventDefault();
            void action(async () => {
              const row = await request<Collection>("/collections", {
                method: "POST",
                body: JSON.stringify({ name }),
              });
              openCollection(row.id);
              setName("");
              setCreating(false);
            }, "Collection created.", "Creating your collection…");
          }}
        >
          <input
            autoFocus
            aria-label="Collection name"
            className={input}
            value={name}
            maxLength={80}
            onChange={(e) => setName(e.target.value)}
            placeholder="Interview notes"
          />
          <button disabled={busy || !name.trim()} aria-busy={busy && pending.startsWith("Creating")} className={button}>
            {busy && pending.startsWith("Creating") && <Spinner />}{busy && pending.startsWith("Creating") ? "Creating…" : "Create"}
          </button>
        </form>
      )}
      {message && <Notice>{message}</Notice>}
      {(busy || picking) && <LoadingIndicator label={busy ? pending : "Opening Google Drive… select files or cancel to continue."} />}
      {!current ? (
        <div>
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
            {collections.map((item) => (
              <button
                key={item.id}
                onClick={() => openCollection(item.id)}
                className="group rounded-2xl border border-[var(--border-subtle)] bg-[var(--surface-card)] p-5 text-left transition hover:border-[var(--accent)] hover:shadow-sm"
              >
                <div className="mb-5 flex items-center justify-between">
                  <Icon
                    name="file"
                    className="text-[var(--accent)]"
                    size={24}
                  />
                  <Icon
                    name="chevron"
                    size={16}
                    className="text-[var(--text-muted)] transition-transform group-hover:translate-x-1"
                  />
                </div>
                <h2 className="truncate font-semibold">{item.name}</h2>
                <p className="mt-2 text-xs text-[var(--text-muted)]">
                  {item.count} {item.count === 1 ? "file" : "files"} · Open to
                  add or review
                </p>
              </button>
            ))}
          </div>
          {loading && !collections.length && <LoadingIndicator label="Loading your collections…" />}
          {!loading && !collections.length && (
            <div className="rounded-2xl border border-dashed border-[var(--border-strong)] px-6 py-16 text-center">
              <Icon
                name="file"
                size={28}
                className="mx-auto mb-4 text-[var(--text-muted)]"
              />
              <p className="font-medium">Start with a collection</p>
              <p className="mx-auto mt-2 max-w-sm text-sm leading-6 text-[var(--text-secondary)]">
                Give your topic a name, then add files inside it.
              </p>
              <button
                className={button + " mt-5"}
                onClick={() => setCreating(true)}
              >
                + New collection
              </button>
            </div>
          )}
          {!!unfiled.length && (
            <button
              className="mt-6 text-xs text-[var(--text-secondary)] underline underline-offset-4"
              onClick={() => openCollection("unfiled")}
            >
              Organize {unfiled.length} existing unfiled{" "}
              {unfiled.length === 1 ? "file" : "files"}
            </button>
          )}
        </div>
      ) : (
        <div>
          <button
            className="mb-4 flex items-center gap-2 text-xs text-[var(--text-secondary)] hover:text-[var(--accent)]"
            onClick={() => openCollection(null)}
          >
            ← All collections
          </button>
          <section className="min-w-0 rounded-2xl border border-[var(--border-subtle)] bg-[var(--surface-card)] p-5">
            <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
              <h2 className="font-semibold">
                {collection?.name || "Unfiled documents"}
              </h2>
              {collection && (
                <div className="flex flex-wrap gap-2">
                  <FilePicker
                    disabled={busy}
                    busy={busy}
                    accept=".pdf,.docx,.txt,.md,.png,.jpg,.jpeg,.webp"
                    label="Upload"
                    onChoose={(file) => void upload(file)}
                  />
                  {drive?.connected ? (
                    <button
                      className={secondary}
                      disabled={busy || picking}
                      onClick={() => {
                        if (drive.picker_available)
                          void chooseDriveFiles();
                        else
                          void request<{
                            files: { id: string; name: string }[];
                          }>("/drive/files")
                            .then((value) => setDriveFiles(value.files))
                            .catch((e) => setMessage(e.message));
                      }}
                    >
                      {(picking || busy) && <Spinner />}{picking ? "Selecting files…" : "Import from Drive"}
                    </button>
                  ) : (
                    <Link href="/settings#google-drive" className={secondary}>
                      Connect Drive
                    </Link>
                  )}
                </div>
              )}
            </div>
            {current === "unfiled" && (
              <p className="mb-4 text-xs leading-6 text-[var(--text-secondary)]">
                These earlier files are kept. Use each file’s ••• menu to add it
                to a collection.
              </p>
            )}
            {driveFiles.map((file) => (
              <button
                disabled={busy}
                key={file.id}
                onClick={() => void importFiles([file.id])}
                className="mb-2 block w-full rounded-lg border border-[var(--border-subtle)] p-3 text-left text-sm"
              >
                Import {file.name}
              </button>
            ))}
            {!shown.length && (
              <div className="py-12 text-center">
                <Icon
                  name="file"
                  size={28}
                  className="mx-auto mb-3 text-[var(--text-muted)]"
                />
                <p className="text-sm font-medium">Add your first file</p>
                <p className="mt-2 text-xs text-[var(--text-muted)]">
                  PDF, DOCX, text or image · up to 3 MB
                </p>
              </div>
            )}
            <div className="divide-y divide-[var(--border-subtle)]">
              {shown.map((doc) => (
                <div
                  key={doc.id}
                  className="flex flex-wrap items-center justify-between gap-3 py-4"
                >
                  <div className="flex min-w-0 flex-1 items-center gap-3">
                    <Icon
                      name="file"
                      size={18}
                      className="shrink-0 text-[var(--text-muted)]"
                    />
                    <div className="min-w-0">
                      <button
                        className="block max-w-full truncate text-left text-sm font-medium hover:underline"
                        onClick={() => setReview(doc.id)}
                      >
                        {doc.title}
                      </button>
                      <p className="mt-1 text-xs text-[var(--text-muted)]">
                        {doc.error
                          ? "Needs attention"
                          : doc.status === "indexed"
                            ? "Ready"
                            : "Processing"}
                        {!doc.approved && " · Review private details for Lab"}
                      </p>
                      {doc.error && (
                        <p className="mt-1 text-xs text-red-500">{doc.error}</p>
                      )}
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      className="text-xs text-[var(--accent)]"
                      onClick={() => setReview(doc.id)}
                    >
                      Review
                    </button>
                    {doc.status !== "indexed" && (
                      <button
                        disabled={busy}
                        className={secondary}
                        onClick={() =>
                          void action(() => prepare(doc), "Search ready.")
                        }
                      >
                        Retry
                      </button>
                    )}
                    <details className="relative">
                      <summary
                        className="cursor-pointer list-none px-2 text-[var(--text-muted)]"
                        aria-label={`Manage ${doc.title}`}
                      >
                        •••
                      </summary>
                      <div className="absolute right-0 z-10 mt-2 w-52 rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-card)] p-2 shadow-lg">
                        <select
                          aria-label="Add to collection"
                          className={input}
                          value=""
                          disabled={busy}
                          onChange={(e) => {
                            if (e.target.value)
                              void action(
                                () =>
                                  request(
                                    `/collections/${e.target.value}/documents/${doc.id}`,
                                    { method: "PUT" },
                                  ),
                                "Added to collection.",
                              );
                          }}
                        >
                          <option value="">Add to collection…</option>
                          {collections.map((item) => (
                            <option key={item.id} value={item.id}>
                              {item.name}
                            </option>
                          ))}
                        </select>
                        {current && (
                          <button
                            className="mt-2 p-2 text-xs"
                            onClick={() =>
                              void action(
                                () =>
                                  request(
                                    `/collections/${current}/documents/${doc.id}`,
                                    { method: "DELETE" },
                                  ),
                                "Removed from collection. File kept.",
                              )
                            }
                          >
                            Remove from collection
                          </button>
                        )}
                        <button
                          className="mt-2 p-2 text-xs text-red-500"
                          onClick={async () => {
                            if (
                              await confirm({ title: "Delete this file?", item: doc.title, description: "The file will be removed from your workspace and document search. This can’t be undone.", confirmLabel: "Delete file" })
                            )
                              void action(
                                () =>
                                  request(`/documents/${doc.id}`, {
                                    method: "DELETE",
                                  }),
                                "File deleted.",
                              );
                          }}
                        >
                          Delete file
                        </button>
                      </div>
                    </details>
                  </div>
                </div>
              ))}
            </div>
            {collection && (
              <details className="mt-5 border-t border-[var(--border-subtle)] pt-4">
                <summary className="cursor-pointer text-xs text-[var(--text-secondary)]">
                  Paste text instead
                </summary>
                <div className="mt-3 space-y-3">
                  <input
                    className={input}
                    aria-label="Document title"
                    placeholder="Title"
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                  />
                  <textarea
                    className={input}
                    aria-label="Document text"
                    placeholder="Paste your notes…"
                    rows={5}
                    value={text}
                    onChange={(e) => setText(e.target.value)}
                  />
                  <button
                    className={button}
                    disabled={busy || !text.trim() || !title.trim()}
                    onClick={() =>
                      void action(async () => {
                        const row = await request<Doc>("/documents/text", {
                          method: "POST",
                          body: JSON.stringify({
                            title,
                            text,
                            collection_id: current,
                          }),
                        });
                        await prepare(row);
                        setTitle("");
                        setText("");
                      }, "Text saved and searchable.")
                    }
                  >
                    Save text
                  </button>
                </div>
              </details>
            )}
            {collection && (
              <details className="mt-4">
                <summary className="cursor-pointer text-xs text-[var(--text-muted)]">
                  Collection settings
                </summary>
                <div className="mt-3 flex gap-3">
                  <button
                    className={secondary}
                    onClick={() => {
                      const value = window.prompt(
                        "Collection name",
                        collection.name,
                      );
                      if (value)
                        void action(
                          () =>
                            request(`/collections/${collection.id}`, {
                              method: "PATCH",
                              body: JSON.stringify({ name: value }),
                            }),
                          "Collection renamed.",
                        );
                    }}
                  >
                    Rename
                  </button>
                  <button
                    className={secondary}
                    onClick={async () => {
                      if (
                        await confirm({ title: "Remove collection?", item: collection.name, description: "The collection will be removed. Your files will be kept.", confirmLabel: "Remove collection" })
                      )
                        void action(async () => {
                          await request(`/collections/${collection.id}`, {
                            method: "DELETE",
                          });
                          setCurrent(null);
                        }, "Collection removed. Files kept.");
                    }}
                  >
                    Remove collection
                  </button>
                </div>
              </details>
            )}
          </section>
        </div>
      )}
      {review && (
        <DocumentReview
          key={review}
          id={review}
          onClose={() => setReview("")}
          onSaved={() => void load()}
        />
      )}
    </AppShell>
  );
}

export default function DocumentsPage() {
  const userId = useSyncExternalStore(subscribeSession, getSessionSnapshot, getServerSessionSnapshot).user?.id;
  return userId ? <DocumentsWorkspace key={userId} /> : <AppShell><LoadingIndicator label="Loading your workspace…" /></AppShell>;
}
