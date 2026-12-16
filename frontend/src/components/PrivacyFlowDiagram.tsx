"use client";
import { useId } from "react";
import Icon from "./Icon";

export type FlowPhase = "input" | "mask" | "mapping" | "request" | "execution" | "result" | "reply" | "restore";
export type FlowRole = "input" | "mask" | "mapping" | "llm" | "python" | "tool" | "answer";
const nodes = [
  { role: "input", title: "Your input", shortTitle: "Your input", detail: "Original text", icon: "file", color: "#3b82f6", x: 14, y: 18 },
  { role: "mask", title: "Fine-tuned Qwen", shortTitle: "Qwen masker", detail: "Mask + review", icon: "shield", color: "#8b5cf6", x: 50, y: 18 },
  { role: "llm", title: "Reasoning LLM", shortTitle: "LLM", detail: "Labels only", icon: "spark", color: "#14b8a6", x: 86, y: 18 },
  { role: "python", title: "Trusted Python", shortTitle: "Python", detail: "Validate + remap", icon: "code", color: "#f59e0b", x: 86, y: 82 },
  { role: "tool", title: "Allowed tool", shortTitle: "Allowed tool", detail: "", icon: "settings", color: "#ec4899", x: 50, y: 82 },
  { role: "answer", title: "Your answer", shortTitle: "Your answer", detail: "Restored for you", icon: "chat", color: "#10b981", x: 14, y: 82 },
] as const;
const paths: Record<FlowPhase, string> = {
  input: "M3 18H14",
  mask: "M26 18H50",
  mapping: "M50 29V50",
  request: "M62 18H86",
  execution: "M86 29V82",
  result: "M74 82H50",
  reply: "M50 71V64Q50 61 54 61H72Q76 61 76 57V36Q76 32 80 32H82Q86 32 86 18",
  restore: "M86 29V97Q86 99 83 99H17Q14 99 14 96V82",
};
const roles: Record<FlowPhase, FlowRole> = { input: "input", mask: "mask", mapping: "mapping", request: "llm", execution: "python", result: "tool", reply: "llm", restore: "answer" };

export default function PrivacyFlowDiagram({ phase, playing, hasTool, toolLabel, onSelect }: {
  phase: FlowPhase;
  playing: boolean;
  hasTool: boolean;
  toolLabel: string;
  onSelect: (role: FlowRole) => void;
}) {
  const arrowId = `privacy-arrow-${useId().replace(/:/g, "")}`;
  const active = roles[phase];
  return (
    <div aria-label="Animated privacy flow diagram" className="relative h-[360px] min-h-[360px] min-w-0 rounded-xl bg-[var(--surface-page)] lg:h-full">
      <svg aria-hidden="true" className="pointer-events-none absolute inset-0 h-full w-full overflow-visible" viewBox="0 0 100 100" preserveAspectRatio="none">
        <defs><marker id={arrowId} viewBox="0 0 10 10" refX="8" refY="5" markerWidth="5" markerHeight="5" orient="auto"><path d="M0 0 10 5 0 10Z" fill="var(--text-muted)" /></marker></defs>
        {["M26 18H38", "M62 18H74", "M86 29V71"].map((path) => <path key={path} d={path} fill="none" stroke="var(--border-strong)" strokeWidth="1.6" vectorEffect="non-scaling-stroke" markerEnd={`url(#${arrowId})`} />)}
        <path d="M50 29V42" fill="none" stroke="#f59e0b" strokeWidth="1.5" strokeDasharray="4 4" vectorEffect="non-scaling-stroke" markerEnd={`url(#${arrowId})`} />
        {hasTool && <>
          <path d="M74 82H62" fill="none" stroke="#ec4899" strokeWidth="1.5" vectorEffect="non-scaling-stroke" markerEnd={`url(#${arrowId})`} />
          <path d="M50 71V64Q50 61 54 61H72Q76 61 76 57V36Q76 32 80 32H82Q86 32 86 29" fill="none" stroke="#14b8a6" strokeWidth="1.5" strokeDasharray="4 3" vectorEffect="non-scaling-stroke" markerEnd={`url(#${arrowId})`}><title>Tool results return to the LLM with private values masked again</title></path>
        </>}
        <path d="M86 93V97Q86 99 83 99H17Q14 99 14 96V93" fill="none" stroke="#10b981" strokeWidth="1.5" vectorEffect="non-scaling-stroke" markerEnd={`url(#${arrowId})`} />
        {playing && <g className="motion-reduce:hidden"><circle key={phase} r="1" fill={phase === "mapping" ? "#f59e0b" : "#14b8a6"}><animateMotion path={!hasTool && phase === "reply" ? paths.execution : paths[phase]} dur="2.2s" repeatCount="indefinite" /></circle></g>}
      </svg>
      {nodes.map((node) => {
        const selected = active === node.role;
        const disabled = node.role === "tool" && !hasTool;
        return <button key={node.role} type="button" aria-label={`Show ${node.title} step`} aria-current={selected ? "step" : undefined} disabled={disabled}
          onClick={() => onSelect(node.role)}
          className="absolute flex h-[22%] w-[24%] -translate-x-1/2 -translate-y-1/2 flex-col justify-center rounded-xl border px-2 py-2 text-left transition-[box-shadow,background-color] duration-300 disabled:opacity-40"
          style={{ left: `${node.x}%`, top: `${node.y}%`, borderColor: `${node.color}88`, background: `color-mix(in srgb, ${node.color} ${selected ? "18%" : "9%"}, var(--surface-card))`, boxShadow: selected ? `0 0 0 3px ${node.color}33` : undefined }}>
          <span className="flex min-w-0 items-center gap-1.5"><span className="hidden shrink-0 sm:block" style={{ color: node.color }}><Icon name={node.icon} size={15} /></span><span className="min-w-0 break-words text-[11px] font-semibold leading-4"><span className="sm:hidden">{node.shortTitle}</span><span className="hidden sm:inline">{node.title}</span></span></span>
          <span className="mt-1 text-[10px] leading-4 text-[var(--text-secondary)] [overflow-wrap:anywhere]">{node.role === "tool" ? hasTool ? toolLabel : "No tool needed" : node.detail}</span>
        </button>;
      })}
      <button type="button" onClick={() => onSelect("mapping")} aria-label="Show private mapping step" aria-current={active === "mapping" ? "step" : undefined}
        className="absolute left-1/2 top-1/2 flex h-[20%] w-[48%] -translate-x-1/2 -translate-y-1/2 flex-col justify-center rounded-xl border border-amber-500/40 bg-[var(--surface-card)] px-3 py-2 text-left transition-shadow sm:h-[16%]"
        style={{ boxShadow: active === "mapping" ? "0 0 0 3px #f59e0b33" : undefined }}>
        <span className="text-[11px] font-semibold text-amber-700 dark:text-amber-300">Private mapping</span>
        <span className="mt-0.5 text-[10px] leading-4 text-[var(--text-secondary)]">Python only · never sent to LLM</span>
      </button>
    </div>
  );
}
