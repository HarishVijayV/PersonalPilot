"use client";
import { useEffect, useState } from "react";
import { secondary } from "./WorkspaceUI";

export interface WorkflowTrace {
  user_corrected?: boolean;
  input: string;
  candidate: string;
  masked_input: string;
  mapping: Record<string, string>;
  masker_provider: string;
  tool_calls: {
    tool: string;
    arguments: Record<string, string>;
    resolved_arguments: Record<string, string>;
    masked_result: unknown;
  }[];
  masked_answer: string;
  answer: string;
  model: string;
  trace_id: string;
  sources?: {
    citation: string;
    document_id: string;
    title: string;
    score: number;
    excerpt: string;
  }[];
}
const example: WorkflowTrace = {
  input: "Check the contact details for Maya Patel at maya@example.com.",
  candidate: "Check the contact details for [PERSON_NAME_1] at [EMAIL_1].",
  masked_input: "Check the contact details for [PERSON_NAME_1] at [EMAIL_1].",
  mapping: { "[PERSON_NAME_1]": "Maya Patel", "[EMAIL_1]": "maya@example.com" },
  masker_provider: "modal",
  tool_calls: [
    {
      tool: "validate_contact",
      arguments: { email: "[EMAIL_1]", name: "[PERSON_NAME_1]" },
      resolved_arguments: { email: "maya@example.com", name: "Maya Patel" },
      masked_result: {
        email: "[EMAIL_1]",
        name: "[PERSON_NAME_1]",
        format_valid: true,
        check: "syntax_only_not_mailbox_verification",
      },
    },
  ],
  masked_answer:
    "[PERSON_NAME_1]’s email [EMAIL_1] has a valid format. Mailbox existence was not checked.",
  answer:
    "Maya Patel’s email maya@example.com has a valid format. Mailbox existence was not checked.",
  model: "Selected reasoning model",
  trace_id: "illustration",
};
const nodes = [
  { name: "Your input", detail: "Original text", x: 12, y: 18, icon: "📄" },
  {
    name: "Fine-tuned Qwen",
    detail: "Qwen3.5-4B · your masking model",
    x: 37,
    y: 18,
    icon: "🔒",
  },
  {
    name: "Masked output",
    detail: "Python checks exact source alignment",
    x: 62,
    y: 18,
    icon: "▤",
  },
  {
    name: "Reasoning LLM",
    detail: "Receives reviewed masked text",
    x: 87,
    y: 18,
    icon: "✦",
  },
  {
    name: "LLM response",
    detail: "Aliases stay in the reply / tool call",
    x: 87,
    y: 82,
    icon: "↩",
  },
  {
    name: "Trusted Python",
    detail: "Validate aliases, then remap",
    x: 62,
    y: 82,
    icon: "🐍",
  },
  {
    name: "Approved function",
    detail: "validate_contact · syntax check only",
    x: 37,
    y: 82,
    icon: "🛠",
  },
  {
    name: "Your result",
    detail: "Restored for you · nothing sent",
    x: 12,
    y: 82,
    icon: "✓",
  },
];
function show(value: unknown): string {
  return typeof value === "string" ? value : JSON.stringify(value, null, 2);
}
function FlowNode({ node, active, compact, last = false }: {
  node: typeof nodes[number]; active: boolean; compact: boolean; last?: boolean;
}) {
  return (
    <div className={`min-w-0 overflow-hidden rounded-xl border transition-colors duration-500 ${compact ? "p-1.5" : "p-3"} ${active ? "border-teal-600 bg-teal-500/10" : "border-[var(--border-subtle)] bg-[var(--surface-card)]"}`}>
      {compact ? (
        <div className="flex min-h-7 items-center gap-1.5">
          <span aria-hidden className="shrink-0 text-xs">{node.icon}</span>
          <h3 className="min-w-0 text-[10px] font-semibold leading-4">{node.name}</h3>
        </div>
      ) : (
        <>
          <div className="flex items-center justify-between gap-2">
            <span aria-hidden className="text-sm">{node.icon}</span>
            <span aria-hidden className="text-xs text-[var(--text-muted)]">{last ? "✓" : "→"}</span>
          </div>
          <h3 className="mt-2 text-xs font-semibold">{node.name}</h3>
          <p className="mt-1 line-clamp-2 break-words text-[10px] leading-4 text-[var(--text-secondary)]">{node.detail}</p>
        </>
      )}
    </div>
  );
}
export default function PrivacyJourney({ trace, archivedUntil, compact = false, loop = false }: {
  trace?: WorkflowTrace;
  archivedUntil?: string;
  compact?: boolean;
  loop?: boolean;
}) {
  const data = trace || example;
  const activeNodes = nodes.map((node, index) =>
    index === 6
      ? { ...node, name: data.tool_calls.length ? node.name : "No tool call", detail: data.tool_calls[0]?.tool || "No tool needed" }
      : index === 7
        ? { ...node, detail: "Restored for you" }
        : node,
  );
  const tool = data.tool_calls[0];
  const mappingText = Object.entries(data.mapping)
    .map(([label, value]) => `${label} ↔ ${value}`)
    .join("\n");
  const stages = [
    {
      node: 0,
      x: 12,
      title: "Start with your original text inside the trusted application.",
      label: "Original input",
      value: data.input,
    },
    {
      node: 1,
      x: 37,
      title:
        "Your fine-tuned Qwen model proposes typed labels for sensitive fields.",
      label: "Qwen masks the text",
      value: data.candidate,
    },
    {
      node: 2,
      x: 62,
      title: data.user_corrected
        ? "The user corrected the proposal; Python validated it against the exact source before reasoning."
        : "Python validates the proposal against the exact original text. A rewrite blocks the workflow.",
      label: "Source-aligned masked text",
      value: data.masked_input,
    },
    {
      node: 8,
      x: 37,
      title: archivedUntil
        ? "This encrypted archive preserves the original pairs for viewing. It cannot authorize a new tool call. The live preview had a separate 20-minute execution window."
        : "Branch: Python keeps label ↔ original pairs in an encrypted live preview for 20 minutes. Completed demos can separately be saved for 30 days. The map is never sent to the reasoning LLM.",
      label: "Save private mapping",
      value: mappingText || "No aliases in this reviewed input.",
    },
    {
      node: 3,
      x: 87,
      title:
        "Only the reviewed masked text goes to the selected reasoning LLM.",
      label: "Masked text → LLM",
      value: data.masked_input,
    },
    ...(tool
      ? [
          {
            node: 4,
            x: 87,
            title:
              "The LLM requests a permitted function using the masked context. Python validates its schema and permissions.",
            label: "Alias-only tool request",
            value: { function: tool.tool, arguments: tool.arguments },
          },
          {
            node: 5,
            x: 62,
            title:
              "Python checks the function and argument types, then uses the private map to restore only the approved tool arguments.",
            label: "Validate & remap arguments",
            value: tool.resolved_arguments,
          },
          {
            node: 6,
            x: 37,
            title:
              "Python runs the permitted function with approved arguments. External writes stop at a review proposal.",
            label: "Run approved function",
            value: tool.resolved_arguments,
          },
          {
            node: 3,
            x: 87,
            title:
              "The tool result is returned to the LLM with private values represented by aliases again.",
            label: "Re-masked result → LLM",
            value: tool.masked_result,
          },
        ]
      : []),
    {
      node: 4,
      x: 87,
      title:
        "The LLM returns its final answer with the same labels still in place.",
      label: "Masked final answer",
      value: data.masked_answer,
    },
    {
      node: 5,
      x: 62,
      title:
        "Python rejects unknown labels and restores approved labels using this request’s private mapping.",
      label: "Remap final answer",
      value: data.answer,
    },
    {
      node: 7,
      x: 12,
      title:
        "You see the restored result. Raw values were resolved in Python, not disclosed through the mapping to the LLM.",
      label: "Your restored result",
      value: data.answer,
    },
  ];
  const [step, setStep] = useState(0),
    [playing, setPlaying] = useState(true);
  useEffect(() => {
    if (
      !playing ||
      (step === stages.length - 1 && !loop) ||
      window.matchMedia("(prefers-reduced-motion: reduce)").matches
    )
      return;
    const timer = setTimeout(() => setStep((value) => (value + 1) % stages.length), 2800);
    return () => clearTimeout(timer);
  }, [playing, step, stages.length, loop]);
  const active = stages[step],
    finished = step === stages.length - 1;
  const control = compact ? "rounded-lg border border-[var(--border-subtle)] px-2.5 py-1 text-[10px] hover:bg-[var(--surface-sunken)]" : secondary;
  return (
    <div data-privacy-journey>
      <div className={`${compact ? "mb-2" : "mb-4"} flex flex-wrap items-center justify-between gap-3 text-xs`}>
        <span className={`rounded-full bg-teal-500/10 font-medium ${compact ? "px-2 py-1 text-[10px]" : "px-3 py-1.5"}`}>
          {archivedUntil
            ? "Saved replay · read-only"
            : trace
            ? "Replay · completed real request"
            : "Illustration · synthetic example"}
        </span>
        <span className="tabular-nums text-[var(--text-secondary)]">
          {step + 1} / {stages.length}
        </span>
      </div>
      {!compact && <p className="mb-4 text-sm text-[var(--text-secondary)]">
        The mapping takes a private branch. The LLM sees the masked branch.
      </p>}
      <div className={`min-w-0 rounded-2xl border border-[var(--border-subtle)] bg-[var(--surface-page)] ${compact ? "grid gap-3 p-2 md:grid-cols-2" : "p-3 sm:p-4"}`}>
        <div className="min-w-0">
        <div className={`grid gap-2 ${compact ? "grid-cols-4" : "grid-cols-2 lg:grid-cols-4"}`}>
          {activeNodes.slice(0, 4).map((node, i) => <FlowNode key={node.name} node={node} active={active.node === i} compact={compact} />)}
        </div>
        <div
          title="Python saves encrypted label-to-original pairs before the reasoning LLM call. The map stays private."
          className={`rounded-xl border transition-colors ${compact ? "my-2 px-2 py-1 text-[10px]" : "my-3 px-3 py-2 text-xs"} ${active.node === 8 ? "border-amber-600 bg-amber-500/10" : "border-amber-700/25 bg-[var(--surface-card)]"}`}
        >
          <p className="font-medium">
            {compact ? "↳ Private mapping · Python only" : "↳ Private mapping · saved in Python before reasoning"}
          </p>
          {!compact && <p className="mt-1 text-[10px] leading-5 text-[var(--text-secondary)]">
            {archivedUntil
              ? `Encrypted archive · viewing only · expires ${new Date(archivedUntil).toLocaleDateString()}`
              : "Encrypted live preview · user/run scoped · 20-minute execution access"}
            {" · never sent to the reasoning LLM"}
          </p>}
        </div>
        <div className={`grid gap-2 ${compact ? "grid-cols-4" : "grid-cols-2 lg:grid-cols-4"}`}>
          {activeNodes.slice(4).map((node, offset) => <FlowNode key={node.name} node={node} active={active.node === offset + 4} compact={compact} last={offset === 3} />)}
        </div>
        </div>
        <div
          className={`${compact ? "h-36 overflow-y-auto" : "mt-4"} min-w-0 overflow-hidden rounded-xl bg-[var(--surface-sunken)] p-3`}
          aria-live={compact ? "off" : "polite"}
          aria-atomic="true"
        >
          <p className="flex items-center gap-2 text-xs font-semibold text-[var(--accent)]">
            <span className="h-1.5 w-1.5 rounded-full bg-current" />
            {active.label}
          </p>
          <pre key={step} className="mt-2 max-h-44 overflow-y-auto whitespace-pre-wrap break-words font-mono text-[11px] leading-5 [overflow-wrap:anywhere] motion-safe:animate-[privacy-reveal_.4s_ease-out]">
            {show(active.value)}
          </pre>
          <p className={`${compact ? "mt-2 text-[10px]" : "mt-3 text-xs"} leading-5 text-[var(--text-secondary)]`}>
            {active.title}
          </p>
        </div>
      </div>
      <div className="mt-2 flex flex-wrap items-center gap-2">
        <button
          className={control}
          onClick={() => {
            if (finished && !loop) {
              setStep(0);
              setPlaying(true);
            } else setPlaying((value) => !value);
          }}
        >
          {playing && (!finished || loop) ? "Pause" : "Play"}
        </button>
        <button
          className={control}
          onClick={() => {
            setPlaying(false);
            setStep((value) => (value + 1) % stages.length);
          }}
        >
          Next step
        </button>
        <button
          className={control}
          onClick={() => {
            setStep(0);
            setPlaying(true);
          }}
        >
          Replay
        </button>
        <span className="text-xs text-[var(--text-muted)]">
          Playback makes no API calls.
        </span>
      </div>
      {!compact && <details className="mt-4 text-xs">
        <summary className="cursor-pointer">Inspect this step</summary>
        <pre className="mt-3 max-h-52 overflow-auto whitespace-pre-wrap break-words rounded-xl bg-[var(--surface-sunken)] p-4">
          {show(active.value)}
        </pre>
      </details>}
    </div>
  );
}
