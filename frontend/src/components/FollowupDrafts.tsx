"use client";
import { useEffect, useState } from "react";
import { request } from "@/lib/api";
import { Panel, Notice, button } from "./WorkspaceUI";
interface Draft {
  id: string;
  company: string;
  role: string | null;
  committed: boolean;
  recipient: string;
  text: string;
  created_at: string;
}
export default function FollowupDrafts() {
  const [drafts, setDrafts] = useState<Draft[]>([]),
    [message, setMessage] = useState("");
  useEffect(() => {
    request<Draft[]>("/privacy/proposals")
      .then(setDrafts)
      .catch((e) => setMessage(e.message));
  }, []);
  async function save(id: string) {
    try {
      await request(`/privacy/proposals/${id}/commit`, { method: "POST" });
      setDrafts((v) =>
        v.map((d) => (d.id === id ? { ...d, committed: true } : d)),
      );
      setMessage("Draft saved to the tracker. Nothing was emailed.");
    } catch (e) {
      setMessage((e as Error).message);
    }
  }
  return (
    <div className="mb-6">
      <Panel title="Follow-up drafts">
        <p className="mb-4 text-xs text-[var(--text-muted)]">
          Prepare a draft in Privacy lab using an application and recruiter
          contact. Only reviewed drafts are added to application history.
        </p>
        {message && <Notice>{message}</Notice>}
        {!drafts.length && (
          <a className="text-sm underline" href="/privacy">
            Prepare your first follow-up ↗
          </a>
        )}
        <div className="space-y-3">
          {drafts.map((d) => (
            <details
              key={d.id}
              className="rounded-xl border border-[var(--border-subtle)] p-3"
            >
              <summary className="cursor-pointer text-sm">
                {d.company} · {d.role} ·{" "}
                {d.committed ? "Saved, not sent" : "Awaiting your approval"}
              </summary>
              <p className="mt-3 text-xs">Recipient: {d.recipient}</p>
              <p className="my-3 whitespace-pre-wrap text-sm">{d.text}</p>
              {!d.committed && (
                <button className={button} onClick={() => save(d.id)}>
                  Approve & save (not send)
                </button>
              )}
            </details>
          ))}
        </div>
      </Panel>
    </div>
  );
}
