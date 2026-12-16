"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { request } from "@/lib/api";

export type MaskerSource = "auto" | "modal" | "laptop";
export interface LocalMaskerAvailability {
  available: boolean | null;
  autoLocal: boolean;
}
interface Sources {
  default_source: MaskerSource;
  laptop: {
    available: boolean;
    state: string;
    label: string;
    last_compute_at?: string;
    busy?: boolean;
  };
}

export default function MaskerSourceControl({ source, onChange, disabled, previewId, onAvailabilityChange }: {
  source: MaskerSource;
  onChange: (source: MaskerSource) => void;
  disabled: boolean;
  previewId?: string;
  onAvailabilityChange: (value: LocalMaskerAvailability) => void;
}) {
  const [sources, setSources] = useState<Sources | null>(null);
  const [checking, setChecking] = useState(false);
  const [error, setError] = useState("");
  const sequence = useRef(0), autoLocal = useRef(false), lastCheck = useRef(0);
  const check = useCallback(async () => {
    const attempt = ++sequence.current;
    lastCheck.current = Date.now();
    setChecking(true);
    setError("");
    onAvailabilityChange({ available: null, autoLocal: autoLocal.current });
    try {
      const result = await request<Sources>("/privacy/sources");
      if (attempt !== sequence.current) return;
      autoLocal.current = result.default_source === "laptop";
      setSources(result);
      onAvailabilityChange({ available: result.laptop.available, autoLocal: autoLocal.current });
    } catch (error) {
      if (attempt !== sequence.current) return;
      setSources(null);
      setError((error as Error).message);
      onAvailabilityChange({ available: false, autoLocal: autoLocal.current });
    } finally {
      if (attempt === sequence.current) setChecking(false);
    }
  }, [onAvailabilityChange]);
  const invalidateChecks = useCallback(() => { sequence.current++; }, []);
  useEffect(() => {
    let disposed = false;
    void Promise.resolve().then(() => { if (!disposed) void check(); });
    const onFocus = () => {
      if (!document.hidden && Date.now() - lastCheck.current > 15000) void check();
    };
    window.addEventListener("focus", onFocus);
    return () => {
      disposed = true;
      invalidateChecks();
      window.removeEventListener("focus", onFocus);
    };
  }, [check, previewId, invalidateChecks]);
  const laptop = sources?.laptop;
  return (
    <div className="flex min-w-0 flex-wrap items-center gap-2">
        <span className="text-[11px] text-[var(--text-muted)]">Masker</span>
        <div role="group" aria-label="Masking source" className="flex rounded-lg bg-[var(--surface-sunken)] p-0.5">
          {(["auto", "modal", "laptop"] as const).map((value) => (
            <button type="button" key={value} aria-pressed={source === value}
              disabled={disabled || (value === "laptop" && (checking || !laptop?.available))}
              title={value === "laptop" && !laptop?.available ? "Start start-masker.bat on your paired computer, then check the connection." : undefined}
              onClick={() => onChange(value)}
              className={`rounded-md px-2.5 py-1 text-[11px] transition disabled:opacity-50 ${source === value ? "bg-[var(--accent)] font-medium text-[var(--accent-text)]" : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"}`}>
              {value === "auto" ? "Auto" : value === "modal" ? "Modal" : "Local"}
            </button>
          ))}
        </div>
        <span role="status" title={laptop?.available ? `${laptop.label} · ${laptop.busy ? "busy" : "reachable"} · compute reflects last verified use` : "Start start-masker.bat, then check the local connection."}
          className={`text-[10px] ${laptop?.available ? "text-[var(--accent)]" : "text-[var(--text-muted)]"}`}>
          {checking ? "Checking…" : laptop?.available ? laptop.last_compute_at ? laptop.label.replace(/^Local\s*·\s*/, "") : "Local ready" : "Local offline"}
        </span>
        <button type="button" aria-label="Check local connection" title="Check local connection" disabled={checking || disabled} onClick={() => void check()}
          className="rounded-md px-1.5 py-1 text-sm text-[var(--accent)] hover:bg-[var(--surface-sunken)] disabled:opacity-50">
          <span aria-hidden>{checking ? "…" : "↻"}</span>
        </button>
      <details className="relative text-[11px] leading-5 text-[var(--text-secondary)]">
        <summary aria-label="Masker connection help" className="grid h-6 w-6 cursor-pointer list-none place-items-center rounded-full border border-[var(--border-subtle)] text-[var(--text-muted)] hover:text-[var(--text-primary)]">?</summary>
        <div className="absolute right-0 top-full z-40 mt-2 w-80 max-w-[calc(100vw-3rem)] space-y-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-card)] p-4 shadow-xl">
      <p>
        {source === "auto" ? sources?.default_source === "laptop" ? "Auto uses your local model." : "Auto tries Modal, then your paired local model if Modal fails." : source === "modal" ? "Modal only. Local fallback is off for this request." : "Local model only. Start start-masker.bat on your paired computer; keep it awake."}
        {" "}Connection checks do not run inference. GPU names appear only after verified use.
      </p>
      {source === "laptop" && !checking && !laptop?.available && (
        <p className="text-amber-600 dark:text-amber-400">Local is unavailable. Start the BAT and check again, or choose Modal. Your selection is kept; nothing switches to cloud automatically.</p>
      )}
      {error && <p className="text-amber-600 dark:text-amber-400">{error}</p>}
        <p>Double-click <code>start-masker.bat</code>, keep your computer awake, then use ↻ to check the connection. The website cannot start a BAT file.</p>
        <p>GPU mode runs on Windows CUDA. <code>start-personalpilot.bat</code> also starts the local website/API in Docker. Use <code>-Cpu</code> for Docker CPU mode.</p>
        <p>Selecting Local makes no Modal call. The model loads per request; a GPU label describes its last verified use.</p>
        </div>
      </details>
    </div>
  );
}
