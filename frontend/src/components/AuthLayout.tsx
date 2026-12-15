import Link from "next/link";
import ThemeToggle from "./ThemeToggle";
import Icon from "./Icon";
import { DESKTOP_DOWNLOAD_URL } from "@/lib/site";

export default function AuthLayout({
  title,
  subtitle,
  children,
  footer,
  desktopDownload = false,
}: {
  title: string;
  subtitle: string;
  children: React.ReactNode;
  footer: React.ReactNode;
  desktopDownload?: boolean;
}) {
  return (
    <div className="auth-backdrop relative flex min-h-screen flex-col bg-[var(--surface-page)]">
      <header className="relative z-10 flex items-center justify-between px-6 py-5 sm:px-10">
        <Link
          href="/"
          className="flex items-center gap-2.5 font-semibold tracking-tight"
        >
          <span className="rounded-xl bg-[var(--accent)] p-2 text-[var(--accent-text)]">
            <Icon name="spark" size={19} />
          </span>
          PersonalPilot
        </Link>
        <ThemeToggle compact />
      </header>
      <main className="relative z-10 flex flex-1 flex-col items-center justify-center px-5 py-10">
        <div className="mb-7 text-center">
          <p className="text-xs font-medium uppercase tracking-[.18em] text-[var(--text-muted)]">
            A little clarity. Your next step.
          </p>
          <p className="mt-3 text-sm text-[var(--text-secondary)]">
            Your knowledge and career, in one place.
          </p>
        </div>
        <div className="w-full max-w-[420px] rounded-3xl border border-[var(--border-subtle)] bg-[var(--surface-card)] p-7 shadow-[0_12px_70px_-45px_rgba(0,0,0,.4)] sm:p-8">
          <h1 className="text-xl font-semibold tracking-tight">{title}</h1>
          <p className="mt-2 text-sm leading-6 text-[var(--text-secondary)]">
            {subtitle}
          </p>
          <div className="mt-6">{children}</div>
          <p className="mt-6 text-center text-xs text-[var(--text-muted)]">
            {footer}
          </p>
        </div>
        <p className="mt-6 flex items-center gap-2 text-[11px] text-[var(--text-muted)]">
          <Icon name="shield" size={13} />
          Your workspace. You approve the next step.
        </p>
        {desktopDownload && (
          <a
            href={DESKTOP_DOWNLOAD_URL}
            title="Windows desktop preview · unsigned installer"
            className="mt-5 flex items-center gap-2 rounded-xl border border-[var(--border-subtle)] px-4 py-2.5 text-xs text-[var(--text-secondary)] hover:bg-[var(--surface-sunken)]"
          >
            <Icon name="download" size={15} />
            Download for Windows · Preview
          </a>
        )}
        <Link
          href="/setup"
          className="mt-4 text-[10px] text-[var(--text-muted)] underline underline-offset-4"
        >
          Workspace owner setup
        </Link>
      </main>
    </div>
  );
}
export const fieldClass =
  "w-full rounded-xl border border-[var(--border-strong)] bg-[var(--surface-page)] px-3.5 py-2.5 text-sm text-[var(--text-primary)] outline-none transition placeholder:text-[var(--text-muted)] focus:border-[var(--accent)]";
export const labelClass =
  "mb-1.5 block text-xs font-medium text-[var(--text-secondary)]";
export const buttonClass =
  "w-full rounded-xl bg-[var(--accent)] px-4 py-2.5 text-sm font-medium text-[var(--accent-text)] transition hover:bg-[var(--accent-hover)] disabled:cursor-not-allowed disabled:opacity-50";
