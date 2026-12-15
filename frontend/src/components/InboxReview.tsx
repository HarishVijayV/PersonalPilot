"use client";
import { useCallback, useEffect, useState } from "react";
import { api, request, Application } from "@/lib/api";
import { Panel, Notice, input, button, secondary } from "./WorkspaceUI";
import { applicationStages } from "@/lib/applicationStages";
interface Candidate {
  id: string;
  subject: string;
  sender: string;
  snippet: string;
  date: string;
  proposed_status: string | null;
  suggested_application_id?: string | null;
}
function ReviewRow({
  candidate,
  applications,
  onDone,
}: {
  candidate: Candidate;
  applications: Application[];
  onDone: () => void;
}) {
  const [company, setCompany] = useState(""),
    [role, setRole] = useState(""),
    [applicationId, setApplicationId] = useState(
      candidate.suggested_application_id || "",
    ),
    [status, setStatus] = useState(candidate.proposed_status || "applied"),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  async function review(action: string) {
    setBusy(true);
    try {
      await request(`/applications/inbox-candidates/${candidate.id}/review`, {
        method: "POST",
        body: JSON.stringify({
          action,
          company,
          role,
          status,
          application_id: applicationId || null,
        }),
      });
      onDone();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <article className="rounded-xl border border-[var(--border-subtle)] p-4">
      <p className="text-sm font-medium">{candidate.subject}</p>
      <p className="mt-1 break-words text-xs text-[var(--text-muted)]">
        {candidate.sender} · {candidate.date}
      </p>
      <p className="my-3 text-sm">{candidate.snippet}</p>
      <div className="grid gap-3 md:grid-cols-2">
        <label className="text-xs">
          Match an application
          <select
            className={input}
            value={applicationId}
            onChange={(e) => setApplicationId(e.target.value)}
          >
            <option value="">Create a new application</option>
            {applications.map((a) => (
              <option key={a.id} value={a.id}>
                {a.company} · {a.role || "No role"}
              </option>
            ))}
          </select>
        </label>
        <label className="text-xs">
          Review status
          <select
            className={input}
            value={status}
            onChange={(e) => setStatus(e.target.value)}
          >
            {Object.keys(applicationStages).map((s) => (
              <option key={s} value={s}>
                {applicationStages[s]}
              </option>
            ))}
          </select>
        </label>
        {!applicationId && (
          <>
            <input
              className={input}
              aria-label="Company for inbox suggestion"
              placeholder="Company (required)"
              value={company}
              onChange={(e) => setCompany(e.target.value)}
            />
            <input
              className={input}
              aria-label="Role for inbox suggestion"
              placeholder="Role"
              value={role}
              onChange={(e) => setRole(e.target.value)}
            />
          </>
        )}
      </div>
      {!candidate.proposed_status && (
        <p className="mt-2 text-xs">
          No unambiguous status detected. Choose one after reviewing the
          message.
        </p>
      )}
      {error && <Notice>{error}</Notice>}
      <div className="mt-3 flex gap-2">
        <button
          className={button}
          disabled={busy || (!applicationId && !company.trim())}
          onClick={() => review("approve")}
        >
          Approve update
        </button>
        <button
          className={secondary}
          disabled={busy}
          onClick={() => review("skip")}
        >
          Skip message
        </button>
      </div>
    </article>
  );
}
export default function InboxReview({
  refreshKey,
  onChanged,
}: {
  refreshKey: number;
  onChanged: () => void;
}) {
  const [candidates, setCandidates] = useState<Candidate[]>([]),
    [applications, setApplications] = useState<Application[]>([]),
    [error, setError] = useState("");
  const load = useCallback(async () => {
    try {
      const [c, a] = await Promise.all([
        request<Candidate[]>("/applications/inbox-candidates"),
        api.listApplications(),
      ]);
      setCandidates(c);
      setApplications(a);
    } catch (e) {
      setError((e as Error).message);
    }
  }, []);
  useEffect(() => {
    Promise.resolve().then(load);
  }, [load, refreshKey]);
  return (
    <div className="mb-6">
      <Panel title={`Inbox suggestions · ${candidates.length} awaiting review`}>
        <p className="mb-4 text-xs text-[var(--text-muted)]">
          Your tracker changes only after you approve an update.
        </p>
        <details className="mb-4 text-xs text-[var(--text-muted)]">
          <summary className="cursor-pointer">How inbox sync works</summary>
          <p className="mt-2 leading-6">
            Clicking Sync inbox reads up to 50 job-related emails from the last
            30 days and suggests application stages and matching applications.
            Review each suggestion, then approve or skip it. Email snippets are
            not sent to an external LLM. No emails are sent or changed.
          </p>
        </details>
        {error && <Notice>{error}</Notice>}
        {!candidates.length && (
          <p className="text-sm">
            No updates awaiting review. Use Sync inbox to check for new
            messages.
          </p>
        )}
        <div className="space-y-4">
          {candidates.map((c) => (
            <ReviewRow
              key={c.id}
              candidate={c}
              applications={applications}
              onDone={() => {
                load();
                onChanged();
              }}
            />
          ))}
        </div>
      </Panel>
    </div>
  );
}
