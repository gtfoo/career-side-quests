"use client";

import { useEffect, useState } from "react";
import { THEME_KEY } from "@/lib/theme";

/**
 * Light or dark, on top of the system setting (owner, 2026-10-18).
 *
 * With no choice made, the page follows the OS (prefers-color-scheme), as it
 * always has. A click sets an explicit theme on <html data-theme>, remembered
 * on this device; the inline script in layout.tsx applies it before the first
 * paint, so a dark-mode reader never sees a light flash. Printing ignores all
 * of it — globals.css always prints the light, ink-safe palette.
 */
type Theme = "light" | "dark";

function effective(): Theme {
  const set = document.documentElement.dataset.theme;
  if (set === "light" || set === "dark") return set;
  return window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
}

export function ThemeToggle() {
  const [theme, setTheme] = useState<Theme | null>(null);

  useEffect(() => {
    setTheme(effective());
    // Following the system until a choice is made: keep the icon in step.
    const mq = window.matchMedia("(prefers-color-scheme: dark)");
    const onChange = () => setTheme(effective());
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, []);

  function flip() {
    const next: Theme = effective() === "dark" ? "light" : "dark";
    document.documentElement.dataset.theme = next;
    try {
      localStorage.setItem(THEME_KEY, next);
    } catch {
      /* private mode: the choice lasts for this page only */
    }
    setTheme(next);
  }

  if (!theme) return null;
  const label = theme === "dark" ? "Switch to light theme" : "Switch to dark theme";
  return (
    <button
      type="button"
      onClick={flip}
      aria-label={label}
      title={label}
      className="theme-toggle fixed bottom-5 right-5 z-50 flex h-9 w-9 items-center justify-center rounded-full border border-[var(--color-rule)] bg-[var(--color-surface)] text-[var(--color-muted)] shadow-sm hover:border-[var(--color-ink)] hover:text-[var(--color-ink)]"
    >
      {theme === "dark" ? (
        // Sun: what you switch to.
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
          <circle cx="12" cy="12" r="4" />
          <path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" />
        </svg>
      ) : (
        // Moon.
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z" />
        </svg>
      )}
    </button>
  );
}
