"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import ThemeToggle from "./ThemeToggle";
import Icon from "./Icon";
import PrivacyHero from "./PrivacyHero";

export default function AuthFrame({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const landing = pathname === "/";
  const enlarged = pathname === "/login" || pathname === "/signup";

  return (
    <div className="auth-frame relative flex min-h-svh flex-col overflow-x-clip bg-[var(--surface-page)]" data-landing={landing}>
      <header className="relative z-10 flex w-full shrink-0 items-center justify-between gap-3 px-5 py-4 sm:px-7 lg:px-8">
        <Link href="/" className="flex items-center gap-2.5 font-semibold tracking-tight">
          <span className="rounded-xl bg-[var(--accent)] p-2 text-[var(--accent-text)]"><Icon name="spark" size={19} /></span>
          PersonalPilot
        </Link>
        <div className="flex items-center gap-3 sm:gap-5">
          {landing && <nav aria-label="Account"><Link href="/login" className="rounded-lg px-2 py-2 text-sm font-medium hover:text-[var(--accent)]">Sign in <span aria-hidden="true">↗</span></Link></nav>}
          <ThemeToggle compact />
        </div>
      </header>
      <main className="auth-grid relative z-10 mx-auto grid w-full max-w-[1360px] flex-1 items-center gap-y-8 px-5 py-6 sm:px-7 md:py-4 lg:pl-[2px] lg:pr-1 xl:pr-5">
        <div className={`auth-diagram order-2 mx-auto w-full min-w-0 md:order-1 ${enlarged ? "origin-left scale-[1.05] 2xl:-translate-x-4" : ""}`}>
          <PrivacyHero />
          {landing && <div className="mt-5 flex flex-wrap items-center gap-3 pb-4">
            <Link href="/signup" className="rounded-xl bg-[var(--accent)] px-5 py-3 text-sm font-medium text-[var(--accent-text)] transition hover:bg-[var(--accent-hover)]">Create account <span aria-hidden="true">→</span></Link>
            <Link href="/login" className="rounded-xl border border-[var(--border-strong)] px-5 py-3 text-sm font-medium transition hover:bg-[var(--surface-sunken)]">Sign in</Link>
          </div>}
        </div>
        <div inert={landing} aria-hidden={landing || undefined} className={`auth-form order-1 mx-auto w-full min-w-0 max-w-[440px] md:order-2 md:ml-auto md:mr-0 md:border-l md:border-[var(--border-subtle)] md:pl-8 lg:pl-12 ${enlarged ? "origin-left scale-[1.05] 2xl:translate-x-2" : ""}`}>
          {children}
        </div>
      </main>
      <style jsx>{`
        .auth-grid { grid-template-columns: minmax(0, 1fr); }
        .auth-diagram { max-width: 900px; transition: scale .55s ease, translate .55s ease; }
        .auth-form { animation: auth-reveal .45s ease both; }
        [data-landing="true"] .auth-form { display: none; }
        @keyframes auth-reveal { from { opacity: 0; translate: 16px 0; } to { opacity: 1; translate: 0 0; } }
        @media (min-width: 768px) {
          .auth-grid { grid-template-columns: minmax(0, 1.45fr) minmax(320px, .9fr); column-gap: 48px; transition: grid-template-columns .55s ease, column-gap .55s ease; }
          [data-landing="true"] .auth-grid { grid-template-columns: minmax(0, 1fr) minmax(0, 0fr); column-gap: 0; }
          [data-landing="true"] .auth-form { display: block; opacity: 0; overflow: hidden; padding: 0; border: 0; }
        }
        @media (min-width: 1024px) {
          .auth-grid { grid-template-columns: minmax(0, 1fr) minmax(0, 440px); }
          [data-landing="true"] .auth-grid { grid-template-columns: minmax(0, 1fr) minmax(0, 0px); }
        }
        @media (min-width: 1280px) { .auth-grid { column-gap: 64px; } }
        @media (prefers-reduced-motion: reduce) {
          .auth-grid, .auth-diagram { transition: none; }
          .auth-form { animation: none; }
        }
      `}</style>
    </div>
  );
}
