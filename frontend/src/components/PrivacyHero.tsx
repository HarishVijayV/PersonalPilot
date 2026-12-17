"use client";
import { useEffect, useState, useSyncExternalStore, type CSSProperties } from "react";
import Icon from "./Icon";

type Stop = "you" | "mask" | "model" | "map" | "python" | "gmail";
const positions: Record<Stop, [string, string]> = {
  you: ["-42%", "-112px"], mask: ["0%", "-112px"], model: ["42%", "-112px"],
  map: ["-42%", "112px"], python: ["0%", "112px"], gmail: ["42%", "112px"],
};
const phases: { label: string; code: string; note: string; from: Stop; to: Stop }[] = [
  { label: "Your request", code: 'Send “Hi Maya” to maya@example.com.', note: "Your original message travels into the masking gateway.", from: "you", to: "mask" },
  { label: "Private details become labels", code: 'Send “Hi [PERSON_NAME_1]” to [EMAIL_1].', note: "The original ↔ label pairs stay in the encrypted private map. Only this masked message goes to reasoning.", from: "mask", to: "model" },
  { label: "The model prepares a tool call", code: 'prepare_email(\n  to="[EMAIL_1]", body="Hi [PERSON_NAME_1]"\n)', note: "The model uses the same labels. It never receives the private map.", from: "model", to: "python" },
  { label: "Python matches the private map", code: 'To: maya@example.com\nMessage: Hi Maya', note: "Trusted Python resolves the approved labels into an exact email draft for you to review.", from: "python", to: "gmail" },
  { label: "You approve. Gmail sends.", code: '✓ Approved\n“Hi Maya” → maya@example.com', note: "The real action receives the exact values only after your separate approval.", from: "gmail", to: "python" },
  { label: "The receipt returns masked", code: '{ "recipient": "[EMAIL_1]", "status": "sent" }', note: "Python masks the action result before it reaches the reasoning model again.", from: "python", to: "model" },
  { label: "The model replies with a label", code: 'Your email to [EMAIL_1] was sent.', note: "Even the final model reply contains the label, not your original email.", from: "model", to: "python" },
  { label: "Python restores your displayed reply", code: 'Your email to maya@example.com was sent.', note: "Python matches [EMAIL_1] in the encrypted map. You see the restored answer; the model never does.", from: "python", to: "you" },
];
const nodes: { id: Stop; label: string; icon: string; x: string; bottom?: boolean }[] = [
  { id: "you", label: "Your message", icon: "chat", x: "15%" },
  { id: "mask", label: "Masking", icon: "shield", x: "50%" },
  { id: "model", label: "Reasoning LLM", icon: "spark", x: "85%" },
  { id: "map", label: "Private map", icon: "grid", x: "15%", bottom: true },
  { id: "python", label: "Trusted Python", icon: "code", x: "50%", bottom: true },
  { id: "gmail", label: "Approved Gmail", icon: "send", x: "85%", bottom: true },
];
function subscribeMotion(callback: () => void) {
  const media = window.matchMedia("(prefers-reduced-motion: reduce)");
  media.addEventListener("change", callback);
  return () => media.removeEventListener("change", callback);
}
const getMotion = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;

export default function PrivacyHero() {
  const [step, setStep] = useState(0), [playing, setPlaying] = useState(true);
  const reduced = useSyncExternalStore(subscribeMotion, getMotion, () => true);
  const moving = playing && !reduced, phase = phases[step];
  useEffect(() => {
    if (!moving) return;
    const timer = setInterval(() => setStep((value) => (value + 1) % phases.length), 5200);
    return () => clearInterval(timer);
  }, [moving]);
  function change(direction: number) { setPlaying(false); setStep((value) => (value + direction + phases.length) % phases.length); }
  const travel = { "--from-x": positions[phase.from][0], "--from-y": positions[phase.from][1],
    "--to-x": positions[phase.to][0], "--to-y": positions[phase.to][1] } as CSSProperties;

  return <section aria-label="Illustrated privacy workflow" className="mx-auto w-full max-w-2xl">
    <p className="flex items-center gap-2 text-[11px] font-semibold uppercase tracking-[.16em] text-[var(--accent)]"><span className="h-1.5 w-1.5 rounded-full bg-current" />A little clarity. More control.</p>
    <h2 className="mt-3 max-w-xl text-3xl font-semibold leading-[1.15] tracking-tight sm:text-4xl lg:text-[40px]">Your next step.<br /><span className="text-[var(--text-secondary)]">With privacy in the loop.</span></h2>
    <p className="mt-3 max-w-xl text-sm leading-6 text-[var(--text-secondary)]">Bring your documents, connected tools and career tasks together. See how Privacy Lab keeps private values out of reasoning.</p>
    <div className="mt-5 overflow-hidden rounded-2xl border border-[var(--border-strong)] bg-[var(--surface-card)]">
      <div className="flex min-h-12 items-center justify-between gap-3 border-b border-[var(--border-subtle)] px-4 py-2">
        <span className="flex items-center gap-1.5 text-[11px] font-medium text-[var(--text-secondary)]"><Icon name="shield" size={14} />Privacy in motion</span>
        <div className="flex items-center gap-1">
          <button type="button" aria-label="Previous privacy step" title="Previous step" onClick={() => change(-1)} className="rounded-lg p-2 text-[var(--text-secondary)] hover:bg-[var(--surface-sunken)]"><Icon name="chevron" size={16} className="rotate-180" /></button>
          <button type="button" aria-label={moving ? "Pause privacy illustration" : "Play privacy illustration"} title={moving ? "Pause" : "Play"} onClick={() => { if (reduced) change(1); else setPlaying(!playing); }} className="rounded-lg border border-[var(--border-subtle)] p-2 text-[var(--accent)]">
            <svg width="16" height="16" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true">{moving ? <path d="M4 3h3v10H4zm5 0h3v10H9z" /> : <path d="m5 2 9 6-9 6z" />}</svg>
          </button>
          <button type="button" aria-label="Next privacy step" title="Next step" onClick={() => change(1)} className="rounded-lg p-2 text-[var(--text-secondary)] hover:bg-[var(--surface-sunken)]"><Icon name="chevron" size={16} /></button>
        </div>
      </div>
      <div className="relative isolate h-[300px] overflow-hidden" aria-label="Animated message travelling between privacy services">
        <svg viewBox="0 0 600 300" preserveAspectRatio="none" aria-hidden="true" className="absolute inset-0 h-full w-full text-[var(--accent)]">
          <path d="M90 40H510M90 260H510M90 40V260M300 40V260M510 40V260" stroke="var(--border-subtle)" strokeWidth="1" fill="none" />
          <path className={moving ? "pilot-wire" : ""} d="M90 40H510V260H90V40M300 40V260" stroke="currentColor" strokeOpacity=".45" strokeWidth="1.5" strokeDasharray="3 9" fill="none" />
        </svg>
        {nodes.map((node) => <div key={node.id} style={{ left: node.x }} className={`absolute z-10 flex w-[88px] -translate-x-1/2 flex-col items-center gap-1.5 rounded-xl border px-1.5 py-2 text-center sm:w-[112px] ${node.bottom ? "bottom-3" : "top-3"} ${node.id === phase.from || node.id === phase.to || node.id === "map" && [1,3,7].includes(step) ? "border-[var(--accent)] bg-[var(--surface-sunken)] text-[var(--accent)]" : "border-[var(--border-strong)] bg-[var(--surface-card)] text-[var(--text-muted)]"}`}><Icon name={node.icon} size={17} /><span className="text-[10px] font-medium sm:text-[11px]">{node.label}</span></div>)}
        <div className="absolute inset-x-0 top-1/2 z-20 -translate-y-1/2 px-4 sm:px-6">
          <div key={step} style={travel} className={`mx-auto flex min-h-[128px] w-full items-center justify-center rounded-2xl border border-[var(--accent)] bg-[var(--surface-card)] px-4 py-4 shadow-sm ${moving ? "pilot-packet" : ""}`}>
            <p className={`w-full whitespace-pre-wrap break-words text-center leading-7 text-[var(--text-primary)] [overflow-wrap:anywhere] ${step === 2 || step === 5 ? "font-mono text-[12px] sm:text-sm" : "text-base font-medium sm:text-xl"}`}>{phase.code}</p>
          </div>
        </div>
      </div>
      <div className="border-t border-[var(--border-subtle)] px-4 py-3">
        <div className="grid" aria-live="off">{phases.map((item,index) => <div key={item.label} aria-hidden={step !== index} className={`col-start-1 row-start-1 min-w-0 ${step === index ? "" : "invisible"}`}><div className="flex items-start justify-between gap-3"><p className="text-xs font-semibold">{item.label}</p><span className="shrink-0 text-[10px] tabular-nums text-[var(--text-muted)]">{index + 1} / {phases.length}</span></div><p className="mt-2 text-[11px] leading-5 text-[var(--text-secondary)]">{item.note}</p></div>)}</div>
      </div>
    </div>
    <p className="mt-3 text-[10px] text-[var(--text-muted)]">Fictional example · no model calls or emails sent.</p>
    <style jsx>{`
      .pilot-packet { animation: pilot-transfer 5.2s ease-in-out both; transform-origin: center; }
      .pilot-wire { animation: pilot-wire-travel 1.5s linear infinite; }
      @keyframes pilot-transfer {
        0% { transform: translate(var(--from-x), var(--from-y)) scale(.08); opacity: 0; }
        16%, 76% { transform: translate(0, 0) scale(1); opacity: 1; }
        96%, 100% { transform: translate(var(--to-x), var(--to-y)) scale(.08); opacity: 0; }
      }
      @keyframes pilot-wire-travel { to { stroke-dashoffset: -24; } }
    `}</style>
  </section>;
}
