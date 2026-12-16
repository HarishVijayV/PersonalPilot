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
    <div className="mt-2 shrink-0 rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-card)] px-3 py-2">
      <div className="flex flex-wrap items-center gap-2">
        <span className="mr-1 text-xs font-medium">Masking model</span>
        <div role="group" aria-label="Masking source" className="flex rounded-lg bg-[var(--surface-sunken)] p-0.5">
          {(["auto", "modal", "laptop"] as const).map((value) => (
            <button type="button" key={value} aria-pressed={source === value}
              disabled={disabled || (value === "laptop" && (checking || !laptop?.available))}
              title={value === "laptop" && !laptop?.available ? "Start start-masker.bat on your paired computer, then check the connection." : undefined}
              onClick={() => onChange(value)}
              className={`rounded-md px-3 py-1.5 text-xs transition disabled:opacity-50 ${source === value ? "bg-[var(--accent)] font-medium text-[var(--accent-text)]" : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"}`}>
              {value === "auto" ? "Auto" : value === "modal" ? "Modal" : "Local"}
            </button>
          ))}
        </div>
        <span role="status" className={`text-[11px] ${laptop?.available ? "text-[var(--accent)]" : "text-[var(--text-muted)]"}`}>
          {checking ? "Checking local connection…" : laptop ? laptop.available ? `${laptop.label} · ${laptop.busy ? "busy" : "reachable"}${laptop.last_compute_at ? " · last used compute" : ""}` : "Local model offline / not paired" : "Local connection not verified"}
        </span>
        <button type="button" disabled={checking || disabled} onClick={() => void check()}
          className="ml-auto rounded-md px-2 py-1 text-[11px] text-[var(--accent)] underline underline-offset-2 disabled:opacity-50">
          {checking ? "Checking…" : "Check connection"}
        </button>
      </div>
      <p className="mt-1 text-[10px] leading-5 text-[var(--text-muted)]">
        {source === "auto" ? sources?.default_source === "laptop" ? "Auto uses your local model." : "Auto tries Modal, then your paired local model if Modal fails." : source === "modal" ? "Modal only. Local fallback is off for this request." : "Local model only. Start start-masker.bat on your paired computer; keep it awake."}
        {" "}Connection checks do not run inference. GPU names appear only after verified use.
      </p>
      {source === "laptop" && !checking && !laptop?.available && (
        <p role="status" className="mt-1 text-[11px] text-amber-600 dark:text-amber-400">Local is unavailable. Start the BAT and check again, or choose Modal. Your selection is kept; nothing switches to cloud automatically.</p>
      )}
      {error && <p role="alert" className="mt-1 text-xs text-amber-600 dark:text-amber-400">{error}</p>}
      <details className="mt-1 text-[10px] leading-5 text-[var(--text-muted)]">
        <summary className="cursor-pointer">Start locally</summary>
        <p>Double-click <code>start-masker.bat</code> on your computer: it starts the model bridge and tunnel, then registers the connection with the deployed backend. Return here and click Check connection to enable Local. The website cannot start a BAT file.</p>
        <p>GPU mode uses Windows CUDA; the model loads when a request arrives. <code>start-personalpilot.bat</code> also starts the localhost website and API in Docker.</p>
        <p>Use <code>-Cpu</code> to force CPU or <code>-Gpu</code> to use the Windows CUDA runtime with a compatible NVIDIA driver. Local previews have a separate daily budget; selecting Local makes no Modal call.</p>
      </details>
    </div>
  );
}
