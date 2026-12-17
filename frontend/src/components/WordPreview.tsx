"use client";
import { useEffect, useRef, useState } from "react";
import { api } from "@/lib/api";
import { renderWordPreview, wordPreviewDocument } from "@/lib/wordPreview";
import Icon from "./Icon";

type Preview = Awaited<ReturnType<typeof renderWordPreview>>;
export default function WordPreview({ versionId, unsaved }: { versionId: string; unsaved: boolean }) {
  const [result, setResult] = useState<{ id: string; preview?: Preview; error?: string } | null>(null);
  const [zoom, setZoom] = useState("fit"), [expanded, setExpanded] = useState(false);
  const [width, setWidth] = useState(600);
  const container = useRef<HTMLDivElement>(null), dialog = useRef<HTMLDialogElement>(null);
  const preview = result?.id === versionId ? result.preview : undefined;
  const error = result?.id === versionId ? result.error : undefined;

  useEffect(() => {
    const controller = new AbortController();
    void api.previewResumeWord(versionId, controller.signal).then(renderWordPreview).then(preview => {
      if (!controller.signal.aborted) setResult({ id: versionId, preview });
    }).catch(error => {
      if (!controller.signal.aborted) setResult({ id: versionId, error: error.message || "Word preview could not be opened." });
    });
    return () => controller.abort();
  }, [versionId]);

  useEffect(() => {
    const element = container.current;
    if (!element) return;
    const observer = new ResizeObserver(entries => setWidth(entries[0].contentRect.width));
    observer.observe(element);
    return () => observer.disconnect();
  }, [expanded]);

  useEffect(() => {
    const element = dialog.current;
    if (expanded && element && !element.open) element.showModal();
    return () => { if (element?.open) element.close(); };
  }, [expanded]);

  const pageWidth = preview?.width || 816;
  const scale = zoom === "fit" ? Math.min(1, (width - 24) / (pageWidth + 32)) : zoom === "spread" ? Math.min(1, (width - 24) / (pageWidth * 2 + 48)) : Number(zoom) / 100;
  const source = preview ? wordPreviewDocument(preview.styles, preview.body, scale, zoom === "spread", width) : undefined;
  function toggleExpanded() {
    if (!expanded && (preview?.pages || 0) > 1 && window.innerWidth >= 1024) setZoom("spread");
    else if (expanded && zoom === "spread") setZoom("fit");
    setExpanded(!expanded);
  }
  const content = <div ref={container} className="flex h-full min-h-0 flex-1 flex-col overflow-hidden">
    <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-[var(--border-subtle)] px-3 py-2 text-[11px]">
      <span className="font-medium">Formatted Word preview{preview ? ` · ${preview.pages} ${preview.pages === 1 ? "page" : "pages"}` : ""}</span>
      <div className="flex items-center gap-2">
        <select aria-label="Word preview zoom" value={zoom} onChange={event => setZoom(event.target.value)} className="rounded-md border border-[var(--border-subtle)] bg-[var(--surface-page)] px-2 py-1">
          <option value="fit">Fit width</option><option value="spread">Two pages</option><option value="75">75%</option><option value="100">100%</option><option value="125">125%</option>
        </select>
        <button type="button" aria-label={expanded ? "Close expanded preview" : "Expand Word preview"} onClick={toggleExpanded} className="rounded-md px-2 py-1.5 text-[var(--accent)] hover:bg-[var(--surface-sunken)]">{expanded ? <Icon name="close" size={16} /> : "Expand"}</button>
      </div>
    </div>
    <p className="shrink-0 px-3 py-1.5 text-[10px] text-[var(--text-secondary)]">{unsaved ? "Showing the saved version. Save your edits to update this preview." : "Word formatting preview. Fonts and pagination may differ slightly from Microsoft Word."}</p>
    {error ? <div role="alert" className="p-5 text-xs leading-6"><p>{error}</p><p className="mt-2">Download Word to view this file, or use Edit Word for its text.</p></div> : !preview ? <p role="status" className="flex items-center gap-2 p-5 text-xs"><span className="h-3 w-3 animate-spin rounded-full border-2 border-[var(--border-subtle)] border-t-[var(--accent)]" />Opening formatted Word preview…</p> : <iframe key={`${versionId}:${zoom}:${Math.round(width)}`} title="Word resume formatted preview" sandbox="allow-popups allow-popups-to-escape-sandbox" referrerPolicy="no-referrer" srcDoc={source} className="min-h-0 w-full flex-1 border-0 bg-gray-200" />}
  </div>;

  return expanded ? <dialog ref={dialog} aria-label="Expanded Word preview" onCancel={event => { event.preventDefault(); toggleExpanded(); }} className="fixed inset-0 m-auto flex h-[94dvh] max-h-none w-[96vw] max-w-[1400px] flex-col overflow-hidden rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-card)] p-0 text-[var(--text-primary)] shadow-xl backdrop:bg-black/60">{content}</dialog> : content;
}
