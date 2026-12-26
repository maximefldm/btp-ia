"use client";
import { Moon, Sun } from "lucide-react";
import clsx from "clsx";
import { THEME_COLOR, asTheme } from "@/lib/theme";
import { setThemeAction } from "@/app/_actions/auth";

/** Passe tout l'écran du sombre au clair, tout de suite, et retient le choix pour cette personne. */
export function ThemeToggle({ className, compact }: { className?: string; /** Icône seule. */ compact?: boolean }) {
  const toggle = () => {
    const next = asTheme(document.documentElement.dataset.theme) === "light" ? "dark" : "light";
    document.documentElement.dataset.theme = next;
    document.querySelector('meta[name="theme-color"]')?.setAttribute("content", THEME_COLOR[next]);
    // Sans réseau, le changement vaut pour l'écran ouvert ; il n'est simplement pas retenu.
    void setThemeAction(next).catch(() => {});
  };
  return (
    <button type="button" title="Mode sombre ou clair" onClick={toggle} className={clsx("press flex items-center gap-2.5 rounded-lg text-sm text-ink-2 hover:bg-soft", compact ? "p-2" : "px-2.5 py-2", className)}>
      <Sun size={18} strokeWidth={1.8} className="shrink-0 text-muted light:hidden" aria-hidden /><span className={clsx("light:hidden", compact && "sr-only")}>Passer en clair</span>
      <Moon size={18} strokeWidth={1.8} className="hidden shrink-0 text-muted light:block" aria-hidden /><span className={clsx("hidden light:inline", compact && "sr-only")}>Passer en sombre</span>
    </button>
  );
}
