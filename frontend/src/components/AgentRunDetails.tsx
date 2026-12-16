import type { Delegation } from "@/lib/api";

export default function AgentRunDetails({ mode, delegations = [] }: { mode?: string; delegations?: Delegation[] }) {
  if (!mode) return null;
  return <details className="mt-3 min-w-0 text-xs text-[var(--text-secondary)]">
    <summary className="cursor-pointer">{mode === 'specialists' ? `Agentic flow · ${delegations.length} specialist ${delegations.length === 1 ? 'handoff' : 'handoffs'}` : 'Single flow · one planner'}</summary>
    <div className="mt-3 space-y-3 border-l-2 border-teal-500/30 pl-3">
      <p className="text-[11px] leading-6">{mode === 'specialists' ? 'Coordinator → assigned specialist → checked Python tools → specialist report → coordinator. Writes still require approval.' : 'One planner chose the permitted tools and returned the answer. No specialist LLM was called.'}</p>
      {mode === 'specialists' && delegations.length === 0 && <p className="text-[11px]">No connected-service specialist was needed for this message.</p>}
      {delegations.map((item, index) => <div key={`${item.agent}-${index}`} className="min-w-0 rounded-xl bg-[var(--surface-sunken)] p-3">
        <p className="font-medium">{index + 1}. Coordinator → {item.label || item.agent}</p>
        <p className="mt-2 whitespace-pre-wrap break-words text-[11px] leading-6 [overflow-wrap:anywhere]">Task: {item.question}</p>
        <p className="mt-1 break-words text-[11px] leading-6">Tools: {item.tools_used.length ? item.tools_used.join(', ') : 'No tool call recorded'}</p>
        <p className="mt-2 whitespace-pre-wrap break-words text-[11px] leading-6 [overflow-wrap:anywhere]">Report to coordinator: {item.answer}</p>
      </div>)}
    </div>
  </details>;
}
