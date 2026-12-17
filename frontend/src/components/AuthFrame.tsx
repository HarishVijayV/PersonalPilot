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
    <div className="auth-frame relative flex min-h-svh flex-col overflow-x-clip bg-[var(--surface-page)]" data-landing={landing} data-enlarged={enlarged}>
      <header className="relative z-10 flex w-full shrink-0 flex-wrap items-center justify-between gap-x-3 gap-y-2 px-5 py-4 sm:px-7 lg:px-8">
        <Link href="/" className="mr-auto flex items-center gap-2.5 font-semibold tracking-tight">
          <span className="rounded-xl bg-[var(--accent)] p-2 text-[var(--accent-text)]"><Icon name="spark" size={19} /></span>
          PersonalPilot
        </Link>
        <ThemeToggle compact />
        <nav aria-label="Account" inert={!landing} aria-hidden={!landing || undefined} className="auth-account flex w-full items-center justify-end gap-2 sm:w-auto sm:gap-3">
          <Link href="/login" className="whitespace-nowrap rounded-xl px-4 py-2.5 text-sm font-medium transition hover:bg-[var(--surface-sunken)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent)]">Sign in</Link>
          <Link href="/signup" className="whitespace-nowrap rounded-xl bg-[var(--accent)] px-4 py-2.5 text-sm font-medium text-[var(--accent-text)] transition hover:bg-[var(--accent-hover)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent)]">Create account</Link>
        </nav>
      </header>
      <main className="auth-grid relative z-10 mx-auto grid w-full max-w-[1360px] flex-1 items-center gap-y-8 px-5 py-6 sm:px-7 md:py-4 lg:pl-[2px] lg:pr-1 xl:pr-5">
        <div className="auth-diagram order-2 mx-auto w-full min-w-0 lg:order-1">
          <PrivacyHero />
        </div>
        <div inert={landing} aria-hidden={landing || undefined} className="auth-form-slot relative order-1 w-full min-w-0 lg:order-2 lg:self-stretch">
          <div className="auth-form mx-auto w-full max-w-[440px] lg:ml-auto lg:mr-0 lg:border-l lg:border-[var(--border-subtle)] lg:pl-12">{children}</div>
        </div>
      </main>
      <style jsx>{`
        .auth-grid { grid-template-columns: minmax(0, 1fr); }
        .auth-diagram { max-width: 900px; }
        .auth-account { visibility: hidden; opacity: 0; transition: opacity .18s ease, visibility .18s; }
        [data-landing="true"] .auth-account { visibility: visible; opacity: 1; }
        [data-landing="true"] .auth-form-slot { display: none; }
        [data-landing="false"] .auth-form { animation: auth-reveal .3s ease both; }
        @keyframes auth-reveal { from { opacity: 0; transform: translateY(8px); } to { opacity: 1; transform: translateY(0); } }
        @media (min-width: 1024px) {
          /* Keep both columns and the diagram's text width fixed. Only transforms
             animate, so the form cannot squeeze, rewrap or move the whole row. */
          .auth-grid { --auth-gap: 48px; grid-template-columns: minmax(0, 1fr) minmax(0, 440px); column-gap: var(--auth-gap); }
          .auth-diagram { transform-origin: center; transition: transform .5s cubic-bezier(.22, 1, .36, 1); }
          [data-enlarged="true"] .auth-diagram { transform: translateX(2.5%) scale(1.05); }
          [data-landing="true"] .auth-diagram { transform: translateX(calc((440px + var(--auth-gap)) / 2)) scale(1.12); }
          .auth-form-slot, [data-landing="true"] .auth-form-slot { display: block; }
          .auth-form, [data-landing="false"] .auth-form { position: absolute; top: 50%; animation: none; transform: translateY(-50%); opacity: 1; transition: opacity .28s ease .12s, transform .5s cubic-bezier(.22, 1, .36, 1); }
          [data-enlarged="true"] .auth-form { transform: translate(2.5%, -50%) scale(1.05); }
          [data-landing="true"] .auth-form { opacity: 0; transform: translate(24px, -50%) scale(1.05); pointer-events: none; transition-delay: 0s; }
        }
        @media (min-width: 1280px) { .auth-grid { --auth-gap: 64px; } }
        @media (min-width: 1536px) {
          [data-enlarged="true"] .auth-diagram { transform: translateX(calc(2.5% - 16px)) scale(1.05); }
          [data-enlarged="true"] .auth-form { transform: translate(calc(2.5% + 8px), -50%) scale(1.05); }
        }
        @media (prefers-reduced-motion: reduce) {
          .auth-frame .auth-account, .auth-frame .auth-diagram, .auth-frame .auth-form { transition: none; animation: none; }
        }
      `}</style>
    </div>
  );
}
