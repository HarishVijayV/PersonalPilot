"use client";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { usePathname, useRouter } from "next/navigation";
import Link from "next/link";
import { api, ApiError } from "@/lib/api";
import {
  getSessionSnapshot,
  getServerSessionSnapshot,
  subscribeSession,
} from "@/lib/session";
import NotificationBell from "./NotificationBell";
import ThemeToggle from "./ThemeToggle";
import Icon from "./Icon";
import { RESUME_WORKSPACE_ENABLED } from "@/lib/features";

const NAV = [
  { href: "/dashboard", label: "Dashboard", icon: "grid" },
  { href: "/copilot", label: "Assistant", icon: "chat" },
  { href: "/documents", label: "Documents", icon: "file" },
  ...(RESUME_WORKSPACE_ENABLED ? [{ href: "/resume", label: "Resume", icon: "user" }] : []),
  { href: "/jobs", label: "Job search", icon: "briefcase" },
  { href: "/applications", label: "Applications", icon: "tracker" },
];
const TOOLS = [
  { href: "/privacy", label: "Privacy lab", icon: "shield" },
  { href: "/logs", label: "Activity", icon: "clock" },
  { href: "/settings", label: "Integrations", icon: "settings" },
];

export default function AppShell({ children, onNavigate }: { children: React.ReactNode; onNavigate?: (href: string) => void }) {
  const router = useRouter(),
    pathname = usePathname();
  const isChat =
    pathname === "/copilot" ||
    pathname === "/privacy" ||
    (RESUME_WORKSPACE_ENABLED && pathname === "/resume");
  const { user, expired } = useSyncExternalStore(
    subscribeSession,
    getSessionSnapshot,
    getServerSessionSnapshot,
  );
  const [checking, setChecking] = useState(true),
    [unreachable, setUnreachable] = useState(false);
  const [collapsed, setCollapsed] = useState(false),
    [mobile, setMobile] = useState(false),
    [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    let cancelled = false,
      running = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    async function check(attempt = 0) {
      if (cancelled || running) return;
      running = true;
      try {
        await api.me();
        if (!cancelled) {
          setUnreachable(false);
          setChecking(false);
        }
      } catch (error) {
        if (cancelled) return;
        if (error instanceof ApiError && [401, 403].includes(error.status)) {
          router.replace("/login");
          return;
        }
        setUnreachable(true);
        if (attempt < 4)
          timer = setTimeout(
            () => {
              timer = undefined;
              void check(attempt + 1);
            },
            1000 * 2 ** attempt,
          );
        else setChecking(false);
      } finally {
        running = false;
      }
    }
    void check();
    const focus = () => {
      if (!timer) void check();
    };
    window.addEventListener("focus", focus);
    return () => {
      cancelled = true;
      clearTimeout(timer);
      window.removeEventListener("focus", focus);
    };
  }, [router]);
  useEffect(() => {
    if (expired && !user) router.replace("/login");
  }, [expired, user, router]);
  useEffect(() => {
    function key(event: KeyboardEvent) {
      if (event.key === "Escape") {
        setMobile(false);
        setMenuOpen(false);
      }
    }
    function outside(event: MouseEvent) {
      if (menuRef.current && !menuRef.current.contains(event.target as Node))
        setMenuOpen(false);
    }
    document.addEventListener("keydown", key);
    document.addEventListener("mousedown", outside);
    return () => {
      document.removeEventListener("keydown", key);
      document.removeEventListener("mousedown", outside);
    };
  }, []);
  if (checking && !user && !expired)
    return (
      <div className="grid min-h-screen place-items-center">
        <p className="text-sm text-[var(--text-muted)]">
          {unreachable
            ? "Reconnecting to your workspace…"
            : "Opening your workspace…"}
        </p>
      </div>
    );
  if (!user && unreachable)
    return (
      <div className="m-auto max-w-sm p-8">
        <h1 className="text-xl font-semibold">The workspace is unavailable</h1>
        <p className="my-4 text-sm text-[var(--text-secondary)]">
          We couldn’t verify your session because the server isn’t responding.
        </p>
        <button
          className="rounded-xl border px-4 py-2"
          onClick={() => window.location.reload()}
        >
          Try again
        </button>
      </div>
    );
  if (!user) return null;
  const current =
    [
      ...NAV,
      ...TOOLS,
      { href: "/profile", label: "Profile" },
      { href: "/technology", label: "Technology map" },
      { href: "/privacy/example", label: "Privacy flow example" },
    ].find((item) => item.href === pathname)?.label || "Workspace";
  function navItem(item: { href: string; label: string; icon: string }) {
    const active = pathname === item.href ||
      (item.href === "/privacy" && pathname.startsWith("/privacy/"));
    return (
      <Link
        key={item.href}
        href={item.href}
        onClick={(event) => { setMobile(false); if (!event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey) onNavigate?.(item.href); }}
        title={collapsed ? item.label : undefined}
        aria-current={active ? "page" : undefined}
        className={`flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm transition-colors ${active ? "bg-[var(--surface-sunken)] font-semibold text-[var(--text-primary)]" : "text-[var(--text-secondary)] hover:bg-[var(--surface-sunken)]"}`}
      >
        <Icon
          name={item.icon}
          className={active ? "shrink-0 text-[var(--accent)]" : "shrink-0"}
        />
        <span className={collapsed ? "lg:hidden" : ""}>{item.label}</span>
        {active && (
          <span
            className={`ml-auto h-1.5 w-1.5 rounded-full bg-[var(--accent)] ${collapsed ? "lg:hidden" : ""}`}
          />
        )}
      </Link>
    );
  }
  return (
    <div
      onClickCapture={(event) => {
        const anchor = (event.target as Element).closest("a");
        if (!anchor) return;
        const href = anchor.getAttribute("href") || "";
        if (/^https?:\/\//i.test(href) || href.startsWith("mailto:")) {
          anchor.setAttribute("target", "_blank"); anchor.setAttribute("rel", "noopener noreferrer");
        }
      }}
      className={`${isChat ? "h-dvh overflow-hidden" : "min-h-screen"} bg-[var(--surface-page)]`}
    >
      {mobile && (
        <button
          aria-label="Close navigation"
          onClick={() => setMobile(false)}
          className="fixed inset-0 z-30 bg-black/50 lg:hidden"
        />
      )}
      <aside
        aria-label="Workspace navigation"
        className={`fixed inset-y-0 left-0 z-40 flex w-60 flex-col border-r border-[var(--border-subtle)] bg-[var(--surface-sidebar)] p-3 transition-[width,transform] duration-200 ${mobile ? "visible translate-x-0" : "invisible -translate-x-full lg:visible lg:translate-x-0"} ${collapsed ? "lg:w-[76px]" : "lg:w-60"}`}
      >
        <Link
          href="/dashboard"
          className="mb-7 flex h-12 items-center gap-3 px-3 font-semibold tracking-tight"
        >
          <span className="grid h-8 w-8 shrink-0 place-items-center rounded-xl bg-[var(--accent)] text-[var(--accent-text)]">
            <Icon name="spark" size={19} />
          </span>
          <span className={collapsed ? "lg:hidden" : ""}>
            PersonalPilot
            <span className="mt-0.5 block text-[10px] font-normal tracking-wide text-[var(--text-muted)]">
              YOUR PRIVATE WORKSPACE
            </span>
          </span>
        </Link>
        <div className="flex-1 overflow-y-auto">
          <p
            className={`mb-2 px-3 text-[10px] font-semibold uppercase tracking-[.16em] text-[var(--text-muted)] ${collapsed ? "lg:invisible" : ""}`}
          >
            Workspace
          </p>
          <nav className="space-y-1">{NAV.map(navItem)}</nav>
          <p
            className={`mb-2 mt-7 px-3 text-[10px] font-semibold uppercase tracking-[.16em] text-[var(--text-muted)] ${collapsed ? "lg:invisible" : ""}`}
          >
            Tools & connections
          </p>
          <nav className="space-y-1">{TOOLS.map(navItem)}</nav>
        </div>
        <div className="mt-4 border-t border-[var(--border-subtle)] pt-3">
          <ThemeToggle compact={collapsed} />
          <Link
            href="/profile"
            className="mt-2 flex items-center gap-3 rounded-xl px-3 py-3 hover:bg-[var(--surface-sunken)]"
          >
            <span className="grid h-8 w-8 shrink-0 place-items-center rounded-full border border-[var(--border-strong)] text-xs font-semibold">
              {user.email[0]?.toUpperCase()}
            </span>
            <span className={`min-w-0 ${collapsed ? "lg:hidden" : ""}`}>
              <span className="block truncate text-xs font-medium">
                {user.email}
              </span>
              <span className="mt-1 block text-[10px] text-[var(--text-muted)]">
                {user.role === "superadmin"
                  ? "Workspace owner"
                  : "Personal account"}
              </span>
            </span>
          </Link>
        </div>
      </aside>
      <div
        className={`${isChat ? "flex h-full min-h-0 min-w-0 flex-col" : ""} transition-[margin] duration-200 ${collapsed ? "lg:ml-[76px]" : "lg:ml-60"}`}
      >
        <header className="sticky top-0 z-20 flex h-16 shrink-0 items-center justify-between border-b border-[var(--border-subtle)] bg-[var(--surface-page)]/95 px-5 backdrop-blur sm:px-8">
          <div className="flex items-center gap-4">
            <button
              type="button"
              aria-label="Toggle navigation"
              aria-expanded={mobile}
              onClick={() => setMobile((v) => !v)}
              className="rounded-lg p-1.5 text-[var(--text-secondary)] hover:bg-[var(--surface-sunken)] lg:hidden"
            >
              <Icon name="panel" />
            </button>
            <button
              type="button"
              aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
              aria-expanded={!collapsed}
              onClick={() => setCollapsed((v) => !v)}
              className="hidden rounded-lg p-1.5 text-[var(--text-secondary)] hover:bg-[var(--surface-sunken)] lg:block"
            >
              <Icon name="panel" />
            </button>
            <span className="h-5 w-px bg-[var(--border-subtle)]" />
            <span className="text-sm font-medium">{current}</span>
          </div>
          <div className="flex items-center gap-2">
            <Link
              href="/privacy"
              className="mr-2 hidden items-center gap-1.5 text-xs text-[var(--text-muted)] sm:flex"
            >
              <Icon name="shield" size={14} />
              Privacy controls
            </Link>
            <NotificationBell />
            <div className="relative" ref={menuRef}>
              <button
                aria-label="Account menu"
                aria-haspopup="menu"
                aria-expanded={menuOpen}
                onClick={() => setMenuOpen((v) => !v)}
                className="grid h-8 w-8 place-items-center rounded-full bg-[var(--surface-sunken)] text-xs font-semibold"
              >
                {user.email[0]?.toUpperCase()}
              </button>
              {menuOpen && (
                <div
                  role="menu"
                  className="absolute right-0 mt-3 w-60 rounded-2xl border border-[var(--border-subtle)] bg-[var(--surface-card)] p-2 shadow-xl"
                >
                  <p className="truncate px-3 py-2 text-xs text-[var(--text-muted)]">
                    {user.email}
                  </p>
                  {[
                    ["/profile", "Profile & preferences"],
                    ["/technology", "Technology map"],
                    ["/settings", "Connections & settings"],
                    ["/logs", "Activity & feedback"],
                  ].map(([href, label]) => (
                    <Link
                      key={href}
                      href={href}
                      onClick={(event) => { setMenuOpen(false); if (!event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey) onNavigate?.(href); }}
                      className="block rounded-lg px-3 py-2 text-sm hover:bg-[var(--surface-sunken)]"
                    >
                      {label}
                    </Link>
                  ))}
                  <button
                    className="mt-1 w-full rounded-lg border-t border-[var(--border-subtle)] px-3 py-2 text-left text-sm text-red-500"
                    onClick={async () => {
                      await api.logout().catch(() => {});
                      router.push("/login");
                    }}
                  >
                    Log out
                  </button>
                </div>
              )}
            </div>
          </div>
        </header>
        <main
          className={`mx-auto w-full max-w-[1440px] px-5 sm:px-8 ${isChat ? "flex min-h-0 flex-1 flex-col overflow-hidden py-4" : "py-8 lg:py-10"}`}
        >
          {children}
        </main>
      </div>
    </div>
  );
}
