"use client";
import { useCallback, useEffect, useState } from "react";
import { api, type ResumeVersion } from "@/lib/api";
import { getSessionSnapshot } from "@/lib/session";
import { useConfirmDialog } from "./ConfirmDialog";
import Icon from "./Icon";

export default function ProfileResumes({ revision, onCountChanged, disabled = false }: { revision: number; onCountChanged: (count: number) => void; disabled?: boolean }) {
  const [rows, setRows] = useState<ResumeVersion[]>([]);
  const [busy, setBusy] = useState(true), [notice, setNotice] = useState("");
  const { confirm, confirmationDialog } = useConfirmDialog();
  const blocked = busy || disabled;
  const load = useCallback(async () => {
    const account = getSessionSnapshot().user?.id;
    const versions = await api.listResumeVersions();
    if (account !== getSessionSnapshot().user?.id) return;
    setRows(versions); onCountChanged(versions.length);
  }, [onCountChanged]);
  useEffect(() => {
    let cancelled = false;
    void Promise.resolve().then(() => { if (!cancelled) return load(); }).catch(error => { if (!cancelled) setNotice(error.message); }).finally(() => { if (!cancelled) setBusy(false); });
    return () => { cancelled = true; };
  }, [load, revision]);
  async function makeCurrent(row: ResumeVersion) {
    setBusy(true); setNotice("");
    try {
      await api.activateResumeVersion(row.id); await load();
      setNotice("Current resume updated. Job-fit tools will use this file. Use Fill from Current resume to review profile suggestions.");
    } catch (error) { setNotice((error as Error).message); }
    finally { setBusy(false); }
  }
  async function remove(row: ResumeVersion) {
    if (!await confirm({ title: "Delete this resume?", item: row.original_filename || row.label, description: "This file will be removed from your account. Your Current resume is kept.", confirmLabel: "Delete resume" })) return;
    setBusy(true); setNotice("");
    try { await api.deleteResumeVersion(row.id); await load(); setNotice("Resume deleted. You can upload another file."); }
    catch (error) { setNotice((error as Error).message); }
    finally { setBusy(false); }
  }
  return <section aria-label="Your resumes" className="mb-6 max-w-4xl rounded-2xl border border-[var(--border-subtle)] bg-[var(--surface-card)] p-5">
    {confirmationDialog}
    <div className="flex items-center justify-between gap-3"><h2 className="text-base font-semibold">Your resumes</h2><span className="text-xs text-[var(--text-muted)]">{rows.length}/3 files</span></div>
    <p className="mt-2 text-xs leading-6 text-[var(--text-secondary)]">Upload PDF or Word above, up to 3 MB each. Mark one Current for resume lookup and job-fit advice. Profile suggestions stay reviewable before you save them.</p>
    {busy && <p role="status" className="mt-3 flex items-center gap-2 text-xs"><span className="h-3 w-3 animate-spin rounded-full border-2 border-[var(--border-subtle)] border-t-[var(--accent)]" />Updating resumes…</p>}
    {notice && <p role="status" className="mt-3 text-xs leading-6 text-[var(--text-secondary)]">{notice}</p>}
    {!busy && !rows.length && <p className="mt-4 text-xs text-[var(--text-muted)]">No resume uploaded yet.</p>}
    <div className="mt-4 space-y-3">{rows.map(row => <article key={row.id} className="flex flex-wrap items-center gap-3 rounded-xl border border-[var(--border-subtle)] px-4 py-3">
      <Icon name="file" size={20} className="shrink-0 text-[var(--accent)]" />
      <div className="min-w-0 flex-1"><h3 className="truncate text-sm font-medium">{row.original_filename || row.label}</h3><p className="mt-1 text-[11px] text-[var(--text-muted)]">{row.source_format === "pdf" ? "PDF" : "Word"} · {new Date(row.created_at).toLocaleDateString()}</p></div>
      {row.is_active ? <span className="rounded-full bg-teal-500/10 px-3 py-1 text-xs font-medium text-[var(--accent)]">Current</span> : <button disabled={blocked} onClick={() => void makeCurrent(row)} className="rounded-lg border border-[var(--border-subtle)] px-3 py-2 text-xs disabled:opacity-40">Make Current</button>}
      <a href={api.downloadResumeUrl(row.source_format === "pdf" ? "pdf" : "docx", row.id)} target="_blank" rel="noopener noreferrer" className="rounded-lg px-2 py-2 text-xs text-[var(--accent)]">Download</a>
      <button aria-label={`Delete ${row.original_filename || row.label}`} disabled={blocked || row.is_active || rows.length < 2} onClick={() => void remove(row)} className="rounded-lg p-2 text-[var(--text-muted)] disabled:opacity-30"><Icon name="trash" size={15} /></button>
    </article>)}</div>
    {rows.length >= 3 && <p className="mt-3 text-xs leading-6 text-[var(--text-secondary)]">All 3 slots are filled. Remove a non-current file to upload a replacement.</p>}
  </section>;
}
