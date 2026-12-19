"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";
import clsx from "clsx";
import { Bell, Calendar, ChartColumn, Clock, FileText, Folder, HardHat, House, Menu, MessageSquare, Package, Receipt, Settings, Scale, Smartphone, Sparkles, Target, Users, UsersRound, X, Zap } from "lucide-react";

const ICONS = { home: House, sparkles: Sparkles, hardhat: HardHat, users: Users, calendar: Calendar, team: UsersRound, file: FileText, receipt: Receipt, chart: ChartColumn, bolt: Zap, bell: Bell, settings: Settings, folder: Folder, clock: Clock, message: MessageSquare, package: Package, smartphone: Smartphone, target: Target, scale: Scale };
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
            <Icon size={16} strokeWidth={1.8} aria-hidden />
            <span className="flex-1">{it.label}</span>
            {it.badge ? <span className="rounded-full bg-ink px-1.5 text-[10px] font-semibold text-white">{it.badge}</span> : null}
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
