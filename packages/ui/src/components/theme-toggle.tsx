"use client";
import { t } from "../i18n";

import { Moon, Sun } from "../icons";
import { useEffect, useState } from "react";
import { flushSync } from "react-dom";
import { cn } from "../lib";

export type Theme = "light" | "dark";
/** localStorage key; the inline script in each app's index.html reads it before first paint. */
export const THEME_KEY = "motivera-theme";

const systemTheme = (): Theme =>
  window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";

/** Saved choice, else the OS setting. */
export function currentTheme(): Theme {
  const saved = localStorage.getItem(THEME_KEY);
  return saved === "dark" || saved === "light" ? saved : systemTheme();
}

function apply(theme: Theme) {
  document.documentElement.dataset.theme = theme;
  document.documentElement.style.colorScheme = theme;
}

/**
 * Light/dark switch for the top bar. The new theme spreads as a circle from the switch
 * (View Transitions API); without the API, or with reduced motion, it changes at once.
 */
export function ThemeToggle({ className }: { className?: string }) {
  const [theme, setTheme] = useState<Theme>(() =>
    typeof window === "undefined" ? "light" : currentTheme(),
  );
  const dark = theme === "dark";

  // Follow the OS while the user has not chosen; follow other tabs once they have.
  useEffect(() => {
    const media = window.matchMedia("(prefers-color-scheme: dark)");
    const sync = () => {
      const next = currentTheme();
      apply(next);
      setTheme(next);
    };
    const onStorage = (e: StorageEvent) => e.key === THEME_KEY && sync();
    media.addEventListener("change", sync);
    window.addEventListener("storage", onStorage);
    return () => {
      media.removeEventListener("change", sync);
      window.removeEventListener("storage", onStorage);
    };
  }, []);

  function toggle(e: React.MouseEvent<HTMLButtonElement>) {
    const next: Theme = dark ? "light" : "dark";
    localStorage.setItem(THEME_KEY, next);
    const change = () => {
      flushSync(() => setTheme(next));
      apply(next);
    };
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (!document.startViewTransition || reduced) return change();

    const box = e.currentTarget.getBoundingClientRect();
    const x = box.left + box.width / 2;
    const y = box.top + box.height / 2;
    const r = Math.hypot(Math.max(x, innerWidth - x), Math.max(y, innerHeight - y));
    document.startViewTransition(change).ready.then(() => {
      document.documentElement.animate(
        { clipPath: [`circle(0px at ${x}px ${y}px)`, `circle(${r}px at ${x}px ${y}px)`] },
        {
          duration: 520,
          easing: "cubic-bezier(0.2, 0, 0, 1)",
          pseudoElement: "::view-transition-new(root)",
        },
      );
    });
  }

  return (
    <button
      type="button"
      role="switch"
      aria-checked={dark}
      aria-label={t("Koyu tema")}
      title={dark ? t("Açık temaya geç") : t("Koyu temaya geç")}
      onClick={toggle}
      className={cn(
        "group relative inline-flex h-8 w-[3.75rem] shrink-0 items-center rounded-full border border-border p-[0.1875rem] " +
          "bg-surface-muted transition-colors duration-(--duration-panel) hover:border-border-input " +
          "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary",
        className,
      )}
    >
      {/* Faint marks of the other state, so the switch reads both ways. */}
      <Sun
        aria-hidden
        className={cn(
          "absolute left-[0.5625rem] size-3.5 text-foreground-muted transition-opacity duration-(--duration-panel)",
          dark ? "opacity-60" : "opacity-0",
        )}
      />
      <Moon
        aria-hidden
        className={cn(
          "absolute right-[0.5625rem] size-3.5 text-foreground-muted transition-opacity duration-(--duration-panel)",
          dark ? "opacity-0" : "opacity-60",
        )}
      />
      <span
        aria-hidden
        className={cn(
          "relative grid size-6 place-items-center overflow-hidden rounded-full shadow-[0_1px_3px_rgb(0_0_0/0.2)] " +
            "transition-[translate,background-color] duration-(--duration-panel) ease-(--ease-enter)",
          dark ? "translate-x-7 bg-ink text-on-ink" : "translate-x-0 bg-background text-foreground",
        )}
      >
        <Sun
          className={cn(
            "absolute size-3.5 transition-[rotate,scale,opacity] duration-(--duration-panel) ease-(--ease-enter)",
            dark ? "scale-50 -rotate-90 opacity-0" : "scale-100 rotate-0 opacity-100",
          )}
        />
        <Moon
          className={cn(
            "absolute size-3.5 transition-[rotate,scale,opacity] duration-(--duration-panel) ease-(--ease-enter)",
            dark ? "scale-100 rotate-0 opacity-100" : "scale-50 rotate-90 opacity-0",
          )}
        />
      </span>
    </button>
  );
}
