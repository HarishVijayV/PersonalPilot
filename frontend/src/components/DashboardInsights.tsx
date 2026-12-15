"use client";
import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { BarChart, ChartFrame, StatTile } from "@/components/Charts";
import {
  Panel,
  Notice,
  button,
  secondary,
  input,
} from "@/components/WorkspaceUI";
import { request } from "@/lib/api";
import { applicationStages } from "@/lib/applicationStages";
interface Count {
  label: string;
  count: number;
}
interface Dashboard {
  market: {
    postings: number;
    companies: number;
    remote_percent: number;
    distinct_skills: number;
    latest_fetch: string | null;
    sources: Count[];
    companies_top: Count[];
    locations: Count[];
    posting_months: Count[];
    skills: (Count & { share: number })[];
    quality: {
      skills_present: number;
      salary_text_present: number;
      posting_date_present: number;
      total: number;
    };
  };
  personal: {
    total: number;
    positive_responses: number;
    response_rate: number;
    median_response_days: number | null;
    response_time_sample: number;
    current_status: Count[];
    funnel: {
      stages: { stage: string; count: number; percent_of_applied: number }[];
    };
    resume_versions: {
      resume_version: string;
      applications: number;
      positive_responses: number;
      response_rate_percent: number;
      response_interval_95: number[];
      sample_warning: string | null;
    }[];
    cohorts: {
      month: string;
      applications: number;
      positive_responses: number;
      response_rate: number;
    }[];
  };
  available_sources: string[];
  available_locations: string[];
  notes: string[];
}
function CountChart({
  title,
  subtitle,
  rows,
}: {
  title: string;
  subtitle: string;
  rows: Count[];
}) {
  return (
    <ChartFrame
      title={title}
      subtitle={subtitle}
      columns={["Category", "Postings / records"]}
      rows={rows.map((row) => [row.label, row.count])}
    >
      <BarChart
        data={rows.map((row) => ({ label: row.label, value: row.count }))}
      />
    </ChartFrame>
  );
}
export default function DashboardInsights() {
  const [data, setData] = useState<Dashboard | null>(null),
    [view, setView] = useState<"market" | "personal">("market");
  const [source, setSource] = useState(""),
    [workMode, setWorkMode] = useState("all"),
    [query, setQuery] = useState(""),
    [draftQuery, setDraftQuery] = useState(""),
    [location, setLocation] = useState(""),
    [draftLocation, setDraftLocation] = useState("");
  const [busy, setBusy] = useState(false),
    [refreshing, setRefreshing] = useState(false),
    [error, setError] = useState(""),
    [note, setNote] = useState("");
  const params = new URLSearchParams({
    source,
    work_mode: workMode,
    q: query,
    location,
  }).toString();
  const load = useCallback(
    async (signal?: AbortSignal) => {
      setBusy(true);
      setError("");
      try {
        const result = await request<Dashboard>(
          `/analytics/dashboard?${params}`,
          { signal },
        );
        if (!signal?.aborted) setData(result);
      } catch (e) {
        if (!signal?.aborted) setError((e as Error).message);
      } finally {
        if (!signal?.aborted) setBusy(false);
      }
    },
    [params],
  );
  useEffect(() => {
    const controller = new AbortController();
    void Promise.resolve().then(() => load(controller.signal));
    return () => controller.abort();
  }, [load]);
  async function refresh() {
    setRefreshing(true);
    try {
      const r = await request<{
        cached?: boolean;
        fetched: number;
        errors: string[];
      }>("/jobs/refresh", { method: "POST" });
      setNote(
        `${r.cached ? "Hourly feed cache reused" : "Feed refreshed"} · ${r.fetched} jobs. ${r.errors.join(" ")}`,
      );
      await load();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setRefreshing(false);
    }
  }
  const market = data?.market,
    personal = data?.personal;
  return (
    <section aria-label="Detailed insights">
      <div className="flex flex-wrap items-start justify-between gap-5">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[.18em] text-[var(--accent)]">
            More insights
          </p>
          <h1 className="mt-2 text-3xl font-semibold tracking-tight">
            Job trends & your progress
          </h1>
          <p className="mt-2 max-w-2xl text-sm leading-6 text-[var(--text-secondary)]">
            Explore available jobs and track your application outcomes.
          </p>
        </div>
        <button disabled={refreshing} className={secondary} onClick={refresh}>
          {refreshing ? "Refreshing…" : "Refresh jobs"}
        </button>
      </div>
      <nav
        aria-label="Analytics sections"
        className="my-6 flex flex-wrap items-center justify-between gap-4"
      >
        <div className="inline-flex gap-1 rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-card)] p-1">
          {(
            [
              ["market", "Job market"],
              ["personal", "My outcomes"],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              aria-pressed={view === id}
              onClick={() => setView(id)}
              className={`rounded-lg px-5 py-2 text-sm font-medium ${view === id ? "bg-[var(--accent)] text-[var(--accent-text)]" : "text-[var(--text-secondary)]"}`}
            >
              {label}
            </button>
          ))}
        </div>
        <a
          className={secondary}
          href={`/api/analytics/export?${params}&dataset=${view === "market" ? "jobs" : "applications"}`}
          download
        >
          Export {view === "market" ? "filtered jobs" : "my applications"} CSV ↓
        </a>
      </nav>
      {error && <Notice>{error}</Notice>}
      {note && <Notice>{note}</Notice>}
      {view === "market" && (
        <form
          className="mb-6 flex flex-wrap items-end gap-3 rounded-2xl border border-[var(--border-subtle)] bg-[var(--surface-card)] p-4"
          onSubmit={(event) => {
            event.preventDefault();
            setQuery(draftQuery);
            setLocation(draftLocation);
          }}
        >
          <label className="min-w-40 flex-1 text-xs font-medium">
            Role
            <select
              className={input + " mt-2"}
              value={draftQuery}
              onChange={(event) => setDraftQuery(event.target.value)}
            >
              <option value="">All roles</option>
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
                <option key={role}>{role}</option>
              ))}
            </select>
          </label>
          <label className="text-xs font-medium">
            Source
            <select
              aria-label="Analytics source"
              className={input + " mt-2"}
              value={source}
              onChange={(e) => setSource(e.target.value)}
            >
              <option value="">All sources</option>
              {data?.available_sources.map((value) => (
                <option key={value}>{value}</option>
              ))}
            </select>
          </label>
          <label className="min-w-40 flex-1 text-xs font-medium">
            Location
            <input
              aria-label="Analytics location"
              className={input + " mt-2"}
              list="analytics-location-options"
              placeholder="City, region or country"
              value={draftLocation}
              onChange={(e) => setDraftLocation(e.target.value)}
            />
            <datalist id="analytics-location-options">
              {data?.available_locations.map((place) => (
                <option key={place} value={place} />
              ))}
            </datalist>
          </label>
          <label className="text-xs font-medium">
            Work mode
            <select
              aria-label="Analytics work mode"
              className={input + " mt-2"}
              value={workMode}
              onChange={(e) => setWorkMode(e.target.value)}
            >
              <option value="all">All postings</option>
              <option value="remote">Remote</option>
              <option value="onsite">Not marked remote</option>
            </select>
          </label>
          <button className={button} disabled={busy}>
            Apply
          </button>
          <button
            type="button"
            className={secondary}
            onClick={() => {
              setSource("");
              setWorkMode("all");
              setQuery("");
              setDraftQuery("");
              setLocation("");
              setDraftLocation("");
            }}
          >
            Reset
          </button>
        </form>
      )}
      {busy && !data && <Notice>Loading SQL aggregates…</Notice>}
      {market && personal && view === "market" && (
        <>
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <StatTile
              label="Filtered postings"
              value={market.postings.toLocaleString()}
            />
            <StatTile
              label="Companies"
              value={market.companies.toLocaleString()}
            />
            <StatTile
              label="Marked remote"
              value={`${market.remote_percent}%`}
            />
            <StatTile
              label="Distinct skill tags"
              value={market.distinct_skills.toLocaleString()}
            />
          </div>
          <p className="my-4 text-xs leading-5 text-[var(--text-muted)]">
            Snapshot:{" "}
            {market.latest_fetch
              ? new Date(market.latest_fetch).toLocaleString()
              : "not fetched yet"}
            . These feeds are a source sample, not a count of the whole market.
            Filters apply to every market chart and its CSV.
          </p>
          {!market.postings ? (
            <Panel title="No matching postings">
              <p className="text-sm">
                Try broader filters, or refresh the job feeds. No synthetic
                records are added to fill this view.
              </p>
            </Panel>
          ) : (
            <>
              <div className="mb-6 rounded-2xl border border-teal-700/20 bg-teal-500/5 p-5">
                <h2 className="text-sm font-semibold">
                  What stands out in this sample
                </h2>
                <div className="mt-3 grid gap-4 text-sm leading-6 md:grid-cols-3">
                  <p>
                    {market.skills[0] ? (
                      <>
                        <strong>{market.skills[0].label}</strong> appears in{" "}
                        {market.skills[0].count} postings (
                        {market.skills[0].share}% of the filtered sample).
                      </>
                    ) : (
                      "Skill tags are not available for this filter."
                    )}
                  </p>
                  <p>
                    {market.companies_top[0] ? (
                      <>
                        <strong>{market.companies_top[0].label}</strong> has the
                        most cached postings here:{" "}
                        {market.companies_top[0].count}.
                      </>
                    ) : (
                      "No company breakdown available."
                    )}
                  </p>
                  <p>
                    <strong>{market.remote_percent}%</strong> are marked remote
                    by the source. Eligibility and geography still depend on the
                    posting.
                  </p>
                </div>
              </div>
              <div className="grid gap-6 xl:grid-cols-2">
                <CountChart
                  title="Most requested skill tags"
                  subtitle="One count per skill per job; untagged skills may be missing."
                  rows={market.skills}
                />
                <CountChart
                  title="Companies hiring in this feed"
                  subtitle="Case-normalized company groups, ranked by posting count."
                  rows={market.companies_top}
                />
                <CountChart
                  title="Location labels"
                  subtitle="Source labels, including remote regions; not standardized geography."
                  rows={market.locations}
                />
                <CountChart
                  title="Source coverage"
                  subtitle="Compare how much each connected feed contributes."
                  rows={market.sources}
                />
                <CountChart
                  title="Posting months reported by sources"
                  subtitle="Older cached records may lack the year; this is not a historical market trend."
                  rows={market.posting_months}
                />
                <Panel title="Data quality & completeness">
                  <p className="mb-5 text-sm leading-6 text-[var(--text-secondary)]">
                    Missing values change what a chart can tell you. Salary
                    strings are retained without combining currencies or hourly
                    and yearly figures.
                  </p>
                  {[
                    ["Skill tags", market.quality.skills_present],
                    ["Posting month", market.quality.posting_date_present],
                    ["Salary text", market.quality.salary_text_present],
                  ].map(([label, value]) => (
                    <div className="mt-4" key={String(label)}>
                      <div className="mb-2 flex justify-between text-xs">
                        <span>{label}</span>
                        <span>
                          {value} / {market.quality.total}
                        </span>
                      </div>
                      <div className="h-2 overflow-hidden rounded-full bg-[var(--surface-sunken)]">
                        <div
                          className="h-full rounded-full bg-[var(--accent)]"
                          style={{
                            width: `${market.quality.total ? (Number(value) / market.quality.total) * 100 : 0}%`,
                          }}
                        />
                      </div>
                    </div>
                  ))}
                </Panel>
              </div>
            </>
          )}
        </>
      )}
      {personal && view === "personal" && (
        <>
          <div className="mb-6 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <StatTile label="My applications" value={String(personal.total)} />
            <StatTile
              label="Positive responses"
              value={String(personal.positive_responses)}
            />
            <StatTile
              label="Any recorded response"
              value={`${personal.response_rate}%`}
            />
            <StatTile
              label="Median response time"
              value={
                personal.median_response_days === null
                  ? "No data"
                  : `${personal.median_response_days} days`
              }
            />
          </div>
          {!personal.total ? (
            <Panel title="Your outcomes start with your tracker">
              <p className="text-sm leading-6 text-[var(--text-secondary)]">
                The market tab already uses real feed data. To measure your own
                conversion and response time, track applications or review Gmail
                suggestions.
              </p>
              <Link
                href="/applications"
                className={button + " mt-5 inline-block"}
              >
                Open application tracker ↗
              </Link>
            </Panel>
          ) : (
            <>
              <div className="grid gap-6 xl:grid-cols-2">
                <CountChart
                  title="Stages reached"
                  subtitle="Distinct applications with a recorded stage event. Hiring processes can skip stages."
                  rows={personal.funnel.stages.map((row) => ({
                    label: applicationStages[row.stage] || row.stage,
                    count: row.count,
                  }))}
                />
                <CountChart
                  title="Current application status"
                  subtitle="A snapshot of where each application stands now."
                  rows={personal.current_status.map((row) => ({
                    ...row,
                    label: applicationStages[row.label] || row.label,
                  }))}
                />
              </div>
              <div className="mt-6 grid gap-6 xl:grid-cols-2">
                <Panel title="Monthly application cohorts">
                  <p className="mb-4 text-xs leading-5 text-[var(--text-muted)]">
                    Grouped by application month in UTC. Positive means an
                    assessment, interview, next round or offer was recorded.
                    Recent cohorts have had less time to receive replies.
                  </p>
                  <div className="overflow-auto">
                    <table className="w-full text-left text-sm">
                      <thead>
                        <tr>
                          <th className="pb-3">Month</th>
                          <th>Applied</th>
                          <th>Positive</th>
                          <th>Rate</th>
                        </tr>
                      </thead>
                      <tbody>
                        {personal.cohorts.map((row) => (
                          <tr
                            key={row.month}
                            className="border-t border-[var(--border-subtle)]"
                          >
                            <td className="py-3">{row.month}</td>
                            <td>{row.applications}</td>
                            <td>{row.positive_responses}</td>
                            <td>{row.response_rate}%</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </Panel>
                <Panel title="Resume version outcomes">
                  <p className="mb-4 text-xs leading-5 text-[var(--text-muted)]">
                    Observed associations with 95% Wilson intervals. Different
                    roles, companies and small samples prevent causal claims.
                  </p>
                  <div className="overflow-auto">
                    <table className="w-full text-left text-sm">
                      <thead>
                        <tr>
                          <th className="pb-3">Version</th>
                          <th>N</th>
                          <th>Positive</th>
                          <th>Rate · 95% interval</th>
                        </tr>
                      </thead>
                      <tbody>
                        {personal.resume_versions.map((row) => (
                          <tr
                            key={row.resume_version}
                            className="border-t border-[var(--border-subtle)]"
                          >
                            <td className="max-w-48 py-3 pr-3">
                              {row.resume_version}
                              {row.sample_warning && (
                                <p className="text-[10px] text-[var(--text-muted)]">
                                  Small sample
                                </p>
                              )}
                            </td>
                            <td className="pr-3">{row.applications}</td>
                            <td className="pr-3">{row.positive_responses}</td>
                            <td>
                              {row.response_rate_percent}%
                              <p className="text-xs text-[var(--text-muted)]">
                                {row.response_interval_95.join("–")}%
                              </p>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </Panel>
              </div>
              <p className="mt-4 text-xs text-[var(--text-muted)]">
                Response-time sample: {personal.response_time_sample}{" "}
                applications. The earliest recorded response is measured;
                missing historical emails are not inferred.
              </p>
            </>
          )}
        </>
      )}
      {data && (
        <details className="mt-7 rounded-2xl border border-[var(--border-subtle)] bg-[var(--surface-card)] p-5">
          <summary className="cursor-pointer text-sm font-semibold">
            Metric definitions & SQL approach
          </summary>
          <ul className="mt-4 list-disc space-y-2 pl-5 text-xs leading-6 text-[var(--text-secondary)]">
            {data.notes.map((note) => (
              <li key={note}>{note}</li>
            ))}
          </ul>
          <pre className="mt-4 overflow-auto rounded-xl bg-[var(--surface-sunken)] p-4 text-[11px]">{`-- Market breakdown (parameterized filters)\nSELECT source, COUNT(*) FROM workspace_jobs\nWHERE is_real = true GROUP BY source;\n\n-- User-scoped outcomes\nSELECT events.status, COUNT(DISTINCT applications.id)\nFROM applications JOIN application_events AS events\n  ON events.application_id = applications.id\nWHERE applications.user_id = :current_user\nGROUP BY events.status;`}</pre>
        </details>
      )}
    </section>
  );
}
