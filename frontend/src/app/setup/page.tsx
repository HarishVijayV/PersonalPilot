"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import AuthLayout from "@/components/AuthLayout";
import { input, button, Notice } from "@/components/WorkspaceUI";
import { request } from "@/lib/api";

export default function SetupPage() {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [token, setToken] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [needed, setNeeded] = useState(true);
  useEffect(() => {
    request<{ needs_setup: boolean }>("/auth/setup-status")
      .then((r) => setNeeded(r.needs_setup))
      .catch((e) => setMessage(e.message));
  }, []);
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      await request("/auth/bootstrap", {
        method: "POST",
        body: JSON.stringify({ email, password, setup_token: token }),
      });
      router.push("/settings");
    } catch (e) {
      setMessage((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <AuthLayout
      title="Set up your workspace"
      subtitle="One-time owner setup. Normal accounts are created on the signup page."
      footer={
        <Link href="/login" className="underline">
          Already set up? Sign in
        </Link>
      }
    >
      {message && <Notice>{message}</Notice>}
      {!needed ? (
        <p>The owner account already exists. Sign in to continue.</p>
      ) : (
        <form onSubmit={submit} className="space-y-4">
          <label className="block text-sm">
            Email
            <input
              required
              type="email"
              className={input}
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />
          </label>
          <label className="block text-sm">
            Password
            <input
              required
              minLength={8}
              type="password"
              autoComplete="current-password"
              className={input}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
          </label>
          <label className="block text-sm">
            Owner setup token
            <input
              required
              type="password"
              className={input}
              value={token}
              onChange={(e) => setToken(e.target.value)}
            />
          </label>
          <p className="text-xs text-[var(--text-muted)]">
            Already signed up? Use that account’s email and current password.
            For a new owner account, choose at least 12 characters. Find your
            private setup token in deployment/OWNER_SETUP.private.txt.
          </p>
          <button disabled={busy} className={button}>
            {busy ? "Setting up…" : "Set up owner access"}
          </button>
        </form>
      )}
    </AuthLayout>
  );
}
