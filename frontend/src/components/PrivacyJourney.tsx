"use client";
import { useEffect, useState } from "react";
import { secondary } from "./WorkspaceUI";
import PrivacyFlowDiagram, { FlowPhase, FlowRole } from "./PrivacyFlowDiagram";
import AgentRunDetails from "./AgentRunDetails";
import type { Delegation } from "@/lib/api";

export interface WorkflowTrace {
  flow_mode?: string;
  delegations?: Delegation[];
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
export interface WorkflowReplay {
  trace: WorkflowTrace;
  archivedUntil?: string;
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
type ToolCall = WorkflowTrace["tool_calls"][number];
interface Stage {
  id: string;
  title: string;
  summary: string;
  kind: "text" | "mapping" | "request" | "execution" | "result";
  value?: unknown;
  tool?: ToolCall;
  technical?: unknown;
}
function show(value: unknown): string {
  if (typeof value === "boolean") return value ? "Yes" : "No";
  if (typeof value === "string") return value;
  return JSON.stringify(value, null, 2) ?? "No result recorded";
}
function pythonValue(value: unknown): string {
  if (value === null || value === undefined) return "None";
  if (typeof value === "boolean") return value ? "True" : "False";
  if (Array.isArray(value)) return `[${value.map(pythonValue).join(", ")}]`;
  if (typeof value === "object") return `{${Object.entries(value).map(([key, entry]) => `${JSON.stringify(key)}: ${pythonValue(entry)}`).join(", ")}}`;
  return JSON.stringify(value);
}
function readableCall(name: string, values: Record<string, unknown>) {
  const args = Object.entries(values).map(([key, value]) => `  ${key}=${pythonValue(value)}`);
  return args.length ? `${name}(\n${args.join(",\n")}\n)` : `${name}()`;
}
export function PrivacyFlowPreview() {
  const frames = [
    { title: "Your message", text: example.input },
    { title: "Qwen masks", text: example.masked_input },
    { title: "LLM requests", text: readableCall(example.tool_calls[0].tool, example.tool_calls[0].arguments) },
    { title: "Python calls", text: readableCall(example.tool_calls[0].tool, example.tool_calls[0].resolved_arguments) },
    { title: "Your answer", text: example.answer },
  ];
  const [frame, setFrame] = useState(0);
  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const timer = setInterval(() => setFrame((value) => (value + 1) % 5), 3500);
    return () => clearInterval(timer);
  }, []);
  return <div aria-label="Animated synthetic privacy example" className="w-full rounded-2xl border border-[var(--border-subtle)] bg-[var(--surface-card)] p-3 text-left">
    <p className="mb-2 text-[10px] text-[var(--text-muted)]">Synthetic example · no API calls</p>
    <div className="grid grid-cols-[105px_minmax(0,1fr)] items-stretch gap-3 sm:grid-cols-[135px_minmax(0,1fr)]">
      <div className="space-y-1">{frames.map((item, index) => <div key={item.title} className={`flex items-center gap-2 rounded-md px-2 py-0.5 text-[10px] leading-4 transition-colors ${frame === index ? "bg-teal-500/10 font-medium text-[var(--accent)]" : "text-[var(--text-muted)]"}`}><span className="tabular-nums">{index + 1}</span>{item.title}</div>)}</div>
      <div aria-live="off" className="min-w-0 rounded-xl bg-[var(--surface-sunken)] px-3 py-2"><p className="mb-1.5 text-[11px] font-medium text-[var(--accent)]">{frames[frame].title}</p><pre key={frame} className="max-h-24 overflow-y-auto whitespace-pre-wrap break-words font-mono text-[10px] leading-5 [overflow-wrap:anywhere] motion-safe:animate-[privacy-reveal_.3s_ease-out]">{frames[frame].text}</pre></div>
    </div>
  </div>;
}
function toolName(name: string) {
  const names: Record<string, string> = {
    validate_contact: "Check email format",
    build_contact_card: "Prepare a contact card",
  };
  return names[name] || name.replace(/_/g, " ").replace(/^\w/, (letter) => letter.toUpperCase());
}
function Fields({ value }: { value: unknown }) {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return <p className="whitespace-pre-wrap break-words text-sm leading-7 [overflow-wrap:anywhere]">{show(value)}</p>;
  }
  const labels: Record<string, string> = { format_valid: "Valid email format", check: "What was checked" };
  return (
    <dl className="divide-y divide-[var(--border-subtle)] text-xs leading-6">
      {Object.entries(value).map(([key, field]) => (
        <div key={key} className="grid min-w-0 grid-cols-[minmax(100px,.5fr)_minmax(0,1fr)] gap-x-3 py-2">
          <dt className="break-words font-medium text-[var(--text-muted)] [overflow-wrap:anywhere]">{key.startsWith("[") ? key : labels[key] || key.replace(/_/g, " ")}</dt>
          <dd className="whitespace-pre-wrap break-words text-[var(--text-primary)] [overflow-wrap:anywhere]">{key === "check" && field === "syntax_only_not_mailbox_verification" ? "Email syntax only; mailbox existence was not checked." : show(field)}</dd>
        </div>
      ))}
    </dl>
  );
}
export default function PrivacyJourney({ trace, archivedUntil, retained = false, loop = false }: {
  trace?: WorkflowTrace;
  archivedUntil?: string;
  retained?: boolean;
  loop?: boolean;
}) {
  const data = trace || example;
  const hasAliases = Object.keys(data.mapping).length > 0;
  const stages: Stage[] = [
    {
      id: "input", title: "Your message", kind: "text", value: data.input,
      summary: "Your original text enters the trusted application. It has not been sent to the reasoning LLM.",
    },
    {
      id: "mask", title: "Qwen masks the message", kind: "text", value: data.masked_input,
      summary: data.user_corrected
        ? "You corrected Qwen’s proposal. Python checked it against the exact source before sending this reviewed version to the LLM."
        : "Fine-tuned Qwen3.5-4B proposes labels. Python checks exact source alignment, then you review the masking. Only the reviewed masked text goes to the LLM.",
      technical: { qwen_proposal: data.candidate, reviewed_masked_text: data.masked_input, user_corrected: Boolean(data.user_corrected) },
    },
    {
      id: "mapping", title: "Python saves a private map", kind: "mapping", value: data.mapping,
      summary: retained
        ? "These pairs are in your encrypted Saved chat until you delete it. They cannot authorize new actions. The live execution window was 20 minutes."
        : archivedUntil
        ? `This recorded flow is encrypted until ${new Date(archivedUntil).toLocaleDateString()}. It cannot authorize new actions. Return to chat and mask/review a new message to continue.`
        : "Before reasoning, Python saves encrypted label-to-original pairs for this user and run. Live execution access lasts 20 minutes; completed demos can be saved for 30 days. The map is never sent to the LLM.",
    },
  ];
  data.tool_calls.forEach((tool, index) => {
    const suffix = data.tool_calls.length > 1 ? ` ${index + 1}` : "";
    stages.push(
      {
        id: `request-${index}`, title: `LLM requests a tool${suffix}`, kind: "request", tool,
        summary: `The LLM requests “${toolName(tool.tool)}” using labels. It does not need the original private values to choose this tool.`,
        technical: { function: tool.tool, arguments: tool.arguments },
      },
      {
        id: `execution-${index}`, title: `Python remaps tool arguments${suffix}`, kind: "execution", tool,
        summary: "Python validates the tool, permissions and argument types, then restores only the values needed for this call. The reasoning LLM does not receive these originals. External writes require approval.",
        technical: tool,
      },
      {
        id: `result-${index}`, title: `Tool result stays masked${suffix}`, kind: "result", tool,
        summary: `Python runs “${toolName(tool.tool)}” with the restored arguments. Before the result returns to the LLM, private values are represented by labels again.${tool.tool === "validate_contact" ? " A format check does not verify mailbox existence." : ""}`,
        technical: tool.masked_result,
      },
    );
  });
  stages.push(
    {
      id: "reply", title: hasAliases ? "LLM replies with labels" : "LLM reply", kind: "text", value: data.masked_answer,
      summary: hasAliases ? "The LLM’s final reply still uses the same labels. This is the response before Python restores your private values." : "No aliases were recorded for this reviewed request. This is the reply returned by the reasoning LLM.",
    },
    {
      id: "restore", title: hasAliases ? "Python restores your answer" : "Your answer", kind: "text", value: data.answer,
      summary: hasAliases ? "Python checks the labels against this run’s private map and restores approved values for you. Unknown labels are rejected rather than guessed." : "There were no recorded labels to restore, so the answer is returned unchanged.",
    },
  );
  const [step, setStep] = useState(0), [playing, setPlaying] = useState(!trace), [diagram, setDiagram] = useState(!trace);
  const finished = step >= stages.length - 1;
  useEffect(() => {
    if (!playing || (finished && !loop) || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const timer = setTimeout(() => setStep((value) => (value + 1) % stages.length), 4500);
    return () => clearTimeout(timer);
  }, [playing, step, stages.length, loop, finished]);
  const active = stages[Math.min(step, stages.length - 1)];
  function goTo(index: number) { setPlaying(false); setStep(index); }
  const phase: FlowPhase = active.kind === "request" ? "request" : active.kind === "execution" ? "execution" : active.kind === "result" ? "result" : active.id as FlowPhase;
  function selectRole(role: FlowRole) {
    const index = role === "llm" ? stages.findIndex((stage) => stage.kind === "request") : role === "python" ? stages.findIndex((stage) => stage.kind === "execution") : role === "tool" ? stages.findIndex((stage) => stage.kind === "result") : stages.findIndex((stage) => stage.id === (role === "answer" ? "restore" : role));
    goTo(index >= 0 ? index : stages.findIndex((stage) => stage.id === (role === "llm" ? "reply" : "restore")));
  }
  return (
    <div data-privacy-journey>
      <div className="mb-3 flex flex-wrap items-center justify-between gap-3 text-xs">
        <span className="rounded-full bg-teal-500/10 px-3 py-1.5 font-medium">{retained ? "Saved flow · playback" : archivedUntil ? "Recorded flow · playback" : trace ? "Completed flow · playback" : "Synthetic example"}</span>
        <div role="group" aria-label="Flow view" className="flex rounded-lg bg-[var(--surface-sunken)] p-0.5">
          {([true, false] as const).map((value) => <button type="button" key={String(value)} aria-pressed={diagram === value} onClick={() => setDiagram(value)} className={`rounded-md px-3 py-1.5 text-[11px] ${diagram === value ? "bg-[var(--surface-card)] font-medium text-[var(--accent)] shadow-sm" : "text-[var(--text-muted)]"}`}>{value ? "Diagram" : "Steps"}</button>)}
        </div>
        <span className="tabular-nums text-[var(--text-muted)]">Step {step + 1} of {stages.length}</span>
      </div>
      <div className={`grid min-w-0 gap-4 rounded-2xl border border-[var(--border-subtle)] bg-[var(--surface-card)] p-3 sm:p-4 ${diagram ? "lg:grid-cols-[1.15fr_1fr]" : "lg:grid-cols-[minmax(220px,.85fr)_minmax(0,1.35fr)]"}`}>
        {diagram ? <PrivacyFlowDiagram phase={phase} playing={playing} hasTool={data.tool_calls.length > 0} toolLabel={toolName(active.tool?.tool || data.tool_calls[0]?.tool || "No tool needed")} onSelect={selectRole} /> : <nav aria-label="Privacy flow steps" className="grid min-w-0 content-start gap-1 lg:max-h-[390px] lg:overflow-y-auto">
          {stages.map((stage, index) => (
            <button key={stage.id} type="button" aria-current={step === index ? "step" : undefined}
              onClick={() => goTo(index)}
              className={`flex min-w-0 items-center gap-3 rounded-xl px-3 py-2.5 text-left text-xs transition-colors ${step === index ? "bg-teal-500/10 font-semibold text-[var(--accent)]" : "text-[var(--text-secondary)] hover:bg-[var(--surface-sunken)]"}`}>
              <span className={`grid h-6 w-6 shrink-0 place-items-center rounded-full text-[10px] ${step === index ? "bg-[var(--accent)] text-[var(--accent-text)]" : "border border-[var(--border-subtle)]"}`}>{index + 1}</span>
              <span className="min-w-0 leading-5">{stage.title}</span>
              {step === index && <span aria-hidden className="ml-auto shrink-0">→</span>}
            </button>
          ))}
        </nav>}
        <section aria-label="Selected flow step" className="flex min-h-80 min-w-0 flex-col rounded-xl bg-[var(--surface-sunken)] p-4 sm:p-5 lg:h-[clamp(380px,50vh,480px)]">
          <h2 className="text-sm font-semibold text-[var(--accent)]">{active.title}</h2>
          <div key={active.id} className="mt-4 min-h-0 min-w-0 flex-1 overflow-y-auto motion-safe:animate-[privacy-reveal_.25s_ease-out]">
            {active.kind === "text" && <p className="whitespace-pre-wrap break-words text-sm leading-7 [overflow-wrap:anywhere]">{show(active.value)}</p>}
            {active.kind === "mapping" && (hasAliases ? <Fields value={data.mapping} /> : <p className="text-sm">No label pairs were recorded.</p>)}
            {(active.kind === "request" || active.kind === "execution") && active.tool && <div>
              <h3 className="mb-2 text-xs font-semibold">{toolName(active.tool.tool)} · {active.kind === "request" ? "labels from the LLM" : "original values used by Python"}</h3>
              <pre className="whitespace-pre-wrap break-words rounded-lg bg-[var(--surface-card)] p-3 font-mono text-xs leading-7 [overflow-wrap:anywhere]">{readableCall(active.tool.tool, active.kind === "request" ? active.tool.arguments : active.tool.resolved_arguments)}</pre>
              <p className="mt-2 text-[10px] leading-5 text-[var(--text-muted)]">Readable Python notation. The actual LLM request is structured JSON under Technical details.</p>
            </div>}
            {active.kind === "result" && active.tool && <div><h3 className="mb-2 text-xs font-semibold">{toolName(active.tool.tool)} · result for the LLM</h3><Fields value={active.tool.masked_result} /></div>}
            {active.technical !== undefined && <details className="mt-4 text-[11px] text-[var(--text-muted)]">
              <summary className="cursor-pointer">Technical details</summary>
              <pre className="mt-2 whitespace-pre-wrap break-words text-[11px] leading-6 [overflow-wrap:anywhere]">{JSON.stringify(active.technical, null, 2)}</pre>
            </details>}
          </div>
          <p className="mt-4 border-t border-[var(--border-subtle)] pt-3 text-xs leading-6 text-[var(--text-secondary)]">{active.summary}</p>
        </section>
      </div>
      <AgentRunDetails mode={data.flow_mode} delegations={data.delegations} tools={data.tool_calls.map((item) => ({ ...item, result_preview: "" }))} />
      {!trace && <details className="mt-3 text-xs text-[var(--text-secondary)]"><summary className="cursor-pointer">Agentic flow example</summary><p className="mt-3 leading-7">For a protected email draft: reviewed aliases → coordinator → Gmail specialist → Python restores approved email arguments → proposal → specialist reports back → coordinator replies. Your approval is required before sending. This illustration makes no model calls; real completed runs show their recorded handoffs here. Choose Single flow or Agentic flow in Technology Map.</p></details>}
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <button type="button" className={secondary} disabled={step === 0} onClick={() => goTo(Math.max(0, step - 1))}>Previous</button>
        <button type="button" className={secondary} disabled={finished} onClick={() => goTo(Math.min(stages.length - 1, step + 1))}>Next step</button>
        <button type="button" className={secondary} onClick={() => { if (finished && !loop) { setStep(0); setPlaying(true); } else setPlaying((value) => !value); }}>{playing && (!finished || loop) ? "Pause" : "Play"}</button>
        <button type="button" className={secondary} onClick={() => { setStep(0); setPlaying(true); }}>Replay</button>
        <span className="text-[11px] text-[var(--text-muted)]">Playback makes no API calls.</span>
      </div>
    </div>
  );
}
