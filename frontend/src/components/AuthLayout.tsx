import Link from "next/link";
import ThemeToggle from "./ThemeToggle";
import Icon from "./Icon";
import PrivacyHero from "./PrivacyHero";

export default function AuthLayout({
  title,
  subtitle,
  children,
  footer,
  enlargeContent = false,
}: {
  title: string;
  subtitle: string;
  children: React.ReactNode;
  footer: React.ReactNode;
  enlargeContent?: boolean;
}) {
  return (
    <div className="relative flex min-h-svh flex-col overflow-x-clip bg-[var(--surface-page)]">
      <header className="relative z-10 flex w-full shrink-0 items-center justify-between px-5 py-4 sm:px-7 lg:px-8">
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
      <main className="relative z-10 mx-auto grid w-full max-w-[1360px] flex-1 items-center gap-10 px-5 py-6 sm:px-7 md:grid-cols-[minmax(0,1.45fr)_minmax(320px,.9fr)] md:gap-12 md:py-4 lg:grid-cols-[minmax(0,1fr)_440px] lg:pl-[2px] lg:pr-1 xl:gap-16 xl:pr-5">
        <div className={`order-2 md:order-1 ${enlargeContent ? "origin-left scale-[1.05] 2xl:-translate-x-4" : ""}`}><PrivacyHero /></div>
        <div className={`order-1 mx-auto w-full max-w-[440px] md:order-2 md:ml-auto md:mr-0 md:border-l md:border-[var(--border-subtle)] md:pl-8 lg:pl-12 ${enlargeContent ? "origin-left scale-[1.05] 2xl:translate-x-2" : ""}`}><div className="py-3">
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
        <Link
          href="/setup"
          className="mt-4 text-[10px] text-[var(--text-muted)] underline underline-offset-4"
        >
          Workspace owner setup
        </Link>
        </div>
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
