"use client";
import { useEffect, useState } from "react";
import { request } from "@/lib/api";
import { useDesktopTicket } from "@/lib/desktop";

export function GoogleMark() {
  return (
    <svg aria-hidden="true" width="18" height="18" viewBox="0 0 48 48">
      <path
        fill="#4285F4"
        d="M43.6 24.5c0-1.5-.1-3-.4-4.5H24v8.5h11a9.4 9.4 0 0 1-4.1 6.2v5h6.7c3.9-3.6 6-8.9 6-15.2Z"
      />
      <path
        fill="#34A853"
        d="M24 44c5.5 0 10.1-1.8 13.5-4.9l-6.7-5c-1.8 1.2-4.1 2-6.8 2-5.3 0-9.8-3.6-11.4-8.5H5.7v5.2A20.4 20.4 0 0 0 24 44Z"
      />
      <path
        fill="#FBBC05"
        d="M12.6 27.6a12.5 12.5 0 0 1 0-7.2v-5.2H5.7a20 20 0 0 0 0 17.6Z"
      />
      <path
        fill="#EA4335"
        d="M24 11.9c3 0 5.6 1 7.7 3l5.8-5.8A19.5 19.5 0 0 0 24 4 20.4 20.4 0 0 0 5.7 15.2l6.9 5.2C14.2 15.5 18.7 12 24 12Z"
      />
    </svg>
  );
}
const messages: Record<string, string> = {
  link_required:
    "This email already has an account. Enter its password once below to continue linking Google. Your existing data stays with your account.",
  email_mismatch:
    "Choose the Google account with the same email as your workspace account.",
  link_conflict:
    "That Google account is already linked. Use your existing sign-in method.",
  expired: "The Google sign-in expired. Try again.",
  state:
    "This sign-in could not be matched to your browser. Try again in the same tab.",
  exchange: "Google sign-in could not finish. Please try again.",
  closed:
    "Registration is currently closed. Existing linked accounts can still sign in.",
  disabled: "This account is disabled. Contact the workspace owner.",
  cancelled: "Google sign-in was cancelled.",
};
export default function GoogleSignIn() {
  const desktopTicket = useDesktopTicket();
  const [configured, setConfigured] = useState<boolean | null>(null),
    [message, setMessage] = useState("");
  useEffect(() => {
    request<{ configured: boolean }>("/auth/google/signin-status")
      .then((value) => setConfigured(value.configured))
      .catch(() => setConfigured(false));
    void Promise.resolve().then(() => {
      const code = new URLSearchParams(window.location.search).get("google");
      if (code)
        setMessage(
          messages[code] ||
            "Google sign-in could not finish. Please try again.",
        );
    });
  }, []);
  return (
    <>
      <form
        action="/api/auth/google/signin"
        method="get"
        onSubmit={(event) => {
          if (window.personalPilotDesktop) {
            event.preventDefault();
            void window.personalPilotDesktop
              .signIn()
              .then(() =>
                setMessage(
                  "Finish sign-in in your browser, then return to PersonalPilot.",
                ),
              )
              .catch(() =>
                setMessage("Could not open browser sign-in. Try again."),
              );
          }
        }}
      >
        {desktopTicket && (
          <input type="hidden" name="desktop_ticket" value={desktopTicket} />
        )}
        <button
          type="submit"
          disabled={!configured}
          className="flex w-full items-center justify-center gap-3 rounded-xl border border-[var(--border-strong)] bg-[var(--surface-card)] px-4 py-3 text-sm font-medium transition hover:bg-[var(--surface-sunken)] disabled:opacity-40"
        >
          <GoogleMark />
          {configured === null
            ? "Checking Google sign-in…"
            : "Continue with Google"}
        </button>
      </form>
      {configured === false && (
        <p className="mt-2 text-xs text-[var(--text-muted)]">
          Google sign-in is unavailable. Use email below.
        </p>
      )}
      {message && (
        <p
          role="status"
          className="mt-3 rounded-xl border border-amber-500/30 bg-amber-500/5 p-3 text-xs leading-5"
        >
          {message}
        </p>
      )}
      <div className="my-6 flex items-center gap-4">
        <span className="h-px flex-1 bg-[var(--border-subtle)]" />
        <span className="text-[10px] text-[var(--text-muted)]">
          or use your email
        </span>
        <span className="h-px flex-1 bg-[var(--border-subtle)]" />
      </div>
    </>
  );
}
