"use client";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import AuthLayout, { buttonClass } from "@/components/AuthLayout";
import { ApiError, request } from "@/lib/api";

export default function DesktopConnectPage() {
  const router = useRouter();
  const [ticket, setTicket] = useState("");
  const [email, setEmail] = useState("");
  const [error, setError] = useState("");
  const [approved, setApproved] = useState(false);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    const value =
      new URLSearchParams(window.location.search).get("ticket") || "";
    void Promise.resolve().then(async () => {
      if (!/^[A-Za-z0-9_-]{43}$/.test(value)) {
        setError("Start sign-in from the PersonalPilot desktop app.");
        return;
      }
      setTicket(value);
      try {
        await request(`/auth/desktop/request/${encodeURIComponent(value)}`);
        const user = await request<{ email: string }>("/auth/me");
        setEmail(user.email);
      } catch (e) {
        if (e instanceof ApiError && e.status === 401)
          router.replace(`/login?desktop_ticket=${encodeURIComponent(value)}`);
        else setError((e as Error).message);
      }
    });
  }, [router]);
  return (
    <AuthLayout
      title={approved ? "Desktop approved" : "Connect PersonalPilot desktop"}
      subtitle={
        approved
          ? "Open the app to finish your secure sign-in."
          : "Approve only if you just started sign-in from your installed app."
      }
      footer={<>This request expires after five minutes.</>}
    >
      {error ? (
        <p role="alert" className="text-sm text-red-600">
          {error}
        </p>
      ) : !email ? (
        <p role="status" className="text-sm">
          Checking your session…
        </p>
      ) : approved ? (
        <div className="space-y-4">
          <a
            className={buttonClass + " block text-center"}
            href={`personalpilot://auth?ticket=${encodeURIComponent(ticket)}`}
          >
            Open PersonalPilot
          </a>
          <p className="text-xs leading-6 text-[var(--text-secondary)]">
            If the browser does not open it, return to the desktop app and
            choose Account → Finish browser sign-in.
          </p>
        </div>
      ) : (
        <div className="space-y-4">
          <p className="break-all text-sm">
            Signed in as <strong>{email}</strong>
          </p>
          <button
            disabled={busy}
            className={buttonClass}
            onClick={async () => {
              setBusy(true);
              try {
                await request("/auth/desktop/authorize", {
                  method: "POST",
                  body: JSON.stringify({ ticket }),
                });
                setApproved(true);
              } catch (e) {
                setError((e as Error).message);
              } finally {
                setBusy(false);
              }
            }}
          >
            {busy ? "Approving…" : "Connect this account to desktop"}
          </button>
          <p className="text-xs leading-6 text-[var(--text-muted)]">
            The app receives its own session for the same account. Your password
            and tokens are not placed in the return link.
          </p>
        </div>
      )}
    </AuthLayout>
  );
}
