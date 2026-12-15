"use client";
import { useRef, useState } from "react";
import Image from "next/image";
import AppShell from "@/components/AppShell";
import Icon from "@/components/Icon";
import ServiceLogo from "@/components/ServiceLogo";
import { technologies, technologyGroups, Technology } from "@/lib/technology";

function Mark({ item, size = 30 }: { item: Technology; size?: number }) {
  if (item.service) return <ServiceLogo service={item.service} size={size} />;
  if (item.logo)
    return (
      <Image
        src={`/technology/${item.logo}.svg`}
        alt={`${item.name} logo`}
        width={size}
        height={size}
        unoptimized
        className={`object-contain ${["nextdotjs", "vercel", "modelcontextprotocol"].includes(item.logo) ? "dark:invert" : ""}`}
      />
    );
  return (
    <span
      aria-hidden
      className="grid h-9 min-w-9 place-items-center rounded-xl bg-teal-500/10 px-1 text-[11px] font-semibold text-[var(--accent)]"
    >
      {item.badge}
    </span>
  );
}
export default function TechnologyPage() {
  const [group, setGroup] = useState("all"),
    [selected, setSelected] = useState(technologies[0]);
  const detail = useRef<HTMLElement>(null);
  function choose(item: Technology) {
    setSelected(item);
    detail.current?.focus({ preventScroll: true });
    detail.current?.scrollIntoView({
      block: "nearest",
      behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches
        ? "instant"
        : "smooth",
    });
  }
  return (
    <AppShell>
      <div className="mb-7 flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold">Technology map</h1>
          <p className="mt-2 text-sm text-[var(--text-secondary)]">
            Where each part runs, and what it does. Select a logo to explore.
          </p>
        </div>
        <a
          href="https://github.com/HarishVijayV/PersonalPilot/blob/main/docs/BUILD_AND_INTERVIEW_GUIDE.md"
          target="_blank"
          rel="noreferrer"
          className="text-xs text-[var(--accent)] underline underline-offset-4"
        >
          Architecture guide ↗
        </a>
      </div>
      <div className="mb-8 grid items-center gap-6 lg:grid-cols-[minmax(0,1fr)_390px]">
        <section
          ref={detail}
          tabIndex={-1}
          aria-label="Selected technology"
          className="min-w-0 rounded-2xl border border-[var(--border-subtle)] bg-[var(--surface-card)] p-6"
        >
          <div className="mb-4 flex items-center gap-3">
            <Mark item={selected} size={34} />
            <div>
              <p className="text-[10px] uppercase tracking-wider text-[var(--text-muted)]">
                {technologyGroups.find((g) => g.id === selected.group)?.name}
              </p>
              <h2 className="mt-1 text-lg font-semibold">{selected.name}</h2>
            </div>
          </div>
          <p className="text-sm font-medium">{selected.role}</p>
          <p className="mt-3 text-sm leading-7 text-[var(--text-secondary)]">
            {selected.detail}
          </p>
          <dl className="mt-5 space-y-3 border-t border-[var(--border-subtle)] pt-4 text-xs">
            <div>
              <dt className="text-[var(--text-muted)]">Runs in</dt>
              <dd className="mt-1">{selected.runs}</dd>
            </div>
            <div>
              <dt className="text-[var(--text-muted)]">Code</dt>
              <dd className="mt-1 break-words font-mono text-[11px] [overflow-wrap:anywhere]">
                {selected.code}
              </dd>
            </div>
          </dl>
        </section>
        <div
          className="relative mx-auto h-[310px] w-full max-w-[390px]"
          aria-label="Technology categories"
        >
          <svg
            viewBox="0 0 390 310"
            className="absolute inset-0 h-full w-full text-[var(--accent)]"
            fill="none"
            aria-hidden
          >
            <circle
              cx="195"
              cy="155"
              r="105"
              stroke="currentColor"
              opacity=".2"
            />
            <ellipse
              cx="195"
              cy="155"
              rx="49"
              ry="105"
              stroke="currentColor"
              opacity=".15"
            />
            <ellipse
              cx="195"
              cy="155"
              rx="105"
              ry="42"
              stroke="currentColor"
              opacity=".15"
            />
            <path
              d="M90 155h210M195 50v210"
              stroke="currentColor"
              opacity=".12"
            />
            <circle
              cx="195"
              cy="155"
              r="135"
              stroke="currentColor"
              strokeDasharray="3 7"
              opacity=".18"
            />
          </svg>
          <div className="absolute left-1/2 top-1/2 grid h-20 w-20 -translate-x-1/2 -translate-y-1/2 place-content-center rounded-full border border-[var(--border-subtle)] bg-[var(--surface-card)] text-center shadow-sm">
            <Icon
              name="spark"
              size={22}
              className="mx-auto text-[var(--accent)]"
            />
            <span className="mt-1 text-[9px] font-medium">PersonalPilot</span>
          </div>
          {technologyGroups.map((item) => (
            <button
              key={item.id}
              style={{ left: `${item.x}%`, top: `${item.y}%` }}
              onClick={() => setGroup(group === item.id ? "all" : item.id)}
              aria-pressed={group === item.id}
              className={`absolute flex w-[88px] -translate-x-1/2 -translate-y-1/2 flex-col items-center gap-1 rounded-xl border px-2 py-2.5 text-[10px] transition ${group === item.id ? "border-[var(--accent)] bg-[var(--accent)] text-[var(--accent-text)]" : "border-[var(--border-subtle)] bg-[var(--surface-card)] text-[var(--text-secondary)] hover:border-[var(--accent)]"}`}
            >
              <Icon name={item.icon} size={17} />
              {item.name}
            </button>
          ))}
        </div>
      </div>
      <div className="mb-5 flex flex-wrap items-center gap-3">
        <button
          aria-pressed={group === "all"}
          onClick={() => setGroup("all")}
          className={`rounded-full border px-3 py-1.5 text-xs ${group === "all" ? "border-[var(--accent)] text-[var(--accent)]" : "border-[var(--border-subtle)] text-[var(--text-secondary)]"}`}
        >
          All technologies
        </button>
        <span className="text-xs text-[var(--text-muted)]">
          {group === "all"
            ? technologies.length
            : technologies.filter((item) => item.group === group).length}{" "}
          components · logos open details
        </span>
      </div>
      <div className="grid gap-5 xl:grid-cols-2">
        {technologyGroups
          .filter((item) => group === "all" || item.id === group)
          .map((category) => (
            <section
              key={category.id}
              className="min-w-0 rounded-2xl border border-[var(--border-subtle)] bg-[var(--surface-card)] p-4 sm:p-5"
            >
              <h2 className="mb-4 flex items-center gap-2 text-sm font-semibold">
                <Icon
                  name={category.icon}
                  size={17}
                  className="text-[var(--accent)]"
                />
                {category.name}
              </h2>
              <div className="grid grid-cols-3 gap-2 sm:grid-cols-4">
                {technologies
                  .filter((item) => item.group === category.id)
                  .map((item) => (
                    <button
                      key={item.id}
                      onClick={() => choose(item)}
                      aria-pressed={selected.id === item.id}
                      className={`flex min-h-24 min-w-0 flex-col items-center justify-center gap-2 rounded-xl border px-2 py-3 text-center transition ${selected.id === item.id ? "border-[var(--accent)] bg-teal-500/5" : "border-transparent hover:border-[var(--border-subtle)] hover:bg-[var(--surface-sunken)]"}`}
                    >
                      <Mark item={item} />
                      <span className="text-[11px] leading-4">{item.name}</span>
                    </button>
                  ))}
              </div>
            </section>
          ))}
      </div>
      <p className="mt-6 text-xs leading-6 text-[var(--text-muted)]">
        Three cloud compute components: website, FastAPI and masker. The desktop
        app is another client of the same backend. Connections require user
        grants; free tiers and model credits have limits.
      </p>
    </AppShell>
  );
}
