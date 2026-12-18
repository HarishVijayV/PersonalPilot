"use client";
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { request, type AgentAnswer } from "./api";
import { getSessionRevision, getSessionSnapshot, getServerSessionSnapshot, subscribeSession } from "./session";
import { useWorkspaceState } from "./useWorkspaceState";
import { useConfirmDialog } from "@/components/ConfirmDialog";
import type { WorkflowTrace } from "@/components/PrivacyJourney";
import type { Proposal } from "@/components/ActionReview";
import { latestFirst } from "./historyOrder";

export type SavedWorkspace = "assistant" | "privacy" | "resume";
export interface SavedChatSummary { id: string; title: string; source_id: string; workspace: SavedWorkspace; created_at: string; updated_at?: string }
export interface SavedExchange { question: string; result: Partial<AgentAnswer> & { answer: string }; journey?: WorkflowTrace }
export interface SavedChat extends SavedChatSummary {
  content: {
    trace?: WorkflowTrace;
    exchanges?: SavedExchange[];
    scope?: string[] | null;
    collection_ids?: string[];
    resume_version_id?: string;
    actions: Proposal[];
  };
}

export function useSavedChats(workspace: SavedWorkspace) {
  const userId = useSyncExternalStore(subscribeSession, getSessionSnapshot, getServerSessionSnapshot).user?.id;
  const mode = workspace === "assistant" ? "standard" : workspace === "privacy" ? "private" : "resume";
  const [items, setItems] = useWorkspaceState<SavedChatSummary[]>(mode, "keptChats", []);
  const [current, setCurrent] = useWorkspaceState<SavedChat | null>(mode, "keptChatView", null);
  const [expanded, setExpanded] = useWorkspaceState(mode, "keptChatsExpanded", false);
  const [notice, setNotice] = useWorkspaceState(mode, "keptChatNotice", "");
  const [historyRevision, setHistoryRevision] = useWorkspaceState(mode, "historyRevision", 0);
  const [loading, setLoading] = useState(true), [opening, setOpening] = useState(false), [savingId, setSavingId] = useState("");
  const sequence = useRef(0);
  const savePending = useRef(false);
  const { confirm, confirmationDialog } = useConfirmDialog();
  useEffect(() => {
    if (!userId) return;
    let active = true;
    void request<SavedChatSummary[]>(`/demos?workspace=${workspace}`).then((data) => {
      if (active) setItems(latestFirst(data));
    }).catch((error) => { if (active) setNotice(error.message); }).finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [userId, workspace, setItems, setNotice]);
  const close = useCallback(() => { sequence.current++; setCurrent(null); setOpening(false); }, [setCurrent]);
  async function open(id: string) {
    const attempt = ++sequence.current;
    setOpening(true); setNotice("");
    try {
      const data = await request<SavedChat>(`/demos/${id}`);
      if (attempt === sequence.current) { setCurrent(data); return data; }
    } catch (error) { if (attempt === sequence.current) setNotice((error as Error).message); }
    finally { if (attempt === sequence.current) setOpening(false); }
  }
  function updated(result: SavedChatSummary | null | undefined) {
    if (!result) return;
    setItems((rows) => latestFirst([...rows.filter((row) => row.id !== result.id), result]));
    setCurrent((value) => value?.id === result.id ? { ...value, ...result } : value);
  }
  async function save(sourceId: string) {
    if (savePending.current) return;
    savePending.current = true;
    const accountRevision = getSessionRevision();
    setSavingId(sourceId); setExpanded(true); setNotice("Saving encrypted chat…");
    try {
      const existing = items.find((item) => item.source_id === sourceId);
      const result = await request<SavedChatSummary>("/demos", { method: "POST", body: JSON.stringify({ workspace, source_id: sourceId, title: existing?.title || "" }) });
      if (accountRevision !== getSessionRevision()) return;
      updated(result);
      setExpanded(true);
      setNotice(workspace === "privacy" ? "Saved until you delete it, including encrypted original values and the masking flow." : "Saved until you delete it.");
    } catch (error) { if (accountRevision === getSessionRevision()) setNotice((error as Error).message); }
    finally { savePending.current = false; setSavingId(""); }
  }
  async function remove(item: SavedChatSummary) {
    if (!await confirm({ title: "Move chat to Recents?", item: item.title, description: "It will stay in Recents for 30 days, ordered by its last chat activity. Completed actions are not repeated.", confirmLabel: "Move to Recents" })) return;
    sequence.current++;
    setOpening(false);
    try {
      await request(`/demos/${item.id}/unsave`, { method: "POST" });
      setItems((rows) => rows.filter((row) => row.id !== item.id));
      setHistoryRevision((value) => value + 1);
      setNotice("Moved to Recents for 30 days. Its original chat date determines the order.");
      if (current?.id === item.id) close();
    } catch (error) { setNotice((error as Error).message); }
  }
  return { items, current, expanded, setExpanded, notice, loading, opening, savingId, historyRevision, open, close, save, remove, updated, confirmationDialog };
}
export type SavedChats = ReturnType<typeof useSavedChats>;
