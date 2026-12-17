"use client";
import { useEffect, useState } from "react";
import { request } from "@/lib/api";
import { button, secondary, Spinner } from "./WorkspaceUI";
import ActionPreview, { actionStatus } from "./ActionPreview";
export interface Proposal {
  id: string;
  operation: string;
  status: string;
  expires_at: string;
  preview: Record<string, unknown>;
  result: Record<string, unknown> | null;
}
export default function ActionReview({ id, snapshot }: { id: string; snapshot?: Proposal }) {
  const [liveData, setData] = useState<Proposal | null>(null),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false),
    [reviewed, setReviewed] = useState(false);
  const data = snapshot || liveData;
  useEffect(() => {
    if (snapshot) return;
    void request<Proposal>(`/actions/${id}`)
      .then(setData)
      .catch((e) => setError(e.message));
  }, [id, snapshot]);
  async function act(approve: boolean) {
    if (snapshot) return;
    setBusy(true);
    setError("");
    try {
      await request(`/actions/${id}${approve ? "/approve" : ""}`, {
        method: approve ? "POST" : "DELETE",
      });
      setData(await request<Proposal>(`/actions/${id}`));
    } catch (error) {
      setError((error as Error).message);
      void request<Proposal>(`/actions/${id}`)
        .then(setData)
        .catch(() => {});
    } finally {
      setBusy(false);
    }
  }
  const [expired, setExpired] = useState(false);
  useEffect(() => {
    if (!data || snapshot) return;
    const delay = new Date(data.expires_at).getTime() - Date.now();
    const timer = setTimeout(() => setExpired(true), Math.max(0, delay));
    return () => clearTimeout(timer);
  }, [data, snapshot]);
  return (
    <section className="my-4 w-full max-w-3xl rounded-2xl border border-[var(--border-strong)] bg-[var(--surface-card)] p-4">
      {data && (
        <>
          <ActionPreview data={data} />
          <p role="status" className={`mt-4 rounded-lg px-3 py-2.5 text-xs font-medium ${data.status === "dismissed" ? "bg-amber-500/10 text-amber-800 dark:text-amber-200" : data.status === "completed" ? "bg-teal-500/10 text-[var(--accent)]" : "bg-[var(--surface-sunken)] text-[var(--text-secondary)]"}`}>
            {actionStatus(data)}{snapshot && " · recorded result"}
            {!snapshot && data.status === "pending" && ` · review by ${new Date(data.expires_at).toLocaleTimeString([], {hour: "2-digit", minute: "2-digit"})}`}
          </p>
          {!snapshot && data.status === "pending" && !expired && (
            <>
              <label className="mt-4 flex items-start gap-2 text-xs leading-5">
                <input
                  className="mt-1"
                  type="checkbox"
                  checked={reviewed}
                  onChange={(e) => setReviewed(e.target.checked)}
                />
                I reviewed the exact account, recipients/file and content above.
              </label>
              <div className="mt-3 flex gap-2">
                <button
                  disabled={busy || !reviewed}
                  className={button}
                  onClick={() => void act(true)}
                >
                  {busy && <Spinner />}
                  {busy
                    ? "Working…"
                    : data.operation === "gmail_send"
                      ? "Approve & send"
                      : "Approve change"}
                </button>
                <button
                  disabled={busy}
                  className={secondary}
                  onClick={() => void act(false)}
                >
                  Reject
                </button>
              </div>
            </>
          )}
          {!snapshot && expired && data.status === "pending" && (
            <p className="mt-3 text-xs">
              Expired. Ask the assistant to prepare a fresh proposal.
            </p>
          )}
        </>
      )}
      {error && (
        <p className="mt-3 text-xs text-red-500" role="alert">
          {error}
        </p>
      )}
    </section>
  );
}
