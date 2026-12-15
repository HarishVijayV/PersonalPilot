"use client";
import { useSyncExternalStore } from "react";
import Icon from "./Icon";

function subscribe(callback: () => void) {
  const media = window.matchMedia("(prefers-color-scheme: dark)");
  function systemChange() {
    try {
      if (localStorage.getItem("careerlens:theme")) return;
    } catch {}
    applyTheme(media.matches ? "dark" : "light");
    callback();
  }
  window.addEventListener("careerlens:theme", callback);
  media.addEventListener("change", systemChange);
  return () => {
    window.removeEventListener("careerlens:theme", callback);
    media.removeEventListener("change", systemChange);
  };
}
function applyTheme(value: string) {
  document.documentElement.dataset.theme = value;
  document.documentElement.classList.toggle("dark", value === "dark");
  document.documentElement.style.colorScheme = value;
}
export default function ThemeToggle({
  compact = false,
}: {
  compact?: boolean;
}) {
  const theme = useSyncExternalStore(
    subscribe,
    () => document.documentElement.dataset.theme || "light",
    () => "light",
  );
  const next = theme === "dark" ? "light" : "dark";
  return (
    <button
      type="button"
      aria-label={`Switch to ${next} mode`}
      title={`Switch to ${next} mode`}
      className="flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm text-[var(--text-secondary)] hover:bg-[var(--surface-sunken)]"
      onClick={() => {
        try {
          localStorage.setItem("careerlens:theme", next);
        } catch {}
        applyTheme(next);
        window.dispatchEvent(new Event("careerlens:theme"));
      }}
    >
      <Icon name={next === "light" ? "sun" : "moon"} />
      {!compact && <span>{next === "light" ? "Light mode" : "Dark mode"}</span>}
    </button>
  );
}
