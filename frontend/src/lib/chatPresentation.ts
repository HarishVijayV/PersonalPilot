import type { AgentAnswer, ToolCall } from "./api";

export type Source = NonNullable<AgentAnswer["sources"]>[number];
export function sourceHref(source: Source) { return source.url && /^https:\/\//.test(source.url) ? source.url : `/documents?document=${encodeURIComponent(source.document_id)}`; }
export function sourceKind(source: Source) { const ext = source.title.match(/\.([A-Za-z0-9]{1,6})$/)?.[1]; return ext ? ext.toUpperCase() : source.source_type === "google_doc" ? "Google Doc" : source.source_type === "image_ocr" ? "OCR document" : source.source_type === "text" ? "Text document" : "Document"; }
export const toolLabels: Record<string, string> = {
  search_documents: "Search documents", search_jobs: "Find jobs", get_job: "Read job details",
  read_memory: "Read saved preferences", application_summary: "Application summary", get_resume: "Read resume",
  edit_resume: "Edit resume", validate_contact: "Check email format", drive_files: "Find Drive files",
  google_read_document: "Read Google Doc", google_sheet_info: "Read spreadsheet tabs", google_read_sheet: "Read spreadsheet cells",
  contacts_search: "Search contacts", calendar_events: "Read calendar", github_repositories: "Find repositories",
  github_read_file: "Read repository file", github_search_code: "Search repository code", github_build_status: "Check repository builds",
  propose_docs_edit: "Prepare document edit", propose_sheets_edit: "Prepare spreadsheet edit", propose_gmail_send: "Prepare email",
  propose_calendar_create: "Prepare calendar event", propose_calendar_update: "Prepare event update",
  propose_github_edit: "Prepare repository edit", propose_github_rename: "Prepare repository rename",
};
export function toolLabel(name: string) { return toolLabels[name] || name.replaceAll("_", " "); }
export function numberedSources(sources: Source[] = []) {
  const seen = new Map<string, Source & { number: number }>();
  for (const source of sources) if (!seen.has(source.document_id)) seen.set(source.document_id, { ...source, number: seen.size + 1 });
  return [...seen.values()];
}

/** Presentation only: internal references remain unchanged in stored context and tool arguments. */
export function presentAnswer(text: string, sources: Source[] = [], tools: ToolCall[] = []) {
  const blocks: string[] = [];
  text = text.replace(/```[\s\S]*?```/g, (block) => { blocks.push(block); return `\u0001PILOT_BLOCK_${blocks.length - 1}\u0002`; });
  const numbered = numberedSources(sources);
  let result = text.replace(/\[D:([^\]\s:]+)(?::\d+)?\]/g, (_, id) => {
    const source = numbered.find((item) => item.document_id === id);
    return source ? `[[${source.number}]](${sourceHref(source)})` : "[Source]";
  });
  result = result.replace(/^.*(?:\*\*)?(?:draft\s+)?proposal(?:\*\*)?\s*:\s*(?:ID|`?[a-f0-9]{8}-).*$/gim, "Review the approval card below.");
  // Hide identifier-only bookkeeping lines, including legacy saved answers.
  result = result.replace(/^.*(?:proposal\s*(?:id|identifier)|(?:posting|file|event|repository|spreadsheet|trace|conversation)\s+id)\s*[:：].*$/gim, (line) => {
    // Retain meaningful prose on lines containing a job title or URL.
    return /^\s*(?:[-*]\s*)?(?:\*\*)?(?:proposal|posting|file|event|repository|spreadsheet|trace|conversation)\s/i.test(line) ? "" : line;
  });
  const references = new Set<string>();
  for (const tool of tools) {
    if (tool.proposal_id) references.add(tool.proposal_id);
    for (const [key, value] of Object.entries(tool.arguments || {})) if (/(?:^|_)id$/.test(key) && typeof value === "string") references.add(value);
  }
  // IDs in link destinations are necessary for opening the correct resource.
  result = result.split(/(\]\([^)]*\)|https?:\/\/[^\s<>]+)/g).map((part) => {
    if (part.startsWith("](") || /^https?:\/\//.test(part)) return part;
    let clean = part.replace(/`?[a-f0-9]{8}-[a-f0-9]{4}-[1-5a-f0-9][a-f0-9]{3}-[89ab0-9a-f][a-f0-9]{3}-[a-f0-9]{12}`?/gi, "the reviewed item")
      .replace(/(?:posting\s+ID\s*)?`?[a-f0-9]{32,40}`?/gi, "the selected listing");
    for (const value of references) if (value.length >= 12) clean = clean.split(value).join("the selected item");
    return clean;
  }).join("");
  result = result.replace(/`?awaiting_user_approval`?/g, "waiting for your approval");
  for (const [name, label] of Object.entries(toolLabels)) result = result.replaceAll("`" + name + "`", label.toLowerCase());
  return result.replace(/\n{3,}/g, "\n\n").trim().replace(/\u0001PILOT_BLOCK_(\d+)\u0002/g, (_, index) => blocks[Number(index)]);
}
