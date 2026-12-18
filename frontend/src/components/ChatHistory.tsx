"use client";
import { useState } from "react";
import Icon from "./Icon";
import { Spinner } from "./WorkspaceUI";
import type { SavedChats } from "@/lib/useSavedChats";
import { unsavedRecents } from "@/lib/historyOrder";

export interface RecentChat { id: string; title: string; updated_at: string }
export function SaveChatButton({ chats, sourceId, disabled = false }: { chats: SavedChats; sourceId?: string; disabled?: boolean }) {
  const kept = chats.items.some((item) => item.source_id === sourceId);
  return <button type="button" aria-busy={chats.savingId === sourceId && !!sourceId} disabled={disabled || !sourceId || !!chats.savingId} onClick={() => sourceId && void chats.save(sourceId)}
    title={kept ? "Update the saved copy with the latest messages and approval receipts" : "Keep this completed chat encrypted until you delete it; Privacy Lab includes original values"}
    className="inline-flex items-center gap-1.5 rounded-lg px-2 py-2 text-xs text-[var(--text-secondary)] hover:bg-[var(--surface-sunken)] disabled:opacity-35">
    {chats.savingId === sourceId && sourceId ? <Spinner /> : <Icon name="bookmark" size={15} className={kept ? "fill-current text-[var(--accent)]" : ""} />}{chats.savingId === sourceId && sourceId ? "Saving…" : kept ? "Saved" : "Save chat"}
  </button>;
}

export default function ChatHistory({ chats, recent, currentId, busy, onOpenRecent, onOpenSaved, onDeleteRecent, onNewChat, onClose }: {
  chats: SavedChats; recent: RecentChat[]; currentId?: string; busy?: boolean;
  onOpenRecent: (id: string) => void; onDeleteRecent: (chat: RecentChat) => void; onNewChat: () => void; onClose: () => void;
  onOpenSaved: (id: string) => void;
}) {
  const [recentsOpen, setRecentsOpen] = useState(true);
  const visibleRecent = unsavedRecents(recent, chats.items);
  return <aside aria-label="Chat history" className="absolute inset-y-0 left-0 z-30 flex w-64 shrink-0 flex-col rounded-2xl border border-[var(--border-subtle)] bg-[var(--surface-sidebar)] p-3 shadow-lg md:relative md:w-56 md:shadow-none">
    <div className="flex shrink-0 items-center justify-between gap-2">
      <button onClick={onNewChat} disabled={busy} className="flex items-center gap-2 rounded-xl px-2 py-2 text-sm font-medium hover:bg-[var(--surface-sunken)] disabled:opacity-40"><Icon name="plus" size={17} />New chat</button>
      <button aria-label="Close chat history" onClick={onClose} className="rounded-lg p-2 hover:bg-[var(--surface-sunken)]"><Icon name="panel" size={16} /></button>
    </div>
    <div className="mt-4 flex min-h-0 flex-1 flex-col overflow-hidden">
      <button aria-expanded={recentsOpen} aria-controls="recent-chat-list" onClick={() => setRecentsOpen(!recentsOpen)} className="mt-3 flex w-full shrink-0 items-center gap-2 rounded-lg px-2 py-2.5 text-left text-xs font-medium text-[var(--text-secondary)] hover:bg-[var(--surface-sunken)]">
        <Icon name="clock" size={16} /><span className="flex-1">Recents</span><span className="text-[10px] tabular-nums text-[var(--text-muted)]">{visibleRecent.length}</span><Icon name="chevron" size={13} className={recentsOpen ? "rotate-90" : ""} />
      </button>
      {recentsOpen && <div id="recent-chat-list" className="min-h-0 max-h-[40vh] shrink space-y-0.5 overflow-y-auto">
        {!visibleRecent.length && <p className="px-2 py-3 text-xs text-[var(--text-muted)]">Your recent chats will appear here.</p>}
        {visibleRecent.map((chat) => {
          const kept = chats.items.some((item) => item.source_id === chat.id);
          return <div key={chat.id} className={`group flex items-center rounded-lg ${!chats.current && currentId === chat.id ? "bg-[var(--surface-sunken)]" : "hover:bg-[var(--surface-sunken)]"}`}>
            <button disabled={busy} onClick={() => { chats.close(); onOpenRecent(chat.id); }} title={chat.title} className="min-w-0 flex-1 truncate px-2 py-2.5 text-left text-xs disabled:opacity-40">{chat.title}</button>
            <button disabled={busy || !!chats.savingId} aria-label={`${kept ? "Update saved" : "Save"} chat ${chat.title}`} title={kept ? "Update saved copy" : "Save until deleted"} onClick={() => void chats.save(chat.id)} className={`rounded-md p-1.5 disabled:opacity-40 ${kept ? "text-[var(--accent)]" : "text-[var(--text-muted)] md:opacity-0 md:group-hover:opacity-100 md:focus:opacity-100"}`}>
              {chats.savingId === chat.id ? <Spinner /> : <Icon name="bookmark" size={13} className={kept ? "fill-current" : ""} />}
            </button>
            <button disabled={busy} aria-label={`Delete recent chat ${chat.title}`} title="Delete recent chat" onClick={() => onDeleteRecent(chat)} className="mr-1 rounded-md p-1.5 text-[var(--text-muted)] hover:text-red-500 disabled:opacity-40 md:opacity-0 md:group-hover:opacity-100 md:focus:opacity-100"><Icon name="trash" size={13} /></button>
          </div>;
        })}
      </div>}
      <button aria-expanded={chats.expanded} aria-controls="saved-chat-list" onClick={() => chats.setExpanded(!chats.expanded)} className="mt-3 flex w-full shrink-0 items-center gap-2 rounded-lg px-2 py-2.5 text-left text-xs font-medium text-[var(--text-secondary)] hover:bg-[var(--surface-sunken)]">
        <Icon name="bookmark" size={16} /><span className="flex-1">Saved</span><span className="text-[10px] tabular-nums text-[var(--text-muted)]">{chats.items.length}</span><Icon name="chevron" size={13} className={chats.expanded ? "rotate-90" : ""} />
      </button>
      {chats.expanded && <div id="saved-chat-list" className="mb-4 ml-3 min-h-0 max-h-[40vh] shrink space-y-0.5 overflow-y-auto border-l border-[var(--border-subtle)] pl-2">
        <p className="px-2 py-2 text-[10px] text-[var(--text-muted)]">Kept until you delete them</p>
        {chats.loading && <p role="status" className="px-2 py-2 text-xs"><Spinner />Loading saved chats…</p>}
        {!chats.loading && !chats.items.length && <p className="px-2 py-2 text-xs leading-5 text-[var(--text-muted)]">Use the bookmark on a completed chat to keep it here.</p>}
        {chats.items.map((item) => <div key={item.id} className={`group flex items-center rounded-lg ${chats.current?.id === item.id || currentId === item.source_id ? "bg-[var(--surface-sunken)]" : "hover:bg-[var(--surface-sunken)]"}`}>
          <button disabled={busy || chats.opening} title={item.title} aria-current={chats.current?.id === item.id || currentId === item.source_id ? "page" : undefined} onClick={() => onOpenSaved(item.id)} className="min-w-0 flex-1 truncate px-2 py-2.5 text-left text-xs disabled:opacity-40">{item.title}</button>
          <button disabled={busy || chats.opening} title="Remove from Saved and move to Recents" aria-label={`Unsave chat ${item.title}`} onClick={() => void chats.remove(item)} className="mr-1 rounded-md p-1.5 text-[var(--text-muted)] hover:text-[var(--accent)] disabled:opacity-40 md:opacity-0 md:group-hover:opacity-100 md:focus:opacity-100"><Icon name="bookmark" size={13} className="fill-current" /></button>
        </div>)}
      </div>}
    </div>
  </aside>;
}
