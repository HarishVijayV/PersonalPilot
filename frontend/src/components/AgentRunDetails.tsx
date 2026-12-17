import type { Delegation, ToolCall } from "@/lib/api";
import { toolLabel, presentAnswer } from "@/lib/chatPresentation";

export default function AgentRunDetails({ mode, delegations = [], tools = [] }: { mode?: string; delegations?: Delegation[]; tools?: ToolCall[] }) {
  if (!mode) return null;
  return <details className="mt-3 min-w-0 text-xs text-[var(--text-secondary)]">
    <summary className="cursor-pointer">{mode === 'specialists' ? `Agentic flow · ${delegations.length} specialist ${delegations.length === 1 ? 'handoff' : 'handoffs'}` : 'Single flow · one planner'}</summary>
    <div className="mt-3 space-y-3 border-l-2 border-teal-500/30 pl-3">
      <p className="text-[11px] leading-6">{mode === 'specialists' ? 'Coordinator → service specialist → checked tools → report → answer.' : 'One model selected the tools and prepared this answer.'}</p>
      <div className="flex flex-wrap gap-2">{[...new Set(tools.map((item) => item.tool))].map((name) => <span key={name} title={name} className="rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-sunken)] px-2.5 py-1.5 text-[11px]">{toolLabel(name)}</span>)}{!tools.length && <span className="text-[11px]">No tools were needed.</span>}</div>
      {mode === 'specialists' && delegations.length === 0 && <p className="text-[11px]">No connected-service specialist was needed for this message.</p>}
      {delegations.map((item, index) => <div key={`${item.agent}-${index}`} className="min-w-0 rounded-xl bg-[var(--surface-sunken)] p-3">
        <p className="font-medium">{index + 1}. Coordinator → {item.label || item.agent}</p>
        <p className="mt-2 whitespace-pre-wrap break-words text-[11px] leading-6 [overflow-wrap:anywhere]">Task: {presentAnswer(item.question)}</p>
        <p className="mt-1 break-words text-[11px] leading-6">Tools: {item.tools_used.length ? item.tools_used.map(toolLabel).join(', ') : 'No tool call recorded'}</p>
        <p className="mt-2 whitespace-pre-wrap break-words text-[11px] leading-6 [overflow-wrap:anywhere]">Report: {presentAnswer(item.answer)}</p>
      </div>)}
    </div>
  </details>;
}
