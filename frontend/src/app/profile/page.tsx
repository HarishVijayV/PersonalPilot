"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import AppShell from "@/components/AppShell";
import MemoryNotes from "@/components/MemoryNotes";
import ProfileResumes from "@/components/ProfileResumes";
import { button, input as sharedInput } from "@/components/WorkspaceUI";
import { api, Profile } from "@/lib/api";

/** Editable profile and reviewable resume-derived suggestions. */
// The fields the resume can fill. Everything else on this page (salary floor, remote-only)
// is a PREFERENCE, not a fact about the person — a resume can't know them, so extraction
// must never touch them.
const FILLABLE = [
  "full_name",
  "headline",
  "skills",
  "target_roles",
  "seniority",
  "preferred_locations",
  "countries",
] as const;

export default function ProfilePage() {
  const [profile, setProfile] = useState<Profile | null>(null);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [extracting, setExtracting] = useState(false);
  const [extractError, setExtractError] = useState<string | null>(null);
  const [extractNote, setExtractNote] = useState<string | null>(null);
  const [resumeCount, setResumeCount] = useState(0), [resumeRevision, setResumeRevision] = useState(0);

  useEffect(() => {
    api
      .getProfile()
      .then(setProfile)
      .catch((e) => setError(e.message));
  }, []);

  function set<K extends keyof Profile>(key: K, value: Profile[K]) {
    setProfile((p) => (p ? { ...p, [key]: value } : p));
    setSaved(false);
  }

  /** Merge a suggestion into the form WITHOUT saving, and without clobbering anything the
   *  user typed themselves. An empty extraction result must never blank an existing value —
   *  the model failing to find a name is not evidence the name is wrong. */
  function applySuggestion(suggestion: Partial<Record<string, string | null>>) {
    setProfile((p) => {
      if (!p) return p;
      const next = { ...p };
      const filled: string[] = [];
      for (const key of FILLABLE) {
        const value = suggestion[key];
        if (value && value.trim()) {
          (next as Record<string, unknown>)[key] = value.trim();
          filled.push(key.replace(/_/g, " "));
        }
      }
      setExtractNote(
        filled.length
          ? `Filled in ${filled.length} field${filled.length === 1 ? "" : "s"}: ${filled.join(", ")}.`
          : "Couldn't find anything usable in that resume.",
      );
      return next;
    });
    setSaved(false);
  }

  async function extractFromExisting() {
    setExtracting(true);
    setExtractError(null);
    setExtractNote(null);
    try {
      const res = await api.profileFromResume();
      applySuggestion(res.suggestion);
    } catch (e) {
      setExtractError(
        e instanceof Error ? e.message : "Couldn't read the resume",
      );
    } finally {
      setExtracting(false);
    }
  }

  /** Upload, then extract. Uploading through the normal resume endpoint on purpose: it
   *  keeps the uploaded PDF/Word file and mirrors the Current resume for job-fit tools.
   *  The separate resume editor is paused; Profile owns the three upload slots. */
  async function uploadAndExtract(file: File) {
    setExtracting(true);
    setExtractError(null);
    setExtractNote(null);
    try {
      await api.uploadResume(file);
      setResumeRevision(value => value + 1);
      const res = await api.profileFromResume();
      applySuggestion(res.suggestion);
    } catch (e) {
      setExtractError(e instanceof Error ? e.message : "Upload failed");
    } finally {
      setExtracting(false);
    }
  }

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    if (!profile) return;
    setSaving(true);
    setError(null);
    try {
      const updated = await api.updateProfile({
        full_name: profile.full_name,
        headline: profile.headline,
        skills: profile.skills,
        target_roles: profile.target_roles,
        countries: profile.countries,
        preferred_locations: profile.preferred_locations,
        remote_only: profile.remote_only,
        min_salary: profile.min_salary,
        seniority: profile.seniority,
        // resume_text is deliberately NOT sent: the resume lives in resume_versions now,
        // and sending it from here would let a stale copy overwrite the real one.
      });
      setProfile(updated);
      setSaved(true);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Save failed");
    } finally {
      setSaving(false);
    }
  }

  if (!profile) {
    return (
      <AppShell>
        <p className="text-sm text-[var(--text-muted)]">
          {error ?? "Loading profile…"}
        </p>
        <MemoryNotes />
      </AppShell>
    );
  }

  const input = sharedInput;
  const labelCls =
    "flex flex-col gap-1.5 text-sm font-medium text-[var(--text-secondary)]";
  const hint = "text-xs font-normal text-[var(--text-muted)]";

  const filledCount = FILLABLE.filter((k) =>
    (profile[k] ?? "").toString().trim(),
  ).length;

  return (
    <AppShell>
      <div className="mb-6">
        <h1 className="text-2xl font-semibold">Your Profile</h1>
        <Link
          href="/technology"
          className="mt-2 inline-block text-xs text-[var(--accent)] underline underline-offset-4"
        >
          Explore the technology map ↗
        </Link>
        <p className="mt-1 text-base text-[var(--text-muted)]">
          Save your details here and reuse them across your workspace.
        </p>
      </div>

      {/* Upload-first. Everything below this box is already written in the resume, so
          asking someone to retype it is busywork — and a retyped skill list drifts out of
          sync with the resume the moment either changes. The fields stay editable because
          extraction is a starting point, not an authority. */}
      <div className="mb-6 max-w-4xl rounded-2xl border border-dashed border-[var(--border-strong)] bg-[var(--surface-card)] p-5">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <h2 className="text-base font-semibold text-[var(--text-primary)]">
              Fill this in from your resume
            </h2>
            <p className="mt-1 text-sm text-[var(--text-muted)]">
              Import a few details, then review and save.
            </p>
          </div>

          <div className="flex shrink-0 items-center gap-2">
            <label
              className={`cursor-pointer rounded-lg border border-[var(--border-strong)] bg-[var(--surface-card)] px-3 py-2 text-sm font-medium hover:bg-[var(--surface-page)] dark:hover:bg-zinc-700 ${
                extracting || resumeCount >= 3 ? "pointer-events-none opacity-60" : ""
              }`}
            >
              {extracting ? "Reading…" : resumeCount >= 3 ? "3/3 resumes uploaded" : "Upload resume"}
              <input
                type="file"
                disabled={extracting || resumeCount >= 3}
                accept=".pdf,.docx"
                className="hidden"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  // Reset the input so picking the SAME file twice still fires onChange —
                  // otherwise a failed first attempt can't be retried without picking a
                  // different file, which looks like the button is broken.
                  e.target.value = "";
                  if (file) uploadAndExtract(file);
                }}
              />
            </label>

            <button
              type="button"
              onClick={() => extractFromExisting()}
              disabled={extracting}
              className="rounded-lg px-3 py-2 text-sm text-[var(--text-secondary)] underline-offset-2 hover:underline disabled:opacity-50"
            >
              Fill from Current resume
            </button>
          </div>
        </div>

        {extractError && (
          <p className="mt-3 rounded border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700 dark:border-red-900 dark:bg-red-950 dark:text-red-400">
            {extractError}
          </p>
        )}
        {extractNote && (
          <p className="mt-3 rounded border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm text-emerald-800 dark:border-emerald-900 dark:bg-emerald-950 dark:text-emerald-400">
            {extractNote} Review the fields below, then press{" "}
            <strong>Save profile</strong>.
          </p>
        )}
        {!extractNote && !extractError && filledCount === 0 && (
          <p className="mt-3 text-sm text-[var(--text-muted)]">
            Add your details below, or import them from a resume.
          </p>
        )}
      </div>

      <ProfileResumes revision={resumeRevision} onCountChanged={setResumeCount} disabled={extracting} />
      <form onSubmit={handleSave} className="max-w-4xl space-y-5">
        <div className="grid gap-5 rounded-2xl border border-[var(--border-subtle)] bg-[var(--surface-card)] p-5 sm:grid-cols-2">
          <label className={labelCls}>
            Full name
            <input
              className={input}
              value={profile.full_name ?? ""}
              onChange={(e) => set("full_name", e.target.value)}
            />
          </label>
          <label className={labelCls}>
            Headline
            <span className={hint}>Your current or target title</span>
            <input
              className={input}
              placeholder="Data Engineer"
              value={profile.headline ?? ""}
              onChange={(e) => set("headline", e.target.value)}
            />
          </label>

          <label className={`${labelCls} sm:col-span-2`}>
            Skills
            <span className={hint}>Separate skills with commas.</span>
            <input
              className={input}
              placeholder="Python, SQL, RAG, MCP, AWS"
              value={profile.skills ?? ""}
              onChange={(e) => set("skills", e.target.value)}
            />
          </label>

          <label className={`${labelCls} sm:col-span-2`}>
            Target roles
            <span className={hint}>
              Roles you are interested in, separated by commas.
            </span>
            <input
              className={input}
              placeholder="Data Engineer, Analytics Engineer"
              value={profile.target_roles ?? ""}
              onChange={(e) => set("target_roles", e.target.value)}
            />
          </label>
        </div>

        <details className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--surface-card)] p-5">
          <summary className="cursor-pointer text-sm font-medium">
            Optional job preferences
          </summary>
          <div className="mt-5 grid gap-5 sm:grid-cols-2">
            <label className={labelCls}>
              Countries
              <span className={hint}>
                Saved preference: in for India, us for USA.
              </span>
              <input
                className={input}
                placeholder="in,us"
                value={profile.countries ?? ""}
                onChange={(e) => set("countries", e.target.value)}
              />
            </label>
            <label className={labelCls}>
              Preferred locations
              <input
                className={input}
                placeholder="Bangalore, Remote"
                value={profile.preferred_locations ?? ""}
                onChange={(e) => set("preferred_locations", e.target.value)}
              />
            </label>
            <label className={labelCls}>
              Seniority
              <select
                className={input}
                value={profile.seniority ?? ""}
                onChange={(e) => set("seniority", e.target.value)}
              >
                <option value="">Not set</option>
                <option value="junior">Junior</option>
                <option value="mid">Mid</option>
                <option value="senior">Senior</option>
              </select>
            </label>
            <label className={labelCls}>
              Minimum salary
              <input
                type="number"
                className={input}
                placeholder="100000"
                value={profile.min_salary ?? ""}
                onChange={(e) =>
                  set(
                    "min_salary",
                    e.target.value ? Number(e.target.value) : null,
                  )
                }
              />
            </label>
            <label className="flex items-center gap-2 text-sm text-[var(--text-secondary)] sm:col-span-2">
              <input
                type="checkbox"
                checked={profile.remote_only}
                onChange={(e) => set("remote_only", e.target.checked)}
              />
              Remote roles only
            </label>
          </div>
        </details>

        {/* The paste-your-resume-text box that used to live here is gone. It predated
            resume uploads and became actively harmful once they existed: it was a SECOND
            copy of the resume, editable here, while the real versions lived on the Resume
            page. Whichever one you edited, the other was silently stale — and the tailor
            agent reads the uploaded version, so text pasted here did nothing at all. */}

        {error && <p className="text-sm text-red-600">{error}</p>}

        <div className="flex items-center gap-3">
          <button type="submit" disabled={saving} className={button}>
            {saving ? "Saving…" : "Save profile"}
          </button>
          {saved && (
            <span className="text-sm text-green-700 dark:text-green-500">
              Saved
            </span>
          )}
        </div>
      </form>
      <MemoryNotes />
    </AppShell>
  );
}
