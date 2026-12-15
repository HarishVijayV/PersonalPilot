"use client";
import { useCallback, useEffect, useState } from "react";
import AppShell from "@/components/AppShell";
import ActionReview, { Proposal } from "@/components/ActionReview";
import { Notice, secondary } from "@/components/WorkspaceUI";
import { api, AppNotification, request } from "@/lib/api";
interface Event {
  id: string;
  title: string;
  start: string | null;
  url: string | null;
}
export default function NotificationsPage() {
  const [items, setItems] = useState<AppNotification[]>([]),
    [actions, setActions] = useState<Proposal[]>([]),
    [events, setEvents] = useState<Event[]>([]),
    [message, setMessage] = useState("");
  const load = useCallback(async () => {
    const results = await Promise.allSettled([
      api.listNotifications(),
      request<Proposal[]>("/actions"),
      request<{ events: Event[] }>("/calendar/events"),
    ]);
    if (results[0].status === "fulfilled") setItems(results[0].value);
    else setMessage(results[0].reason.message);
    if (results[1].status === "fulfilled") setActions(results[1].value);
    if (results[2].status === "fulfilled") setEvents(results[2].value.events);
  }, []);
  useEffect(() => {
    void Promise.resolve().then(load);
    const focus = () => void load();
    window.addEventListener("focus", focus);
    const timer = setInterval(() => {
      if (document.visibilityState === "visible") void load();
    }, 60000);
    return () => {
      window.removeEventListener("focus", focus);
      clearInterval(timer);
    };
  }, [load]);
  return (
    <AppShell>
      <div className="mb-6 flex items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold">Notifications</h1>
          <p className="mt-2 text-xs text-[var(--text-secondary)]">
            Reminders, updates and actions waiting for review.
          </p>
        </div>
        <button
          className={secondary}
          onClick={() =>
            void api
              .markAllRead()
              .then(load)
              .catch((e) => setMessage(e.message))
          }
        >
          Mark all read
        </button>
      </div>
      {message && <Notice>{message}</Notice>}
      {actions
        .filter(
          (item) =>
            item.status === "pending" ||
            item.status === "needs_review" ||
            item.status === "executing",
        )
        .map((item) => (
          <ActionReview key={item.id} id={item.id} />
        ))}
      {!!events.length && (
        <section className="mb-6 rounded-2xl border border-[var(--border-subtle)] bg-[var(--surface-card)] p-5">
          <h2 className="mb-3 text-sm font-semibold">
            Upcoming · PersonalPilot calendar
          </h2>
          {events.map((event) => (
            <div
              key={event.id}
              className="flex flex-wrap justify-between gap-2 border-t border-[var(--border-subtle)] py-3 text-xs"
            >
              <span>{event.title}</span>
              <span className="text-[var(--text-muted)]">
                {event.start && new Date(event.start).toLocaleString()}
                {event.url && (
                  <a
                    className="ml-3 underline"
                    href={event.url}
                    target="_blank"
                    rel="noreferrer"
                  >
                    Open ↗
                  </a>
                )}
              </span>
            </div>
          ))}
        </section>
      )}
      <div className="divide-y divide-[var(--border-subtle)] rounded-2xl border border-[var(--border-subtle)] bg-[var(--surface-card)] px-5">
        {items.map((item) => (
          <article key={item.id} className="flex items-start gap-3 py-4">
            <span
              className={`mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full ${item.read ? "bg-transparent" : "bg-[var(--accent)]"}`}
            />
            <div>
              <h2 className="text-sm font-medium">{item.title}</h2>
              {item.body && (
                <p className="mt-1 text-xs leading-6 text-[var(--text-secondary)]">
                  {item.body}
                </p>
              )}
              <p className="mt-2 text-[10px] text-[var(--text-muted)]">
                {new Date(item.created_at).toLocaleString()}
              </p>
              {item.link && /^(https:\/\/|\/(?!\/))/.test(item.link) && (
                <a
                  href={item.link}
                  className="mt-2 inline-block text-xs text-[var(--accent)] underline"
                  onClick={() => void api.markRead(item.id)}
                >
                  Open details ↗
                </a>
              )}
            </div>
          </article>
        ))}
        {!items.length && (
          <p className="py-10 text-center text-sm text-[var(--text-muted)]">
            You’re all caught up.
          </p>
        )}
      </div>
      <p className="mt-5 text-xs leading-6 text-[var(--text-muted)]">
        This page refreshes while open. Google Calendar delivers configured
        reminders when PersonalPilot is closed.
      </p>
    </AppShell>
  );
}
