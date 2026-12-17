"use client";
import { useEffect, useState, useSyncExternalStore } from "react";
import Icon from "./Icon";

const phases = [
  { title: "A useful request. A private detail.", label: "Your message", code: 'Send “Hi Maya” to maya@example.com.', note: "A fictional email demonstrates the flow. Nothing is sent." },
  { title: "Replace private values. Keep their meaning.", label: "Mask + encrypted vault", code: 'Send “Hi [PERSON_NAME_1]” to [EMAIL_1].', note: "Python keeps the original ↔ label pairs outside the reasoning model." },
  { title: "The model works with labels.", label: "Reasoning → tool request", code: 'prepare_email(\n  to="[EMAIL_1]", body="Hi [PERSON_NAME_1]"\n)', note: "The reasoning model sees the task and aliases, never the original mapping." },
  { title: "Python unlocks only what the action needs.", label: "Trusted Python", code: 'Email draft\nTo: maya@example.com\nMessage: Hi Maya', note: "The trusted backend resolves approved labels into the exact email preview." },
  { title: "You see the plan. You approve the action.", label: "Your approval → Gmail", code: '✓ You approve the exact email\n→ Gmail sends “Hi Maya” to maya@example.com', note: "External writes wait for a separate user approval." },
  { title: "Even the receipt goes back masked.", label: "Tool → reasoning model", code: '{ recipient: "[EMAIL_1]", status: "sent" }', note: "The reasoning model receives a masked result, without the original email." },
  { title: "The model replies with the same label.", label: "Model → masked reply", code: 'Your email to [EMAIL_1] was sent.', note: "The reasoning model writes its final reply using the label. It still does not know the original email." },
  { title: "A familiar result, with private reasoning.", label: "Python matches the map → your reply", code: 'Your email to maya@example.com was sent.', note: "Python matches [EMAIL_1] in the encrypted map, then restores maya@example.com only for your displayed reply." },
];
function subscribeMotion(callback: () => void) { const media = window.matchMedia("(prefers-reduced-motion: reduce)"); media.addEventListener("change", callback); return () => media.removeEventListener("change", callback); }
const getMotion = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;
export default function PrivacyHero() {
  const [step, setStep] = useState(0), [playing, setPlaying] = useState(true);
  const reduced = useSyncExternalStore(subscribeMotion, getMotion, () => true);
  useEffect(() => { if (!playing || reduced) return; const timer = setInterval(() => setStep((value) => (value + 1) % phases.length), 3300); return () => clearInterval(timer); }, [playing, reduced]);
  return <section aria-label="Illustrated privacy workflow" className="mx-auto w-full max-w-2xl">
    <p className="flex items-center gap-2 text-[11px] font-semibold uppercase tracking-[.16em] text-[var(--accent)]"><span className="h-1.5 w-1.5 rounded-full bg-current" />A little clarity. More control.</p>
    <h2 className="mt-3 max-w-xl text-3xl font-semibold leading-[1.15] tracking-tight sm:text-4xl lg:text-[40px]">Your next step.<br /><span className="text-[var(--text-secondary)]">With privacy in the loop.</span></h2>
    <p className="mt-3 max-w-xl text-sm leading-6 text-[var(--text-secondary)]">Bring your documents, connected tools and career tasks together. See how Privacy Lab keeps private values out of reasoning.</p>
    <div className="mt-5 overflow-hidden rounded-2xl border border-[var(--border-strong)] bg-[var(--surface-card)]">
      <div className="flex items-center justify-between border-b border-[var(--border-subtle)] px-4 py-3 text-[10px] text-[var(--text-muted)]"><span className="flex items-center gap-1.5"><Icon name="shield" size={13} />Privacy Lab · illustrated example</span><button aria-label={playing && !reduced ? "Pause privacy illustration" : "Play privacy illustration"} onClick={() => { if (reduced) setStep((value) => (value + 1) % phases.length); else setPlaying(!playing); }} className="rounded-md border border-[var(--border-subtle)] px-2 py-1.5 text-[var(--text-secondary)]">{reduced ? "Next step →" : playing ? "Pause" : "Play"}</button></div>
      <svg viewBox="0 0 640 245" role="img" aria-label="Message moves through masking, an encrypted mapping vault, alias-only reasoning and approved tools" className="max-h-[210px] w-full">
        <defs><marker id="pilot-arrow" markerWidth="7" markerHeight="7" refX="6" refY="3.5" orient="auto"><path d="m0 0 7 3.5L0 7" fill="none" stroke="var(--accent)" strokeWidth="1.3" /></marker></defs>
        <path d="M115 73H160m115 0h48m132 0h48M555 107v83H464m-135 0h-65m-63-43v-40" fill="none" stroke="var(--accent)" strokeWidth="1.5" markerEnd="url(#pilot-arrow)" />
        <path d="M463 173v-48h-73v-19" fill="none" stroke="var(--border-strong)" strokeWidth="1.2" strokeDasharray="4 4" markerEnd="url(#pilot-arrow)" />
        <text x="330" y="116" fontSize="9" fill="var(--text-muted)">aliases only →</text>
        {[{x:22,w:93,title:"Your task",sub:"Original message",active:step===0||step===7}, {x:160,w:115,title:"Masking",sub:"Fine-tuned Qwen",active:step===1}, {x:323,w:132,title:"Reasoning model",sub:"Labels. No originals.",active:step===2||step===5||step===6}, {x:503,w:114,title:"Approved action",sub:"Gmail · example",active:step===4}].map((node) => <g key={node.title}><rect x={node.x} y="40" width={node.w} height="66" rx="11" fill={node.active ? "var(--surface-sunken)" : "var(--surface-card)"} stroke={node.active ? "var(--accent)" : "var(--border-strong)"} strokeWidth={node.active ? 2 : 1} /><text x={node.x+node.w/2} y="66" textAnchor="middle" fontSize="11" fontWeight="600" fill="var(--text-primary)">{node.title}</text><text x={node.x+node.w/2} y="85" textAnchor="middle" fontSize="8.5" fill="var(--text-muted)">{node.sub}</text></g>)}
        <g><rect x="159" y="147" width="105" height="76" rx="11" fill="var(--surface-sunken)" stroke={step===1||step===3||step===7 ? "var(--accent)" : "var(--border-strong)"} strokeWidth="1.5" /><rect x="171" y="161" width="30" height="43" rx="4" fill="none" stroke="var(--text-muted)" /><circle cx="186" cy="181" r="6" fill="none" stroke="var(--accent)" /><path d="M186 175v12m-6-6h12" stroke="var(--accent)" /><text x="210" y="172" fontSize="9" fontWeight="600" fill="var(--text-primary)">Encrypted</text><text x="210" y="186" fontSize="9" fontWeight="600" fill="var(--text-primary)">map vault</text><text x="174" y="216" fontSize="8" fill="var(--text-muted)">[EMAIL_1] ↔ original</text></g>
        <g><rect x="329" y="151" width="135" height="66" rx="11" fill="var(--surface-card)" stroke={step===3||step===7 ? "var(--accent)" : "var(--border-strong)"} strokeWidth="1.5" /><text x="397" y="177" textAnchor="middle" fontSize="11" fontWeight="600" fill="var(--text-primary)">Trusted Python</text><text x="397" y="195" textAnchor="middle" fontSize="8.5" fill="var(--text-muted)">Resolve → review → restore</text></g>
        <g style={{ transform: `translate(${step===1 ? 265 : step===3 ? 281 : step===4 ? 474 : 286}px, ${step===1 ? 123 : step===3 ? 172 : step===4 ? 118 : 164}px)`, transition: reduced ? "none" : "transform 700ms ease-in-out" }}><rect x="0" y="0" width="25" height="23" rx="6" fill="var(--accent)" /><circle cx="8" cy="9" r="2" fill="var(--surface-card)" /><circle cx="17" cy="9" r="2" fill="var(--surface-card)" /><path d="M8 17h9M7 24v5m12-5v5" stroke="var(--accent)" strokeWidth="2" /><rect x="19" y="16" width="22" height="13" rx="3" fill="var(--surface-card)" stroke="var(--accent)" /><text x="30" y="25" textAnchor="middle" fontSize="8" fill="var(--accent)">[ ]</text></g>
      </svg>
      <div className="border-t border-[var(--border-subtle)] px-4 py-3 sm:px-5">
        <div className="grid" aria-live="off">
          {phases.map((item, index) => <div key={item.label} aria-hidden={step !== index} className={`col-start-1 row-start-1 min-w-0 ${step === index ? "" : "invisible pointer-events-none"}`}>
            <div className="flex items-center justify-between gap-3"><p className="text-xs font-semibold">{item.label}</p><span className="shrink-0 text-[10px] tabular-nums text-[var(--text-muted)]">{index + 1} / {phases.length}</span></div>
            <pre className="mt-2 min-h-[76px] whitespace-pre-wrap break-words rounded-xl bg-[var(--surface-sunken)] px-3 py-2 text-xs leading-5 text-[var(--text-primary)] [overflow-wrap:anywhere]">{item.code}</pre>
            <p className="mt-2 text-[11px] leading-5 text-[var(--text-secondary)]">{item.note}</p>
          </div>)}
        </div>
        <div className="mt-3 flex gap-1.5" aria-label="Illustration steps">{phases.map((item,index)=><button key={item.label} title={item.title} aria-label={item.label} aria-pressed={step===index} onClick={()=>{setStep(index);setPlaying(false);}} className={`h-1.5 flex-1 rounded-full ${step===index ? "bg-[var(--accent)]" : "bg-[var(--border-strong)]"}`} />)}</div>
      </div>
    </div><p className="mt-3 text-[10px] text-[var(--text-muted)]">Illustration only. No model calls, API requests or email sends.</p>
  </section>;
}
