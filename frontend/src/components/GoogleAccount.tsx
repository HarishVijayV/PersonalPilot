"use client";
import { useEffect, useState } from "react";
import { request } from "@/lib/api";
import { secondary } from "./WorkspaceUI";
import { GoogleMark } from "./GoogleSignIn";

export default function GoogleAccount() {
  const [linked, setLinked] = useState<boolean | null>(null),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false);
  useEffect(() => {
    request<{ linked: boolean }>("/auth/google/identity")
      .then((value) => setLinked(value.linked))
      .catch((e) => setError(e.message));
  }, []);
  async function connect() {
    setBusy(true);
    setError("");
    try {
      const result = await request<{ authorization_url: string }>(
        "/auth/google/link",
        { method: "POST" },
      );
      window.location.assign(result.authorization_url);
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  }
  return (
    <section className="mb-6 flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-[var(--border-subtle)] bg-[var(--surface-card)] p-5">
      <div>
        <h2 className="flex items-center gap-2 text-sm font-semibold">
          <GoogleMark />
          Google sign-in
        </h2>
        <p className="mt-2 max-w-lg text-xs leading-5 text-[var(--text-secondary)]">
          {linked
            ? "Your Google account can sign you into this workspace."
            : "Link the Google account with your workspace email to sign in without a password."}{" "}
          Gmail and Drive permissions are connected separately.
        </p>
        {error && (
          <p role="alert" className="mt-2 text-xs text-red-500">
            {error}
          </p>
        )}
      </div>
      <button
        className={secondary}
        disabled={linked === null || linked || busy}
        onClick={() => void connect()}
      >
        {linked
          ? "Google sign-in enabled"
          : busy
            ? "Opening Google…"
            : "Enable Google sign-in"}
      </button>
    </section>
  );
}
