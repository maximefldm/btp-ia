import { and, count, eq, isNull } from "drizzle-orm";
import { requireCtx } from "@/server/auth/session";
import { can } from "@/server/permissions";
import { ROLE_LABELS } from "@/server/permissions/catalog";
import { companiesOf } from "@/server/services/accounts";
import { read } from "@/server/services/_base";
import { unreadTotal } from "@/server/services/messaging";
import { trustGroups } from "@/server/ai/executor";
import { unreadInboxCount } from "@/server/services/inbox";
import { notifications } from "@/server/db/schema";
import Link from "next/link";
import { Bell } from "lucide-react";
import { Nav, type NavItem } from "@/components/nav";
import { pendingAbsenceCount } from "@/server/services/workers";
import { Avatar } from "@/components/ui";
import { AssistantButton, ChatPanel } from "@/components/chat-panel";
import { LiveUpdates } from "@/components/live-updates";
import { logoutAction, switchCompanyAction } from "@/app/_actions/auth";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const ctx = await requireCtx();
  const [companies, [unread], unreadMessages, unreadInbox, pendingAbs] = await Promise.all([
    companiesOf(ctx.userId),
    read(ctx, (tx) => tx.select({ n: count() }).from(notifications).where(and(eq(notifications.userId, ctx.userId), isNull(notifications.readAt)))),
    unreadTotal(ctx).catch(() => 0),
    unreadInboxCount(ctx).catch(() => 0),
    pendingAbsenceCount(ctx).catch(() => 0),
  ]);
  // Navigation filtrée par permissions : aucun lien vers un module non autorisé ou non développé.
  // Portail client : espace dédié, sans les modules internes de l'entreprise.
  const clientItems: NavItem[] = [
    { href: "/portal", label: "Mon espace", icon: "home" },
    { href: "/messages", label: "Messages", icon: "message", badge: unreadMessages || undefined },
    { href: "/notifications", label: "Notifications", icon: "bell", badge: unread.n || undefined },
    { href: "/settings/security", label: "Mon compte", icon: "settings" },
  ];
  const staffItems: NavItem[] = [
    { href: "/", label: "Centre de contrôle", icon: "home" },
    can(ctx, "ai.use") && { href: "/assistant", label: "Assistant", icon: "sparkles" },
    can(ctx, "sites.read") && { group: "Chantiers", href: "/sites", label: "Chantiers", icon: "hardhat" },
    ctx.role !== "subcontractor" && can(ctx, "documents.read") && { group: "Chantiers", href: "/sites/drawings", label: "Plans et 3D", icon: "cube" },
    can(ctx, "tasks.read") && { group: "Chantiers", href: "/planning", label: "Planning", icon: "calendar" },
    can(ctx, "team.read") && { group: "Chantiers", href: "/team", label: "Équipes", icon: "team" },
    can(ctx, "absences.read") && { group: "Chantiers", href: "/team/absences", label: "Absences", icon: "calendarOff", badge: pendingAbs || undefined },
    can(ctx, "time.read") && { group: "Chantiers", href: "/time", label: "Pointage", icon: "clock" },
    { group: "Chantiers", href: "/field", label: "Terrain", icon: "smartphone" },
    can(ctx, "documents.read") && { group: "Chantiers", href: "/documents", label: "Documents", icon: "folder" },
    can(ctx, "stock.read") && { group: "Chantiers", href: "/stock", label: "Stock et achats", icon: "package" },
    can(ctx, "clients.read") && { group: "Commercial", href: "/clients", label: "Clients", icon: "users" },
    can(ctx, "quotes.read") && { group: "Commercial", href: "/quotes", label: "Devis", icon: "file" },
    can(ctx, "invoices.read") && { group: "Commercial", href: "/invoices", label: "Factures", icon: "receipt" },
    can(ctx, "prospects.read") && { group: "Commercial", href: "/prospects", label: "Prospection", icon: "target" },
    can(ctx, "inbox.read") && { group: "Échanges", href: "/inbox", label: "Boîte de réception", icon: "inbox", badge: unreadInbox || undefined },
    can(ctx, "messaging.read") && { group: "Échanges", href: "/messages", label: "Messages", icon: "message", badge: unreadMessages || undefined },
    { group: "Échanges", href: "/notifications", label: "Notifications", icon: "bell", badge: unread.n || undefined },
    can(ctx, "finance.read") && { group: "Gestion", href: "/finance", label: "Finances", icon: "chart" },
    can(ctx, "finance.read") && { group: "Gestion", href: "/simulations", label: "Simulations", icon: "scale" },
    can(ctx, "automations.read") && { group: "Gestion", href: "/automations", label: "Automatisations", icon: "bolt" },
    can(ctx, "ai.use") && { group: "Gestion", href: "/agents", label: "Agents IA", icon: "sparkles" },
    { group: "Gestion", href: "/settings", label: "Paramètres", icon: "settings" },
  ].filter(Boolean) as NavItem[];
  const items = ctx.role === "client" ? clientItems : staffItems;

  const initial = ctx.companyName.trim()[0]?.toUpperCase();

  return (
    <div className="flex min-h-screen">
      <a href="#contenu" className="sr-only focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:z-50 focus:rounded-lg focus:bg-ink focus:px-4 focus:py-2 focus:text-sm focus:text-white">Aller au contenu</a>
      <aside className="border-r border-line bg-side sticky top-0 hidden h-screen w-60 shrink-0 self-start flex-col px-3 py-4 md:flex">
        <div className="mb-4 flex items-center gap-2.5 px-1.5">
          <span aria-hidden className="flex h-9 w-9 shrink-0 items-center justify-center rounded-[10px] bg-ink text-sm font-semibold text-white">{initial}</span>
          <div className="min-w-0">
            <div className="truncate text-sm font-semibold">{ctx.companyName}</div>
            <div className="text-xs text-muted">BTP IA</div>
          </div>
        </div>
        {can(ctx, "ai.use") && <AssistantButton className="mb-3 w-full" label="Demander à l'assistant" />}
        <div className="-mx-1 min-h-0 flex-1 overflow-y-auto overscroll-contain px-1">
          <Nav items={items} />
        </div>
        <div className="shrink-0 space-y-2 border-t border-line px-2 pt-3">
          {companies.length > 1 && (
            <form action={switchCompanyAction} className="flex gap-1">
              <select name="companyId" defaultValue={ctx.companyId} className="w-full rounded-md border border-line bg-paper px-2 py-1 text-xs" aria-label="Changer d'entreprise">
                {companies.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
              <button className="rounded-md border border-line px-2 text-xs">OK</button>
            </form>
          )}
          <div className="flex items-center gap-2.5">
            <Avatar name={ctx.userName} />
            <div className="min-w-0 flex-1 text-xs">
              <div className="truncate font-medium">{ctx.userName}</div>
              <div className="truncate text-muted">{ROLE_LABELS[ctx.role]}</div>
            </div>
          </div>
          <form action={logoutAction}>
            <button className="text-xs text-muted hover:text-ink">Se déconnecter</button>
          </form>
        </div>
      </aside>
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-20 flex items-center gap-2.5 border-b border-line bg-paper px-4 py-2 md:hidden">
          <span aria-hidden className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-ink text-sm font-semibold text-white">{initial}</span>
          <span className="min-w-0 flex-1 truncate text-sm font-semibold">{ctx.companyName}</span>
          {can(ctx, "ai.use") && <AssistantButton notOnHome />}
          <Link href="/notifications" aria-label={unread.n ? `Notifications, ${unread.n} non lues` : "Notifications"} className="press relative flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-line">
            <Bell size={19} aria-hidden />
            {unread.n > 0 && <span className="absolute -right-1.5 -top-1.5 min-w-4.5 rounded-full bg-brand px-1 text-center text-[11px] font-semibold text-brand-ink">{unread.n}</span>}
          </Link>
        </header>
        <Nav items={items} mobile />
        <main id="contenu" tabIndex={-1} className="mx-auto w-full max-w-7xl flex-1 px-4 pb-24 pt-5 md:px-8">{children}</main>
      </div>
      <LiveUpdates />
      {can(ctx, "ai.use") && <ChatPanel team={!can(ctx, "finance.read")} confidence={{ groups: trustGroups(ctx), trust: ctx.trust }} />}
    </div>
  );
}
