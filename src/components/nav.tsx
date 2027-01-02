"use client";
import Link from "@/components/link";
import { usePathname, useSearchParams } from "next/navigation";
import { createContext, use, useEffect, useRef } from "react";
import clsx from "clsx";
import { MODULES, moduleOf, type ModuleKey } from "@/lib/modules";
import { Bell, BookOpen, Box, Calendar, CalendarOff, ChartColumn, Clock, FileText, Folder, HardHat, House, Inbox, ListChecks, Landmark, Gavel, Recycle, ShieldAlert, MessageSquare, Package, Receipt, Settings, Scale, Smartphone, Sparkles, Target, Users, UsersRound, X, Zap, RadioTower, Building2, ScanEye, ScanLine, Phone, Star, Globe, Megaphone, LifeBuoy, LayoutGrid, SquarePen } from "lucide-react";

const ICONS = { help: LifeBuoy, globe: Globe, risk: ShieldAlert, recycle: Recycle, dispute: Gavel, law: Landmark, home: House, sparkles: Sparkles, hardhat: HardHat, users: Users, calendar: Calendar, calendarOff: CalendarOff, team: UsersRound, file: FileText, receipt: Receipt, chart: ChartColumn, bolt: Zap, bell: Bell, settings: Settings, folder: Folder, clock: Clock, message: MessageSquare, package: Package, smartphone: Smartphone, target: Target, scale: Scale, inbox: Inbox, cube: Box, check: ListChecks, book: BookOpen, connect: RadioTower, building: Building2, capture: ScanEye, scan: ScanLine, phone: Phone, star: Star, megaphone: Megaphone };
/** Module de chaque adresse, la plus précise d'abord. */
const PAGES: [string, keyof typeof ICONS][] = [
  ["/site-web", "globe"], ["/aide", "help"],
  ["/sites/drawings", "cube"], ["/sites", "hardhat"], ["/assistant", "sparkles"], ["/agents", "sparkles"], ["/setup", "settings"], ["/clients", "users"], ["/planning", "calendar"], ["/team/absences", "calendarOff"], ["/team", "team"],
  ["/quotes", "file"], ["/invoices", "receipt"], ["/finance", "chart"], ["/simulations", "scale"], ["/automations", "bolt"], ["/notifications", "bell"], ["/settings", "settings"], ["/documents", "folder"],
  ["/time", "clock"], ["/messages/appels", "phone"], ["/messages", "message"], ["/stock", "package"], ["/purchases", "package"], ["/field", "smartphone"], ["/prospects", "target"], ["/avis", "star"], ["/publications", "megaphone"], ["/inbox", "inbox"], ["/a-surveiller", "risk"], ["/controle", "check"], ["/risques", "risk"], ["/materiaux", "recycle"], ["/litiges", "dispute"], ["/vigie", "law"], ["/memoire", "book"], ["/passeports", "building"], ["/capture", "capture"], ["/scanner", "scan"], ["/connect", "connect"],
];
/** Icône du module visé par un lien (notifications). */
export function LinkIcon({ href, size = 18 }: { href: string; size?: number }) {
  const Icon = ICONS[PAGES.find(([p]) => href === p || href.startsWith(`${p}/`) || href.startsWith(`${p}?`))?.[1] ?? "bell"];
  return <Icon size={size} strokeWidth={1.8} aria-hidden />;
}
/** Icône d'un des sept modules. */
export function ModuleIcon({ module, size = 22 }: { module: string; size?: number }) {
  const Icon = ICONS[MODULES.find((m) => m.key === module)?.icon ?? "settings"];
  return <Icon size={size} strokeWidth={1.8} aria-hidden />;
}
/** Icône du module à côté du titre de chaque page. */
export function PageIcon() {
  const path = usePathname();
  const icon = PAGES.find(([p]) => path === p || path.startsWith(`${p}/`))?.[1];
  if (!icon) return null;
  const Icon = ICONS[icon];
  return (
    <span aria-hidden className="tile-module mt-0.5 hidden h-12 w-12 shrink-0 items-center justify-center rounded-xl sm:inline-flex">
      <Icon size={22} strokeWidth={1.8} />
    </span>
  );
}
export type NavItem = { href: string; label: string; icon: keyof typeof ICONS; badge?: number; module: ModuleKey };
export type Talk = { id: string; title: string };

const NavContext = createContext<NavItem[]>([]);
/** Cadre des pages : la couleur du module ouvert, et la liste des pages pour ses onglets. */
export function ModuleFrame({ items, className, children }: { items: NavItem[]; className?: string; children: React.ReactNode }) {
  return <NavContext value={items}><div data-module={moduleOf(usePathname())} className={className}>{children}</div></NavContext>;
}

/** L'entrée ouverte : la plus précise (« Plans et 3D » plutôt que « Chantiers »). */
/** Le simulateur est rangé dans l'onglet Simulations, même si son adresse commence par /finance. */
const currentOf = (items: NavItem[], at: string, path = at === "/finance/simulateur" ? "/simulations" : at) => items.filter((i) => (i.href === "/" ? path === "/" : path === i.href || path.startsWith(`${i.href}/`))).sort((a, b) => b.href.length - a.href.length)[0];

/** Pages du module ouvert, sous le titre. Absents d'une fiche : son bouton Retour suffit. */
export function ModuleTabs({ className }: { className?: string }) {
  const items = use(NavContext);
  const path = usePathname();
  const current = currentOf(items, path);
  const row = useRef<HTMLElement>(null);
  // Téléphone : l'onglet ouvert reste visible dans la rangée, sans déplacer la page.
  useEffect(() => {
    const on = row.current?.querySelector<HTMLElement>("[aria-current]");
    if (on && row.current) row.current.scrollLeft = on.offsetLeft - 16;
  }, [path]);
  if (!current || current.module === "assistant" || current.module === "reglages" || /[0-9a-f]{8}-|\/new/.test(path)) return null;
  const tabs = items.filter((i) => i.module === current.module);
  if (tabs.length < 2) return null;
  return (
    <nav ref={row} aria-label="Pages du module" className={clsx("module-tabs relative -mx-4 flex gap-1 overflow-x-auto px-4 md:mx-0 md:flex-wrap md:px-0", className)}>
      {tabs.map((t) => {
        const Icon = ICONS[t.icon], on = t.href === current.href;
        return (
          <Link key={t.href} href={t.href} aria-current={on ? "page" : undefined} className={clsx("press flex shrink-0 items-center gap-2 rounded-xl px-3 py-2 text-sm", on ? "bg-ink font-semibold text-on-ink" : "text-ink-2 hover:bg-soft")}>
            <Icon size={17} strokeWidth={1.8} aria-hidden />
            {t.label}
            {t.badge ? <span className="rounded-full bg-badge px-1.5 text-[11px] font-bold text-badge-ink">{t.badge}</span> : null}
          </Link>
        );
      })}
    </nav>
  );
}

/** Une entrée par module : elle ouvre la première page à laquelle la personne a droit. */
function modulesOf(items: NavItem[]) {
  return MODULES.flatMap((m) => {
    const pages = items.filter((i) => i.module === m.key);
    return pages.length ? [{ ...m, href: pages[0].href, label: m.key === "assistant" ? pages[0].label : m.label, badge: pages.reduce((n, p) => n + (p.badge ?? 0), 0), pages }] : [];
  });
}

export function Nav({ items, talks, mobile, footer }: { items: NavItem[]; talks?: Talk[]; mobile?: boolean; footer?: React.ReactNode }) {
  const path = usePathname();
  const talk = useSearchParams().get("c");
  const menu = useRef<HTMLDialogElement>(null);
  const open = moduleOf(path);
  const modules = modulesOf(items);
  const foot = items.filter((i) => i.module === "reglages" && (i.href === "/settings" || i.href === "/aide" || i.href === "/settings/security" || i.href === "/notifications"));
  const current = currentOf(items, path)?.href;
  const footOn = (href: string) => (current === href || (href === "/settings" && open === "reglages" && !foot.some((f) => f.href === current)));

  if (!mobile) return (
    <div className="flex min-h-full flex-col">
      <nav aria-label="Menu principal" className="space-y-0.5">
        {modules.map((m) => {
          const Icon = ICONS[m.icon], on = open === m.key;
          return (
            <Link key={m.key} href={m.href} data-module={m.key} aria-current={on ? "page" : undefined} className={clsx("press flex items-center gap-3 rounded-xl px-3 py-2.5 text-[15px]", on ? "module-on font-semibold" : "text-ink-2 hover:bg-soft")}>
              <Icon size={20} strokeWidth={1.8} className="shrink-0 text-module" aria-hidden />
              <span className="flex-1">{m.label}</span>
              {m.badge ? <span className="rounded-full bg-badge px-1.5 text-[11px] font-bold leading-[18px] text-badge-ink">{m.badge > 99 ? "99+" : m.badge}</span> : null}
            </Link>
          );
        })}
      </nav>
      {talks && (
        <nav aria-label="Conversations avec l'assistant" className="mt-4 border-t border-line pt-3 text-[13px]">
          <div className="flex items-center justify-between pl-3 pr-1 text-xs text-muted">Conversations<Link href="/assistant" aria-label="Nouvelle conversation" title="Nouvelle conversation" className="press rounded-lg p-2 hover:bg-soft hover:text-ink"><SquarePen size={16} aria-hidden /></Link></div>
          {talks.map((t) => <Link key={t.id} href={`/assistant?c=${t.id}`} aria-current={talk === t.id ? "page" : undefined} className={clsx("block truncate rounded-lg px-3 py-1.5", talk === t.id ? "bg-soft text-ink" : "text-ink-2 hover:bg-soft")}>{t.title}</Link>)}
        </nav>
      )}
      <nav aria-label="Réglages et aide" className="mt-auto pt-4">
        {foot.map((it) => {
          const Icon = ICONS[it.icon];
          return <Link key={it.href} href={it.href} aria-current={footOn(it.href) ? "page" : undefined} className={clsx("press flex items-center gap-3 rounded-xl px-3 py-2 text-sm", footOn(it.href) ? "bg-soft font-semibold" : "text-ink-2 hover:bg-soft")}><Icon size={18} strokeWidth={1.8} className="shrink-0 text-muted" aria-hidden />{it.label}</Link>;
        })}
      </nav>
    </div>
  );

  // Sur le terrain, l'onglet Équipe ouvre directement les heures.
  const tabs = (modules.length ? modules : []).slice(0, 4);
  const client = !modules.length;
  const bottom = client ? items.slice(0, 4).map((i) => ({ key: i.href, href: i.href, label: i.label, icon: i.icon, badge: i.badge ?? 0, on: i.href === current })) : tabs.map((m) => ({ key: m.key, href: m.href, label: m.label, icon: m.icon as keyof typeof ICONS, badge: m.badge, on: open === m.key }));
  // <dialog> natif : Échap, piège de focus et retour du focus sur le bouton gérés par le navigateur.
  return (
    <>
      <nav aria-label="Onglets" className="shell-bar fixed inset-x-0 bottom-0 z-20 flex border-t border-line bg-side pb-[var(--safe-bottom)] md:hidden">
        {bottom.map((t) => {
          const Icon = ICONS[t.icon];
          return (
            <Link key={t.key} href={t.href} data-module={client ? undefined : t.key} aria-current={t.on ? "page" : undefined} className={clsx("press relative flex h-15 min-w-0 flex-1 flex-col items-center justify-center gap-0.5 text-[11px]", t.on ? "font-semibold [&>svg]:text-module" : "text-muted")}>
              <Icon size={22} strokeWidth={t.on ? 2.2 : 1.8} aria-hidden />
              {t.label}
              {t.badge ? <span className="absolute left-1/2 top-1 ml-1 min-w-4 rounded-full bg-badge px-1 text-center text-[10px] font-bold text-badge-ink">{t.badge > 99 ? "99+" : t.badge}</span> : null}
            </Link>
          );
        })}
        <button onClick={() => menu.current?.showModal()} aria-haspopup="dialog" className="press flex h-15 min-w-0 flex-1 flex-col items-center justify-center gap-0.5 text-[11px] text-muted">
          <LayoutGrid size={22} strokeWidth={1.8} aria-hidden />
          {client ? "Menu" : "Tout"}
        </button>
      </nav>
      <dialog ref={menu} aria-label="Tout le menu" className="m-0 h-dvh max-h-none w-full max-w-none overflow-y-auto overscroll-contain bg-canvas text-ink">
        <div className="min-h-full px-4 pb-[calc(1.25rem+var(--safe-bottom))] pt-[calc(1rem+var(--safe-top))]" onClick={(e) => (e.target as Element).closest("a") && menu.current?.close()}>
          <div className="mb-4 flex items-center justify-between"><h2 className="text-2xl font-semibold">{client ? "Menu" : "Tout"}</h2><button onClick={() => menu.current?.close()} aria-label="Fermer" className="press flex h-11 w-11 items-center justify-center rounded-xl border border-line-2 bg-paper"><X size={20} aria-hidden /></button></div>
          <nav aria-label="Menu principal" className="space-y-2.5">
            {modules.map((m) => {
              const Icon = ICONS[m.icon];
              return (
                <section key={m.key} data-module={m.key} className="card overflow-hidden">
                  <Link href={m.href} aria-current={open === m.key ? "page" : undefined} className="photo relative block h-20">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={m.photo} alt="" loading="lazy" className="h-full w-full object-cover" />
                    <span className="absolute inset-x-3 bottom-2.5 z-1 flex items-center gap-2.5 text-lg font-semibold text-white"><span className="flex h-9 w-9 items-center justify-center rounded-xl bg-night/90 text-module"><Icon size={20} aria-hidden /></span>{m.label}</span>
                  </Link>
                  {m.pages.length > 1 && <div className="flex flex-wrap gap-1.5 p-2.5">{m.pages.map((p) => <Link key={p.href} href={p.href} aria-current={p.href === current ? "page" : undefined} className={clsx("press flex min-h-10 items-center gap-1.5 rounded-lg px-3 text-sm", p.href === current ? "bg-ink font-semibold text-on-ink" : "bg-soft")}>{p.label}{p.badge ? <span className="rounded-full bg-badge px-1.5 text-[11px] font-bold text-badge-ink">{p.badge}</span> : null}</Link>)}</div>}
                </section>
              );
            })}
            {client && items.map((i) => <Link key={i.href} href={i.href} className="press block rounded-xl bg-soft px-4 py-3">{i.label}</Link>)}
            {!client && <div className="grid grid-cols-2 gap-2.5">{foot.map((f) => { const Icon = ICONS[f.icon]; return <Link key={f.href} href={f.href} className="press flex h-13 items-center justify-center gap-2 rounded-xl border border-line-2 bg-paper text-[15px] font-semibold"><Icon size={18} aria-hidden />{f.label}</Link>; })}</div>}
          </nav>
          {footer}
        </div>
      </dialog>
    </>
  );
}
