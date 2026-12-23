"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Fragment, useRef } from "react";
import clsx from "clsx";
import { Bell, Box, Calendar, ChartColumn, Clock, FileText, Folder, HardHat, House, Inbox, Menu, MessageSquare, Package, Receipt, Settings, Scale, Smartphone, Sparkles, Target, Users, UsersRound, X, Zap } from "lucide-react";

const ICONS = { home: House, sparkles: Sparkles, hardhat: HardHat, users: Users, calendar: Calendar, team: UsersRound, file: FileText, receipt: Receipt, chart: ChartColumn, bolt: Zap, bell: Bell, settings: Settings, folder: Folder, clock: Clock, message: MessageSquare, package: Package, smartphone: Smartphone, target: Target, scale: Scale, inbox: Inbox, cube: Box };
/** Module de chaque adresse, la plus précise d'abord. */
const PAGES: [string, keyof typeof ICONS][] = [
  ["/sites/drawings", "cube"], ["/sites", "hardhat"], ["/assistant", "sparkles"], ["/agents", "sparkles"], ["/setup", "settings"], ["/clients", "users"], ["/planning", "calendar"], ["/team", "team"],
  ["/quotes", "file"], ["/invoices", "receipt"], ["/finance", "chart"], ["/simulations", "scale"], ["/automations", "bolt"], ["/notifications", "bell"], ["/settings", "settings"], ["/documents", "folder"],
  ["/time", "clock"], ["/messages", "message"], ["/stock", "package"], ["/purchases", "package"], ["/field", "smartphone"], ["/prospects", "target"], ["/inbox", "inbox"],
];
/** Icône du module à côté du titre de chaque page. */
export function PageIcon() {
  const path = usePathname();
  const icon = PAGES.find(([p]) => path === p || path.startsWith(`${p}/`))?.[1];
  if (!icon) return null;
  const Icon = ICONS[icon];
  return (
    <span aria-hidden className="tile mt-0.5 hidden h-11 w-11 shrink-0 items-center justify-center rounded-xl sm:inline-flex">
      <Icon size={22} strokeWidth={1.8} />
    </span>
  );
}
export type NavItem = { href: string; label: string; icon: keyof typeof ICONS; badge?: number; group?: string };

export function Nav({ items, mobile }: { items: NavItem[]; mobile?: boolean }) {
  const path = usePathname();
  const menu = useRef<HTMLDialogElement>(null);
  // Une seule entrée active : la plus précise (« Plans et 3D » plutôt que « Chantiers »).
  const current = items.filter((i) => (i.href === "/" ? path === "/" : path === i.href || path.startsWith(`${i.href}/`))).sort((a, b) => b.href.length - a.href.length)[0]?.href;
  const active = (href: string) => href === current;
  const list = (
    <nav aria-label="Menu principal" className="space-y-0.5">
      {items.map((it, i) => {
        const Icon = ICONS[it.icon];
        return (
          <Fragment key={it.href}>
          {it.group && it.group !== items[i - 1]?.group && <p className="px-2.5 pb-1 pt-3 text-[11px] font-medium text-muted">{it.group}</p>}
          <Link
            href={it.href}
            onClick={() => menu.current?.close()}
            aria-current={active(it.href) ? "page" : undefined}
            className={clsx("press flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-sm", active(it.href) ? "nav-on font-semibold text-ink" : "text-ink-2 hover:bg-soft")}
          >
            <Icon size={18} strokeWidth={1.8} className="shrink-0 text-muted" aria-hidden />
            <span className="flex-1">{it.label}</span>
            {it.badge ? <span className="rounded-full bg-brand px-1.5 text-[11px] font-semibold text-[#121315]">{it.badge}</span> : null}
          </Link>
          </Fragment>
        );
      })}
    </nav>
  );
  if (!mobile) return list;
  // <dialog> natif : Échap, piège de focus et retour du focus sur le bouton gérés par le navigateur.
  return (
    <>
      <button onClick={() => menu.current?.showModal()} aria-label="Menu" aria-haspopup="dialog" className="press rounded-md p-1.5">
        <Menu size={20} aria-hidden />
      </button>
      <dialog
        ref={menu}
        aria-label="Menu"
        onClick={(e) => e.target === e.currentTarget && menu.current?.close()}
        className="m-0 ml-auto h-dvh max-h-none w-64 max-w-none overflow-y-auto overscroll-contain bg-night text-ink backdrop:bg-black/50"
      >
        <div className="min-h-full p-4">
          <button onClick={() => menu.current?.close()} aria-label="Fermer" className="mb-3 rounded-md p-1.5">
            <X size={20} aria-hidden />
          </button>
          {list}
        </div>
      </dialog>
    </>
  );
}
