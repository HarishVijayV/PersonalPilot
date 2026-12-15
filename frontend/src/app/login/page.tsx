"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import AuthLayout, {
  buttonClass,
  fieldClass,
  labelClass,
} from "@/components/AuthLayout";
import { api, ApiError, request } from "@/lib/api";
import GoogleSignIn from "@/components/GoogleSignIn";
import { useDesktopTicket } from "@/lib/desktop";

export default function LoginPage() {
  const router = useRouter();
  const desktopTicket = useDesktopTicket();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      await api.login(email, password);
      if (
        new URLSearchParams(window.location.search).get("google") ===
        "link_required"
      ) {
        const result = await request<{ authorization_url: string }>(
          "/auth/google/link" +
            (desktopTicket
              ? `?desktop_ticket=${encodeURIComponent(desktopTicket)}`
              : ""),
          { method: "POST" },
        );
        window.location.assign(result.authorization_url);
        return;
      }
      router.push(
        desktopTicket
          ? `/desktop/connect?ticket=${encodeURIComponent(desktopTicket)}`
          : "/dashboard",
      );
    } catch (err) {
      // The backend deliberately returns the SAME message for "no such user" and "wrong
      // password". Distinguishing them would let anyone
      // enumerate which emails have accounts.
      setError(err instanceof ApiError ? err.message : "Something went wrong");
    } finally {
      setLoading(false);
    }
  }

  return (
    <AuthLayout
      title="Welcome back"
      desktopDownload
      subtitle="Sign in to your PersonalPilot account."
      footer={
        <>
          Don&apos;t have an account?{" "}
          <Link
            href={
              desktopTicket
                ? `/signup?desktop_ticket=${encodeURIComponent(desktopTicket)}`
                : "/signup"
            }
            className="font-medium text-[var(--text-primary)] underline"
          >
            Sign up
          </Link>
        </>
      }
    >
      <GoogleSignIn />
      <form onSubmit={handleSubmit} className="space-y-4">
        <div>
          <label htmlFor="email" className={labelClass}>
            Email
          </label>
          <input
            id="email"
            type="email"
            required
            autoComplete="email"
            placeholder="you@example.com"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            className={fieldClass}
          />
        </div>

        <div>
          <label htmlFor="password" className={labelClass}>
            Password
          </label>
          <input
            id="password"
            type="password"
            required
            autoComplete="current-password"
            placeholder="••••••••"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            className={fieldClass}
          />
        </div>

        {error && (
          <div
            role="alert"
            className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700 dark:border-red-900 dark:bg-red-950 dark:text-red-300"
          >
            {error}
          </div>
        )}

        <button type="submit" disabled={loading} className={buttonClass}>
          {loading ? "Signing in…" : "Sign in"}
        </button>
      </form>
    </AuthLayout>
  );
}
