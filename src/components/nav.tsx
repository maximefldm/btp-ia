"use client";
import Link from "@/components/link";
import { usePathname } from "next/navigation";
import { Fragment, useEffect, useRef } from "react";
import clsx from "clsx";
import { Bell, BookOpen, Box, Calendar, CalendarOff, ChartColumn, Clock, FileText, Folder, HardHat, House, Inbox, ListChecks, Landmark, Gavel, Recycle, ShieldAlert, Menu, MessageSquare, Package, Receipt, Settings, Scale, Smartphone, Sparkles, Target, Users, UsersRound, X, Zap, RadioTower, Building2, ScanEye, Phone, Star, Globe, Megaphone, LifeBuoy } from "lucide-react";

const ICONS = { help: LifeBuoy, globe: Globe, risk: ShieldAlert, recycle: Recycle, dispute: Gavel, law: Landmark, home: House, sparkles: Sparkles, hardhat: HardHat, users: Users, calendar: Calendar, calendarOff: CalendarOff, team: UsersRound, file: FileText, receipt: Receipt, chart: ChartColumn, bolt: Zap, bell: Bell, settings: Settings, folder: Folder, clock: Clock, message: MessageSquare, package: Package, smartphone: Smartphone, target: Target, scale: Scale, inbox: Inbox, cube: Box, check: ListChecks, book: BookOpen, connect: RadioTower, building: Building2, capture: ScanEye, phone: Phone, star: Star, megaphone: Megaphone };
/** Module de chaque adresse, la plus précise d'abord. */
const PAGES: [string, keyof typeof ICONS][] = [
  ["/site-web", "globe"], ["/aide", "help"],
  ["/sites/drawings", "cube"], ["/sites", "hardhat"], ["/assistant", "sparkles"], ["/agents", "sparkles"], ["/setup", "settings"], ["/clients", "users"], ["/planning", "calendar"], ["/team/absences", "calendarOff"], ["/team", "team"],
  ["/quotes", "file"], ["/invoices", "receipt"], ["/finance", "chart"], ["/simulations", "scale"], ["/automations", "bolt"], ["/notifications", "bell"], ["/settings", "settings"], ["/documents", "folder"],
  ["/time", "clock"], ["/messages/appels", "phone"], ["/messages", "message"], ["/stock", "package"], ["/purchases", "package"], ["/field", "smartphone"], ["/prospects", "target"], ["/avis", "star"], ["/publications", "megaphone"], ["/inbox", "inbox"], ["/controle", "check"], ["/risques", "risk"], ["/materiaux", "recycle"], ["/litiges", "dispute"], ["/vigie", "law"], ["/memoire", "book"], ["/passeports", "building"], ["/capture", "capture"], ["/connect", "connect"],
];
/** Icône du module visé par un lien (notifications). */
export function LinkIcon({ href, size = 18 }: { href: string; size?: number }) {
  const Icon = ICONS[PAGES.find(([p]) => href === p || href.startsWith(`${p}/`) || href.startsWith(`${p}?`))?.[1] ?? "bell"];
  return <Icon size={size} strokeWidth={1.8} aria-hidden />;
}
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
/** Onglets du bas sur téléphone, dans l'ordre ; les quatre premiers auxquels la personne a droit. */
const TABS = [["/portal", "Accueil"], ["/", "Accueil"], ["/sites", "Chantiers"], ["/planning", "Planning"], ["/time", "Heures"], ["/messages", "Messages"], ["/notifications", "Alertes"], ["/settings/security", "Compte"]] as const;
export type NavItem = { href: string; label: string; icon: keyof typeof ICONS; badge?: number; group?: string };

export function Nav({ items, mobile, footer }: { items: NavItem[]; mobile?: boolean; footer?: React.ReactNode }) {
  const path = usePathname();
  const menu = useRef<HTMLDialogElement>(null);
  // Une seule entrée active : la plus précise (« Plans et 3D » plutôt que « Chantiers »).
  const current = items.filter((i) => (i.href === "/" ? path === "/" : path === i.href || path.startsWith(`${i.href}/`))).sort((a, b) => b.href.length - a.href.length)[0]?.href;
  // Petit écran d'ordinateur : l'entrée ouverte reste visible dans le menu.
  const side = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const on = side.current?.querySelector<HTMLElement>("[aria-current]"), box = side.current?.parentElement;
    if (on && box && (on.offsetTop + on.offsetHeight > box.scrollTop + box.clientHeight || on.offsetTop < box.scrollTop)) box.scrollTop = on.offsetTop - box.clientHeight / 2;
  }, [path]);
  const active = (href: string) => href === current;
  const list = (
    <nav aria-label="Menu principal" className="space-y-0.5">
      {items.map((it, i) => {
        const Icon = ICONS[it.icon];
        return (
          <Fragment key={it.href}>
          {it.group && it.group !== items[i - 1]?.group && <p className="px-2.5 pb-1 pt-3 text-xs text-muted">{it.group}</p>}
          <Link
            href={it.href}
            onClick={() => menu.current?.close()}
            aria-current={active(it.href) ? "page" : undefined}
            className={clsx("press flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-sm md:py-[0.35rem]", active(it.href) ? "nav-on font-semibold" : "text-ink-2 hover:bg-soft")}
          >
            <Icon size={18} strokeWidth={1.8} className={clsx("shrink-0", !active(it.href) && "text-muted")} aria-hidden />
            <span className="flex-1">{it.label}</span>
            {it.badge ? <span className="rounded-full bg-brand px-1.5 text-[11px] font-semibold text-brand-ink">{it.badge}</span> : null}
          </Link>
          </Fragment>
        );
      })}
    </nav>
  );
  if (!mobile) return <div ref={side}>{list}</div>;
  // Sur le terrain (pas de clients à gérer), les heures passent avant le planning.
  const field = !items.some((i) => i.href === "/clients");
  const tabs = TABS.filter(([h]) => h !== (field && items.some((i) => i.href === "/time") ? "/planning" : "/time")).flatMap((t) => items.find((i) => i.href === t[0]) ? [{ ...items.find((i) => i.href === t[0])!, label: t[1] }] : []).slice(0, 4);
  // <dialog> natif : Échap, piège de focus et retour du focus sur le bouton gérés par le navigateur.
  return (
    <>
      <nav aria-label="Onglets" className="fixed inset-x-0 bottom-0 z-20 flex border-t border-line bg-side pb-[var(--safe-bottom)] md:hidden">
        {tabs.map((t) => {
          const Icon = ICONS[t.icon];
          return (
            <Link key={t.href} href={t.href} aria-current={active(t.href) ? "page" : undefined} className={clsx("press relative flex h-15 min-w-0 flex-1 flex-col items-center justify-center gap-0.5 text-[11px]", active(t.href) ? "font-semibold [&>svg]:text-accent" : "text-muted")}>
              <Icon size={22} strokeWidth={active(t.href) ? 2.2 : 1.8} aria-hidden />
              {t.label}
              {t.badge ? <span className="absolute left-1/2 top-1 ml-1 min-w-4 rounded-full bg-badge px-1 text-center text-[10px] font-bold text-badge-ink">{t.badge}</span> : null}
            </Link>
          );
        })}
        <button onClick={() => menu.current?.showModal()} aria-haspopup="dialog" className="press flex h-15 min-w-0 flex-1 flex-col items-center justify-center gap-0.5 text-[11px] text-muted">
          <Menu size={22} strokeWidth={1.8} aria-hidden />
          Menu
        </button>
      </nav>
      <dialog
        ref={menu}
        aria-label="Menu"
        onClick={(e) => e.target === e.currentTarget && menu.current?.close()}
        className="m-0 ml-auto h-dvh max-h-none w-64 max-w-none overflow-y-auto overscroll-contain bg-side text-ink backdrop:bg-black/60"
      >
        <div className="min-h-full p-4 pb-[calc(1rem+var(--safe-bottom))] pt-[calc(1rem+var(--safe-top))]">
          <button onClick={() => menu.current?.close()} aria-label="Fermer" className="mb-3 rounded-md p-1.5">
            <X size={20} aria-hidden />
          </button>
          {list}
          {footer}
        </div>
      </dialog>
    </>
  );
}
