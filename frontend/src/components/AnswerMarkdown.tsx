import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { presentAnswer, type Source } from "@/lib/chatPresentation";
import type { ToolCall } from "@/lib/api";

export default function AnswerMarkdown({ text, sources = [], tools = [] }: { text: string; sources?: Source[]; tools?: ToolCall[] }) {
  return <ReactMarkdown remarkPlugins={[remarkGfm]} components={{
    a: ({ href, children }) => <a href={href} target="_blank" rel="noopener noreferrer">{children}</a>,
  }}>{presentAnswer(text, sources, tools)}</ReactMarkdown>;
}
