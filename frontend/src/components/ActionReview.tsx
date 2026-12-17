"use client";
import { useEffect, useState } from "react";
import { request } from "@/lib/api";
import { button, secondary, Spinner } from "./WorkspaceUI";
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
    <section className="my-4 rounded-2xl border border-[var(--border-strong)] bg-[var(--surface-card)] p-4">
      <h3 className="text-sm font-semibold">
        {data?.operation.replaceAll("_", " ") || "Action preview"}
      </h3>
      {data && (
        <>
          <p className="mt-1 text-xs text-[var(--text-muted)]">
            {data.status.replaceAll("_", " ")}
            {snapshot && " · recorded receipt · read-only"}
            {!snapshot && data.status === "pending" &&
              ` · expires ${new Date(data.expires_at).toLocaleTimeString()}`}
          </p>
          {typeof data.preview.diff === "string" ? (
            <pre className="mt-3 max-h-80 overflow-auto whitespace-pre-wrap rounded-lg bg-[var(--surface-sunken)] p-3 text-xs">
              {data.preview.diff}
            </pre>
          ) : (
            <dl className="mt-3 space-y-3 text-xs">
              {Object.entries(data.preview)
                .filter(
                  ([key]) =>
                    ![
                      "revision_id",
                      "end_index",
                      "source_sha",
                      "base_branch",
                    ].includes(key),
                )
                .map(([key, value]) => (
                  <div key={key}>
                    <dt className="mb-1 font-medium capitalize text-[var(--text-secondary)]">
                      {key.replaceAll("_", " ")}
                    </dt>
                    <dd className="max-h-52 overflow-auto whitespace-pre-wrap break-words leading-6">
                      {typeof value === "string"
                        ? value
                        : JSON.stringify(value, null, 2)}
                    </dd>
                  </div>
                ))}
            </dl>
          )}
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
                  Dismiss
                </button>
              </div>
            </>
          )}
          {!snapshot && expired && data.status === "pending" && (
            <p className="mt-3 text-xs">
              Expired. Ask the assistant to prepare a fresh proposal.
            </p>
          )}
          {data.result && (
            <pre className="mt-4 max-h-60 overflow-auto whitespace-pre-wrap text-xs">
              {JSON.stringify(data.result, null, 2)}
            </pre>
          )}
          {data.result &&
            typeof data.result.url === "string" &&
            /^https:\/\//.test(data.result.url) && (
              <a
                className="mt-3 inline-block text-xs text-[var(--accent)] underline"
                href={data.result.url}
                target="_blank"
                rel="noreferrer"
              >
                Open result ↗
              </a>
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
