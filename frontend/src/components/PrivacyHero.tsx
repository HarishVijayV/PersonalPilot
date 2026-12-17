"use client";
import { useEffect, useState, useSyncExternalStore, type CSSProperties } from "react";
import Icon from "./Icon";

type Stop = "you" | "mask" | "model" | "map" | "python" | "gmail";
const positions: Record<Stop, [string, string]> = {
  you: ["-35cqw", "-110px"], mask: ["0px", "-110px"], model: ["35cqw", "-110px"],
  map: ["-35cqw", "110px"], python: ["0px", "110px"], gmail: ["35cqw", "110px"],
};
const phases: { label: string; code: string; note: string; from: Stop; to: Stop }[] = [
  { label: "Your request", code: 'Send “Hi Jack” to jack@example.com.', note: "Your original message travels into the masking gateway.", from: "you", to: "mask" },
  { label: "Private details become labels", code: 'Send “Hi [PERSON_NAME_1]” to [EMAIL_1].', note: "The original ↔ label pairs stay in the encrypted private map. Only this masked message goes to reasoning.", from: "mask", to: "model" },
  { label: "The model prepares a tool call", code: 'prepare_email(\n  to="[EMAIL_1]", body="Hi [PERSON_NAME_1]"\n)', note: "The model uses the same labels. It never receives the private map.", from: "model", to: "python" },
  { label: "Python matches the private map", code: 'To: jack@example.com\nMessage: Hi Jack', note: "Trusted Python resolves the approved labels into an exact email draft for you to review.", from: "python", to: "gmail" },
  { label: "You approve. Gmail sends.", code: '✓ Approved\n“Hi Jack” → jack@example.com', note: "The real action receives the exact values only after your separate approval.", from: "gmail", to: "python" },
  { label: "The receipt returns masked", code: '{ "recipient": "[EMAIL_1]", "status": "sent" }', note: "Python masks the action result before it reaches the reasoning model again.", from: "python", to: "model" },
  { label: "The model replies with a label", code: 'Your email to [EMAIL_1] was sent.', note: "Even the final model reply contains the label, not your original email.", from: "model", to: "python" },
  { label: "Python restores your displayed reply", code: 'Your email to jack@example.com was sent.', note: "Python matches [EMAIL_1] in the encrypted map. You see the restored answer; the model never does.", from: "python", to: "you" },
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
  const coordinates: Record<Stop, [number, number]> = { you:[90,40], mask:[300,40], model:[510,40], map:[90,260], python:[300,260], gmail:[510,260] };
  const [fromX,fromY] = coordinates[phase.from], [toX,toY] = coordinates[phase.to];
  const path = `M${fromX} ${fromY} Q${fromX} 150 300 150 Q${toX} 150 ${toX} ${toY}`;

  return <section aria-label="Illustrated privacy workflow" className="w-full">
    <p className="flex items-center gap-2 text-[11px] font-semibold uppercase tracking-[.16em] text-[var(--accent)]"><span className="h-1.5 w-1.5 rounded-full bg-current" />A little clarity. More control.</p>
    <h2 className="mt-3 max-w-xl text-3xl font-semibold leading-[1.15] tracking-tight sm:text-4xl lg:text-[40px]">Your next step.<br /><span className="text-[var(--text-secondary)]">With privacy in the loop.</span></h2>
    <p className="mt-3 max-w-xl text-sm leading-6 text-[var(--text-secondary)]">Bring your documents, connected tools and career tasks together. See how Privacy Lab keeps private values out of reasoning.</p>
    <div className="mt-5 overflow-hidden">
      <div className="flex min-h-12 items-center justify-between gap-3 border-b border-[var(--border-subtle)] px-4 py-2">
        <span aria-label="Current message route" className="flex items-center gap-2 text-xs font-medium text-[var(--text-secondary)]">{nodes.find(node => node.id === phase.from)?.label}<Icon name="chevron" size={14} />{nodes.find(node => node.id === phase.to)?.label}</span>
        <div className="flex items-center gap-1">
          <button type="button" aria-label="Previous privacy step" title="Previous step" onClick={() => change(-1)} className="rounded-lg p-2 text-[var(--text-secondary)] hover:bg-[var(--surface-sunken)]"><Icon name="chevron" size={16} className="rotate-180" /></button>
          <button type="button" aria-label={moving ? "Pause privacy illustration" : "Play privacy illustration"} title={moving ? "Pause" : "Play"} onClick={() => { if (reduced) change(1); else setPlaying(!playing); }} className="rounded-lg p-2 text-[var(--accent)] hover:bg-[var(--surface-sunken)]">
            <svg width="16" height="16" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true">{moving ? <path d="M4 3h3v10H4zm5 0h3v10H9z" /> : <path d="m5 2 9 6-9 6z" />}</svg>
          </button>
          <button type="button" aria-label="Next privacy step" title="Next step" onClick={() => change(1)} className="rounded-lg p-2 text-[var(--text-secondary)] hover:bg-[var(--surface-sunken)]"><Icon name="chevron" size={16} /></button>
        </div>
      </div>
      <div className="relative isolate h-[300px] overflow-hidden [container-type:inline-size]" aria-label="Animated message travelling between privacy services">
        <svg viewBox="0 0 600 300" preserveAspectRatio="none" aria-hidden="true" className="absolute inset-0 h-full w-full text-[var(--accent)]">
          <defs><marker id="privacy-route-arrow" markerWidth="8" markerHeight="8" refX="7" refY="4" orient="auto"><path d="M1 1 7 4 1 7" fill="none" stroke="currentColor" strokeWidth="1.4" /></marker></defs>
          <path className={moving ? "pilot-wire" : ""} d={path} stroke="currentColor" strokeWidth="1.5" strokeDasharray="4 7" markerEnd="url(#privacy-route-arrow)" fill="none" />
        </svg>
        {nodes.map((node) => <div key={node.id} data-active={node.id === phase.from} aria-current={node.id === phase.from ? "step" : undefined} style={{ left: node.x }} className={`absolute z-10 flex w-[88px] -translate-x-1/2 flex-col items-center gap-1.5 px-1 py-2 text-center sm:w-[116px] ${node.bottom ? "bottom-3" : "top-3"} ${node.id === phase.from ? "font-semibold text-[var(--accent)]" : "text-[var(--text-muted)]"}`}><span className={`grid h-7 w-7 place-items-center rounded-full bg-[var(--surface-page)] ${node.id === phase.from ? "ring-1 ring-[var(--accent)]" : ""}`}><Icon name={node.icon} size={18} /></span><span className="bg-[var(--surface-page)] text-[10px] sm:text-xs">{node.label}</span></div>)}
        <div className="absolute inset-x-0 top-1/2 z-20 -translate-y-1/2 px-4 sm:px-6">
          <div key={step} style={travel} className={`mx-auto flex min-h-[128px] w-full items-center justify-center rounded-xl bg-[var(--surface-page)] px-4 py-4 ${moving ? "pilot-packet" : ""}`}>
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
        0% { transform: translate(var(--from-x), var(--from-y)) scale(.28); opacity: .8; }
        16%, 76% { transform: translate(0, 0) scale(1); opacity: 1; }
        100% { transform: translate(var(--to-x), var(--to-y)) scale(.28); opacity: .8; }
      }
      @keyframes pilot-wire-travel { to { stroke-dashoffset: -24; } }
    `}</style>
  </section>;
}
