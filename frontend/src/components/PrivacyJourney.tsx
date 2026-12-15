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
      arguments: { email_alias: "[EMAIL_1]", name_alias: "[PERSON_NAME_1]" },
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
export default function PrivacyJourney({ trace }: { trace?: WorkflowTrace }) {
  const data = trace || example;
  const activeNodes = nodes.map((node, index) =>
    index === 6
      ? { ...node, detail: data.tool_calls[0]?.tool || "No tool needed" }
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
      label: "Validated masked text",
      value: data.masked_input,
    },
    {
      node: 8,
      x: 37,
      title:
        "Branch: Python keeps the label ↔ original pairs in a separate encrypted, user-scoped record for 20 minutes. This map is never sent to the LLM.",
      label: "Save private mapping",
      value: mappingText,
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
      step === stages.length - 1 ||
      window.matchMedia("(prefers-reduced-motion: reduce)").matches
    )
      return;
    const timer = setTimeout(() => setStep((value) => value + 1), 2800);
    return () => clearTimeout(timer);
  }, [playing, step, stages.length]);
  const active = stages[step],
    finished = step === stages.length - 1;
  const cards = [
    data.input,
    data.candidate,
    data.masked_input,
    data.masked_input,
    tool ? `${tool.tool}\n${show(tool.arguments)}` : data.masked_answer,
    tool ? show(tool.resolved_arguments) : data.answer,
    tool
      ? "Validate approved email format\nNo email is sent"
      : "No tool requested in this answer",
    data.answer,
  ];
  return (
    <div data-privacy-journey>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3 text-xs">
        <span className="rounded-full bg-teal-500/10 px-3 py-1.5 font-medium">
          {trace
            ? "Replay · completed real request"
            : "Illustration · synthetic example"}
        </span>
        <span className="tabular-nums text-[var(--text-secondary)]">
          {step + 1} / {stages.length}
        </span>
      </div>
      <p className="mb-4 text-sm text-[var(--text-secondary)]">
        The mapping takes a private branch. The LLM sees the masked branch.
      </p>
      <p className="mb-2 text-xs text-[var(--text-muted)] lg:hidden">
        Scroll sideways to follow the complete diagram.
      </p>
      <div className="overflow-x-auto rounded-2xl border border-[var(--border-subtle)] bg-[var(--surface-page)]">
        <div className="relative h-[640px] min-w-[920px]" data-journey-canvas>
          <svg
            className="absolute inset-0 h-full w-full"
            viewBox="0 0 100 100"
            preserveAspectRatio="none"
            aria-hidden
          >
            <path
              d="M12 18 H87 V82 H12"
              fill="none"
              stroke="#0d9488"
              strokeWidth=".25"
              strokeOpacity=".4"
            />
            <path
              d="M62 18 V38 H37 V49 H62 V82"
              fill="none"
              stroke="#a16207"
              strokeWidth=".25"
              strokeDasharray=".7 .7"
            />
            <path
              d="M37 82 V65 H95 V18 H87"
              fill="none"
              stroke="#0d9488"
              strokeWidth=".2"
              strokeDasharray=".6 .6"
              strokeOpacity=".35"
            />
          </svg>
          {activeNodes.map((node, i) => (
            <div
              key={node.name}
              style={{ left: `${node.x}%`, top: `${node.y}%` }}
              className={`absolute z-10 h-[172px] w-[21%] -translate-x-1/2 -translate-y-1/2 rounded-2xl border p-3.5 transition-colors duration-500 ${active.node === i ? "border-teal-600 bg-teal-50 shadow-sm dark:bg-teal-950" : "border-[var(--border-subtle)] bg-[var(--surface-card)]"}`}
            >
              <span className="text-lg" aria-hidden>
                {node.icon}
              </span>
              <h3 className="mt-2 text-sm font-semibold">{node.name}</h3>
              <p className="mt-1 text-[10px] leading-4 text-[var(--text-secondary)]">
                {node.detail}
              </p>
              <p className="mt-2 line-clamp-4 whitespace-pre-line break-words font-mono text-[10px] leading-4">
                {show(active.node === i ? active.value : cards[i])}
              </p>
            </div>
          ))}
          <div
            style={{ left: "37%", top: "49%" }}
            className={`absolute z-10 h-[116px] w-[36%] -translate-x-1/2 -translate-y-1/2 rounded-2xl border p-3.5 ${active.node === 8 ? "border-amber-600 bg-amber-50 dark:bg-amber-950" : "border-amber-700/25 bg-[var(--surface-card)]"}`}
          >
            <p className="text-xs font-semibold">
              🔐 Private mapping · Python only
            </p>
            <p className="mt-2 line-clamp-3 whitespace-pre-line break-words font-mono text-[10px] leading-4">
              {mappingText || "No labels were needed for this input"}
            </p>
            <p className="mt-1 text-[10px] text-[var(--text-secondary)]">
              Encrypted in the database · expires after 20 minutes
            </p>
          </div>
          <div
            aria-hidden
            style={{
              left: `${active.x}%`,
              top: "63%",
            }}
            className="absolute z-20 w-[22%] -translate-x-1/2 -translate-y-1/2 rounded-xl bg-teal-800 px-3 py-2.5 text-white shadow-md transition-all duration-700 ease-in-out motion-reduce:transition-none"
          >
            <p className="text-[11px] font-semibold">{active.label}</p>
            <p className="mt-1 truncate font-mono text-[10px] text-teal-100">
              {show(active.value).replaceAll("\n", " ")}
            </p>
          </div>
        </div>
      </div>
      <div
        className="mt-4 flex h-40 gap-3 sm:h-28"
        aria-live="polite"
        aria-atomic="true"
      >
        <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-teal-500/10 text-xs font-semibold">
          {step + 1}
        </span>
        <p className="max-w-4xl text-sm leading-6">{active.title}</p>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <button
          className={secondary}
          onClick={() => {
            if (finished) {
              setStep(0);
              setPlaying(true);
            } else setPlaying((value) => !value);
          }}
        >
          {playing && !finished ? "Pause" : "Play"}
        </button>
        <button
          className={secondary}
          onClick={() => {
            setPlaying(false);
            setStep((value) => (value + 1) % stages.length);
          }}
        >
          Next step
        </button>
        <button
          className={secondary}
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
      <details className="mt-4 text-xs">
        <summary className="cursor-pointer">Inspect this step</summary>
        <pre className="mt-3 max-h-52 overflow-auto whitespace-pre-wrap break-words rounded-xl bg-[var(--surface-sunken)] p-4">
          {show(active.value)}
        </pre>
      </details>
    </div>
  );
}
