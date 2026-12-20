"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";
import clsx from "clsx";
import { Bell, Calendar, ChartColumn, Clock, FileText, Folder, HardHat, House, Inbox, Menu, MessageSquare, Package, Receipt, Settings, Scale, Smartphone, Sparkles, Target, Users, UsersRound, X, Zap } from "lucide-react";

const ICONS = { home: House, sparkles: Sparkles, hardhat: HardHat, users: Users, calendar: Calendar, team: UsersRound, file: FileText, receipt: Receipt, chart: ChartColumn, bolt: Zap, bell: Bell, settings: Settings, folder: Folder, clock: Clock, message: MessageSquare, package: Package, smartphone: Smartphone, target: Target, scale: Scale, inbox: Inbox };
/** Une couleur par module : repérage rapide dans le menu, sans changer le fond blanc. */
const COLORS: Record<keyof typeof ICONS, string> = { home: "#2563eb", sparkles: "#7c3aed", hardhat: "#ea580c", users: "#0891b2", calendar: "#4f46e5", team: "#0d9488", file: "#0284c7", receipt: "#16a34a", chart: "#059669", bolt: "#d97706", bell: "#dc2626", settings: "#6b7280", folder: "#ca8a04", clock: "#9333ea", message: "#2563eb", package: "#b45309", smartphone: "#475569", target: "#db2777", scale: "#0f766e", inbox: "#0ea5e9" };
export type NavItem = { href: string; label: string; icon: keyof typeof ICONS; badge?: number };

export function Nav({ items, mobile }: { items: NavItem[]; mobile?: boolean }) {
  const path = usePathname();
  const [open, setOpen] = useState(false);
  const active = (href: string) => (href === "/" ? path === "/" : path.startsWith(href));
  const list = (
    <nav className="space-y-0.5">
      {items.map((it) => {
        const Icon = ICONS[it.icon];
        return (
          <Link
            key={it.href}
            href={it.href}
            onClick={() => setOpen(false)}
            className={clsx("press flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-sm", active(it.href) ? "bg-soft font-medium text-ink" : "text-ink-2 hover:bg-soft")}
          >
            <span className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-md" style={{ background: `${COLORS[it.icon]}14`, color: COLORS[it.icon] }}>
              <Icon size={15} strokeWidth={2} aria-hidden />
            </span>
            <span className="flex-1">{it.label}</span>
            {it.badge ? <span className="rounded-full bg-danger px-1.5 text-[10px] font-semibold text-white">{it.badge}</span> : null}
          </Link>
        );
      })}
    </nav>
  );
  if (!mobile) return list;
  return (
    <>
      <button onClick={() => setOpen(true)} aria-label="Menu" className="press rounded-md p-1.5">
        <Menu size={20} />
      </button>
      {open && (
        <div className="fixed inset-0 z-40 bg-black/30" onClick={() => setOpen(false)}>
          <div className="absolute right-0 top-0 h-full w-64 bg-paper p-4" onClick={(e) => e.stopPropagation()}>
            <button onClick={() => setOpen(false)} aria-label="Fermer" className="mb-3 rounded-md p-1.5">
              <X size={20} />
            </button>
            {list}
          </div>
        </div>
      )}
    </>
  );
}
