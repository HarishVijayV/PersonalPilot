"use client";
import { useEffect, useState } from "react";
import { request } from "@/lib/api";

export type MaskerSource = "auto" | "modal" | "laptop";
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

export default function MaskerSourceControl({ source, onChange, disabled, previewId }: {
  source: MaskerSource;
  onChange: (source: MaskerSource) => void;
  disabled: boolean;
  previewId?: string;
}) {
  const [sources, setSources] = useState<Sources | null>(null);
  const [checking, setChecking] = useState(false);
  const [error, setError] = useState("");
  async function check() {
    setChecking(true);
    setError("");
    try {
      setSources(await request<Sources>("/privacy/sources"));
    } catch (error) {
      setError((error as Error).message);
    } finally {
      setChecking(false);
    }
  }
  useEffect(() => {
    let active = true;
    void request<Sources>("/privacy/sources")
      .then((result) => { if (active) setSources(result); })
      .catch(() => {});
    return () => { active = false; };
  }, [previewId]);
  const laptop = sources?.laptop;
  return (
    <div className="mt-2 shrink-0 rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-card)] px-3 py-2">
      <div className="flex flex-wrap items-center gap-2">
        <span className="mr-1 text-xs font-medium">Masking model</span>
        <div role="group" aria-label="Masking source" className="flex rounded-lg bg-[var(--surface-sunken)] p-0.5">
          {(["auto", "modal", "laptop"] as const).map((value) => (
            <button type="button" key={value} aria-pressed={source === value}
              disabled={disabled} onClick={() => onChange(value)}
              className={`rounded-md px-3 py-1.5 text-xs transition disabled:opacity-50 ${source === value ? "bg-[var(--accent)] font-medium text-[var(--accent-text)]" : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"}`}>
              {value === "auto" ? "Auto" : value === "modal" ? "Modal" : "Local"}
            </button>
          ))}
        </div>
        <span role="status" className={`text-[11px] ${laptop?.available ? "text-[var(--accent)]" : "text-[var(--text-muted)]"}`}>
          {laptop ? laptop.available ? `${laptop.label} · ${laptop.busy ? "busy" : "reachable"}${laptop.last_compute_at ? " · last used compute" : ""}` : "Local model offline / not paired" : "Local model status unchecked"}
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
      {error && <p role="alert" className="mt-1 text-xs text-amber-600 dark:text-amber-400">{error}</p>}
      <details className="mt-1 text-[10px] leading-5 text-[var(--text-muted)]">
        <summary className="cursor-pointer">Start locally</summary>
        <p>Double-click <code>start-masker.bat</code> in your PersonalPilot folder for the model and tunnel only. Use <code>start-personalpilot.bat</code> for the complete localhost app. The browser cannot start these files for you.</p>
        <p>Use <code>-Cpu</code> to force CPU or <code>-Gpu</code> to use the Windows CUDA runtime with a compatible NVIDIA driver. Local previews have a separate daily budget; selecting Local makes no Modal call.</p>
      </details>
    </div>
  );
}
