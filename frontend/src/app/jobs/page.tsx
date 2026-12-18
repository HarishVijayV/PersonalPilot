"use client";
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import AppShell from "@/components/AppShell";
import {
  Notice,
  Panel,
  input,
  button,
  secondary,
} from "@/components/WorkspaceUI";
import { api, request, Job } from "@/lib/api";
import { getSessionRevision, getSessionSnapshot, getServerSessionSnapshot, subscribeSession } from "@/lib/session";
type PublicJob = Job & { description: string; salary_text: string | null };
export default function JobsPage() {
  const userId = useSyncExternalStore(subscribeSession, getSessionSnapshot, getServerSessionSnapshot).user?.id;
  const [jobs, setJobs] = useState<PublicJob[]>([]),
    [query, setQuery] = useState(""),
    [location, setLocation] = useState(""),
    [remote, setRemote] = useState(false),
    [total, setTotal] = useState(0),
    [offset, setOffset] = useState(0),
    [message, setMessage] = useState(""),
    [busy, setBusy] = useState(false),
    [selected, setSelected] = useState<PublicJob | null>(null);
  const [tracked, setTracked] = useState<Set<string>>(new Set());
  const [tracking, setTracking] = useState<Set<string>>(new Set());
  const pendingTracking = useRef(new Set<string>());
  const search = useCallback(
    async (start = 0) => {
      setBusy(true);
      try {
        const result = await api.searchJobs({
          q: query,
          location,
          remote_only: remote,
          limit: 20,
          offset: start,
        });
        setJobs(result.jobs as PublicJob[]);
        setTotal(result.total);
        setOffset(start);
      } catch (e) {
        setMessage((e as Error).message);
      } finally {
        setBusy(false);
      }
    },
    [query, location, remote],
  );
  useEffect(() => {
    if (!userId) return;
    let active = true;
    const accountRevision = getSessionRevision();
    void Promise.resolve().then(() => {
      if (!active) return;
      setTracked(new Set());
      pendingTracking.current.clear(); setTracking(new Set());
      return api.listApplications();
    }).then((rows) => {
      if (rows && active && accountRevision === getSessionRevision())
        setTracked((previous) => new Set([...previous, ...rows.flatMap((row) => row.posting_id ? [row.posting_id] : [])]));
    }).catch(() => {});
    return () => { active = false; };
  }, [userId]);
  useEffect(() => {
    api
      .searchJobs({ limit: 20 })
      .then((r) => {
        setJobs(r.jobs as PublicJob[]);
        setTotal(r.total);
      })
      .catch((e) => setMessage(e.message));
  }, []);
  async function track(job: PublicJob) {
    if (tracked.has(job.posting_id) || pendingTracking.current.has(job.posting_id)) return;
    const accountRevision = getSessionRevision();
    pendingTracking.current.add(job.posting_id);
    setTracking(new Set(pendingTracking.current));
    try {
      await api.createApplication({ company: job.company_name || "Unknown", role: job.title, posting_id: job.posting_id });
      if (accountRevision !== getSessionRevision()) return;
      setTracked((previous) => new Set([...previous, job.posting_id]));
      setMessage("Job is in your application tracker. Its existing status is kept if already tracked.");
    } catch (error) {
      if (accountRevision === getSessionRevision()) setMessage((error as Error).message);
    } finally {
      pendingTracking.current.delete(job.posting_id);
      setTracking(new Set(pendingTracking.current));
    }
  }
  async function refresh() {
    setBusy(true);
    try {
      const r = await request<{
        fetched: number;
        errors: string[];
        cached?: boolean;
      }>("/jobs/refresh", { method: "POST" });
      setMessage(
        `${r.cached ? "Using hourly cache:" : "Refreshed:"} ${r.fetched} postings. ${r.errors.join(". ")}`,
      );
      await search();
    } catch (e) {
      setMessage((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <AppShell>
      <div className="flex flex-wrap justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold">Find your next role</h1>
          <p className="mt-1 text-sm text-[var(--text-muted)]">
            Search available jobs by role, location and work mode.
          </p>
        </div>
        <button className={button} disabled={busy} onClick={refresh}>
          {busy ? "Loading…" : "Refresh jobs"}
        </button>
      </div>
      {message && <Notice>{message}</Notice>}
      <form
        className="my-6 flex flex-wrap items-end gap-3 rounded-2xl border border-[var(--border-subtle)] bg-[var(--surface-card)] p-4"
        onSubmit={(e) => {
          e.preventDefault();
          search();
        }}
      >
        <label className="min-w-52 flex-1 text-xs font-medium">
          Role or keyword
          <input
            className={input + " mt-2"}
            list="job-role-options"
            aria-label="Search jobs"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Title, company or skill"
          />
        </label>
        <datalist id="job-role-options">
          {[
            "Data Analyst",
            "Data Scientist",
            "Data Engineer",
            "Machine Learning Engineer",
            "Software Engineer",
            "Business Analyst",
            "DevOps Engineer",
            "Product Manager",
          ].map((role) => (
            <option key={role} value={role} />
          ))}
        </datalist>
        <label className="min-w-44 flex-1 text-xs font-medium">
          Location
          <input
            className={input + " mt-2"}
            aria-label="Location"
            value={location}
            onChange={(e) => setLocation(e.target.value)}
            placeholder="City, region or country"
          />
        </label>
        <label className="flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            checked={remote}
            onChange={(e) => setRemote(e.target.checked)}
          />
          Remote only
        </label>
        <button className={secondary} disabled={busy}>
          Search
        </button>
      </form>
      <p className="mb-4 text-sm">
        {total.toLocaleString()} matching postings · public feeds have limited
        geographic and salary coverage
      </p>
      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        {jobs.map((job) => (
          <article
            key={job.posting_id}
            className="flex flex-col rounded-2xl border border-[var(--border-subtle)] bg-[var(--surface-card)] p-5"
          >
            <p className="text-xs text-teal-700">
              {job.source} · {job.remote ? "Remote" : job.location}
            </p>
            <h2 className="mt-2 text-lg font-semibold">{job.title}</h2>
            <p className="mt-1 text-sm">{job.company_name}</p>
            <p className="mt-2 text-xs text-[var(--text-muted)]">
              {job.salary_text || "Salary not supplied by source"}
            </p>
            <div className="my-4 flex flex-wrap gap-1">
              {job.required_skills?.slice(0, 5).map((skill) => (
                <span
                  key={skill}
                  className="rounded bg-[var(--surface-sunken)] px-2 py-1 text-xs"
                >
                  {skill}
                </span>
              ))}
            </div>
            <div className="mt-auto flex flex-wrap gap-2">
              <button className={secondary} onClick={() => setSelected(job)}>
                Details
              </button>
              {job.url && (
                <a
                  className={button}
                  href={job.url}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  View source ↗
                </a>
              )}
              <button
                disabled={busy || tracked.has(job.posting_id) || tracking.has(job.posting_id)}
                className={secondary}
                onClick={() => void track(job)}
              >
                {tracked.has(job.posting_id) ? "Tracked" : tracking.has(job.posting_id) ? "Adding…" : "Track application"}
              </button>
            </div>
          </article>
        ))}
      </div>
      {!jobs.length && (
        <Notice>No results. Refresh the feeds or try a broader search.</Notice>
      )}
      <div className="mt-6 flex gap-3">
        <button
          className={secondary}
          disabled={busy || offset === 0}
          onClick={() => search(Math.max(0, offset - 20))}
        >
          Previous
        </button>
        <button
          className={secondary}
          disabled={busy || offset + 20 >= total}
          onClick={() => search(offset + 20)}
        >
          Next
        </button>
      </div>
      {selected && (
        <div className="mt-6">
          <Panel title={selected.title}>
            <p className="whitespace-pre-wrap text-sm leading-relaxed">
              {selected.description}
            </p>
            <button
              className={secondary + " mt-4"}
              onClick={() => setSelected(null)}
            >
              Close details
            </button>
          </Panel>
        </div>
      )}
    </AppShell>
  );
}
