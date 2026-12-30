import { headers } from "next/headers";
import { and, count, eq, isNull } from "drizzle-orm";
import { requireCtx } from "@/server/auth/session";
import { canControl } from "@/server/services/findings";
import { can, grantOf } from "@/server/permissions";
import { canDispute } from "@/server/services/disputes";
import { canRisks, highRiskCount } from "@/server/services/risks";
import { canCapture } from "@/server/services/captures";
import { canPassport } from "@/server/services/passport";
import { canTwin } from "@/server/services/twin";
import { canWatch } from "@/server/services/watch";
import { ROLE_LABELS } from "@/server/permissions/catalog";
import { companiesOf } from "@/server/services/accounts";
import { read } from "@/server/services/_base";
import { unreadTotal } from "@/server/services/messaging";
import { trustGroups } from "@/server/ai/executor";
import { aiConfigured } from "@/server/ai/providers";
import { speechConfigured } from "@/server/ai/speech";
import { voiceConfigured } from "@/server/ai/voice";
import { unreadInboxCount } from "@/server/services/inbox";
import { notifications } from "@/server/db/schema";
import { LogOut } from "lucide-react";
import { Nav, type NavItem } from "@/components/nav";
import { pendingAbsenceCount } from "@/server/services/workers";
import { Avatar } from "@/components/ui";
import { AssistantButton, ChatPanel } from "@/components/chat-panel";
import { VoiceTalk } from "@/components/voice-talk";
import { ThemeToggle } from "@/components/theme-toggle";
import { BellLink, TopBar } from "@/components/topbar";
import { canWebsite } from "@/server/services/websites";
import { canConnect } from "@/server/services/connect";
import { activeSiteNames } from "@/server/services/sites";
import { canCall } from "@/server/services/calls";
import { CallCenter } from "@/components/call-center";
import { LiveUpdates } from "@/components/live-updates";
import { AppBadge, InstallLink } from "@/components/install-app";
import { OfflineBar } from "@/components/offline-bar";
import { EmojiSystem } from "@/components/emoji";
import { AiConsent } from "@/components/ai-consent";
import { inDays } from "@/server/lib/trial";
import { offerOf } from "@/server/services/sale-settings";
import { dateFr } from "@/lib/format";
import Link from "@/components/link";
import { nativeApp } from "@/server/lib/native";
import { aiRecipients } from "@/server/services/privacy";
import { logoutAction, switchCompanyAction } from "@/app/_actions/auth";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const ctx = await requireCtx();
  const [companies, [unread], unreadMessages, unreadInbox, highRisks, pendingAbs, sites] = await Promise.all([
    companiesOf(ctx.userId),
    read(ctx, (tx) => tx.select({ n: count() }).from(notifications).where(and(eq(notifications.userId, ctx.userId), isNull(notifications.readAt)))),
    unreadTotal(ctx).catch(() => 0),
    unreadInboxCount(ctx).catch(() => 0),
    highRiskCount(ctx).catch(() => 0),
    pendingAbsenceCount(ctx).catch(() => 0),
    ctx.role !== "subcontractor" && can(ctx, "sites.read") ? activeSiteNames(ctx) : Promise.resolve([]),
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
    { href: "/", label: "Accueil", icon: "home" },
    can(ctx, "ai.use") && { href: "/assistant", label: "Assistant", icon: "sparkles" },
    can(ctx, "inbox.read") && { href: "/inbox", label: "Boîte de réception", icon: "inbox", badge: unreadInbox || undefined },
    can(ctx, "messaging.read") && { href: "/messages", label: "Messages", icon: "message", badge: unreadMessages || undefined },
    canCall(ctx) && { href: "/messages/appels", label: "Appels", icon: "phone" },
    can(ctx, "sites.read") && { group: "Chantiers", href: "/sites", label: "Chantiers", icon: "hardhat" },
    canCapture(ctx) && { group: "Chantiers", href: "/capture", label: "Montrer et dire", icon: "capture" },
    ctx.role !== "subcontractor" && can(ctx, "documents.read") && { group: "Chantiers", href: "/sites/drawings", label: "Plans et 3D", icon: "cube" },
    canControl(ctx) && { group: "Chantiers", href: "/controle", label: "Contrôle", icon: "check" },
    canRisks(ctx) && { group: "Chantiers", href: "/risques", label: "Risques à venir", icon: "risk", badge: highRisks || undefined },
    can(ctx, "tasks.read") && { group: "Chantiers", href: "/planning", label: "Planning", icon: "calendar" },
    can(ctx, "team.read") && { group: "Chantiers", href: "/team", label: "Équipes", icon: "team" },
    can(ctx, "absences.read") && { group: "Chantiers", href: "/team/absences", label: "Absences", icon: "calendarOff", badge: pendingAbs || undefined },
    can(ctx, "time.read") && { group: "Chantiers", href: "/time", label: "Pointage", icon: "clock" },
    { group: "Chantiers", href: "/field", label: "Terrain", icon: "smartphone" },
    can(ctx, "documents.read") && { group: "Chantiers", href: "/documents", label: "Documents", icon: "folder" },
    can(ctx, "stock.read") && { group: "Chantiers", href: "/stock", label: "Stock et achats", icon: "package" },
    can(ctx, "stock.read") && ctx.role !== "subcontractor" && { group: "Chantiers", href: "/materiaux", label: "Matériaux et déchets", icon: "recycle" },
    ctx.role !== "subcontractor" && can(ctx, "sites.read") && { group: "Chantiers", href: "/memoire", label: "Mémoire", icon: "book" },
    canPassport(ctx) && { group: "Chantiers", href: "/passeports", label: "Passeports", icon: "building" },
    canConnect(ctx) && { group: "Chantiers", href: "/connect", label: "Connect", icon: "connect" },
    can(ctx, "clients.read") && { group: "Commercial", href: "/clients", label: "Clients", icon: "users" },
    can(ctx, "quotes.read") && { group: "Commercial", href: "/quotes", label: "Devis", icon: "file" },
    can(ctx, "invoices.read") && { group: "Commercial", href: "/invoices", label: "Factures", icon: "receipt" },
    can(ctx, "prospects.read") && { group: "Commercial", href: "/prospects", label: "Prospection", icon: "target" },
    can(ctx, "prospects.read") && { group: "Commercial", href: "/avis", label: "Avis Google", icon: "star" },
    can(ctx, "prospects.read") && { group: "Commercial", href: "/publications", label: "Réseaux sociaux", icon: "megaphone" },
    canWebsite(ctx) && !(await nativeApp()) && { group: "Commercial", href: "/site-web", label: "Mon site web", icon: "globe" },
    can(ctx, "finance.read") && { group: "Gestion", href: "/finance", label: "Finances", icon: "chart" },
    grantOf(ctx, "finance.read")?.scope === "all" && { group: "Gestion", href: "/simulations", label: "Simulations", icon: "scale" },
    can(ctx, "automations.read") && { group: "Gestion", href: "/automations", label: "Automatisations", icon: "bolt" },
    canDispute(ctx) && { group: "Gestion", href: "/litiges", label: "Litiges et preuves", icon: "dispute" },
    canWatch(ctx) && { group: "Gestion", href: "/vigie", label: "Vigie réglementaire", icon: "law" },
    can(ctx, "ai.use") && { group: "Gestion", href: "/agents", label: "Agents IA", icon: "sparkles" },
    { group: "Gestion", href: "/settings", label: "Paramètres", icon: "settings" },
    { group: "Gestion", href: "/aide", label: "Aide et contact", icon: "help" },
  ].filter(Boolean) as NavItem[];
  const items = ctx.role === "client" ? clientItems : staffItems;

  // Pages gardées d'avance sur l'appareil pour un chantier sans réseau (public/sw.js). Les pages d'argent ne le sont qu'une fois ouvertes.
  const prepare = ctx.role === "client" ? [] : [
    "/field",
    ...(canControl(ctx) ? ["/controle", "/controle?tab=travaux", "/controle?tab=ecarts", ...sites.slice(0, 6).flatMap((s) => [`/sites/${s.id}/controle`, `/sites/${s.id}/controle?tab=travaux`])] : []),
    ...(ctx.role !== "subcontractor" && can(ctx, "sites.read") ? ["/memoire"] : []),
    ...(can(ctx, "stock.read") && ctx.role !== "subcontractor" ? ["/materiaux", ...sites.slice(0, 6).flatMap((s) => [`/materiaux?site=${s.id}`, `/materiaux?tab=dechets&site=${s.id}`])] : []),
    ...(ctx.role !== "subcontractor" && can(ctx, "sites.read") ? sites.slice(0, 6).map((s) => `/sites/${s.id}/quality`) : []),
    ...(canRisks(ctx) ? ["/risques"] : []),
    ...(canCapture(ctx) ? ["/capture"] : []),
    ...(canTwin(ctx) ? sites.slice(0, 6).map((s) => `/sites/${s.id}/jumeau`) : []),
  ];

  // Derniers jours d'essai, sur le site seulement (D-046), et seulement si l'abonnement est ouvert à la vente.
  const trial = ctx.role === "owner" && ctx.trialEndsAt && ctx.trialEndsAt < inDays(7) && !(await nativeApp()) && (await offerOf("subscription")).open;

  const initial = ctx.companyName.trim()[0]?.toUpperCase();

  // Une même personne peut travailler pour plusieurs entreprises : le choix est proposé sur ordinateur et sur téléphone.
  const switcher = companies.length > 1 && (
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
  );

  return (
    <div className="flex min-h-screen" data-speech={speechConfigured() && can(ctx, "ai.use") ? "" : undefined}>
      <a href="#contenu" className="sr-only focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:z-50 focus:rounded-lg focus:bg-ink focus:px-4 focus:py-2 focus:text-sm focus:text-on-ink">Aller au contenu</a>
      <aside className="border-r border-line bg-side sticky top-0 hidden h-screen w-59 shrink-0 self-start flex-col px-3 pb-4 pt-[calc(1rem+var(--safe-top))] md:flex">
        <div className="mb-4 flex items-center gap-2.5 px-1.5">
          <span aria-hidden className="flex h-9 w-9 shrink-0 items-center justify-center rounded-[11px] brand-fill text-base font-bold">{initial}</span>
          <div className="min-w-0">
            <div className="truncate text-sm font-semibold">{ctx.companyName}</div>
            <div className="text-xs text-muted">BTP IA</div>
          </div>
        </div>
        <div className="-mx-1 relative min-h-0 flex-1 overflow-y-auto overscroll-contain px-1">
          <Nav items={items} />
        </div>
        <div className="shrink-0 space-y-2 border-t border-line px-2 pt-3">
          <InstallLink />
          {switcher}
          <div className="flex items-center gap-2.5">
            <Avatar name={ctx.userName} />
            <div className="min-w-0 flex-1 text-xs">
              <div className="truncate font-medium">{ctx.userName}</div>
              <div className="truncate text-muted">{ROLE_LABELS[ctx.role]}</div>
            </div>
            <ThemeToggle compact className="-mx-1" />
            <form action={logoutAction}><button title="Se déconnecter" aria-label="Se déconnecter" className="press rounded-lg p-2 text-muted hover:bg-soft hover:text-ink"><LogOut size={18} strokeWidth={1.8} aria-hidden /></button></form>
          </div>
        </div>
      </aside>
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-20 flex items-center gap-2.5 border-b border-line bg-canvas/85 px-4 pb-2 pt-[calc(0.5rem+var(--safe-top))] backdrop-blur-md md:hidden">
          <span aria-hidden className="flex h-8 w-8 shrink-0 items-center justify-center rounded-[10px] brand-fill text-sm font-bold">{initial}</span>
          <span className="min-w-0 flex-1 truncate text-sm font-semibold">{ctx.companyName}</span>
          {can(ctx, "ai.use") && <AssistantButton notOnHome />}
          <BellLink unread={unread.n} className="h-10 w-10 rounded-xl" />
        </header>
        {ctx.role !== "client" && <TopBar ai={can(ctx, "ai.use")} unread={unread.n} sites={sites} />}
        <Nav items={items} mobile footer={<div className="mt-3 space-y-2 border-t border-line pt-3">{switcher}<ThemeToggle className="w-full" /><form action={logoutAction}><button className="press flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-sm text-ink-2 hover:bg-soft"><LogOut size={18} strokeWidth={1.8} className="text-muted" aria-hidden />Se déconnecter</button></form></div>} />
        <main id="contenu" tabIndex={-1} className="mx-auto w-full max-w-[88rem] flex-1 px-4 pb-[calc(6rem+var(--safe-bottom))] pt-5 md:px-8 md:pt-6">
          {trial && <p role="status" className="mb-4 flex flex-wrap items-center gap-x-4 gap-y-1 rounded-xl border border-line bg-soft px-4 py-3 text-sm"><span>Essai gratuit jusqu&apos;au {dateFr(ctx.trialEndsAt)}. Rien n&apos;est effacé ensuite.</span><Link href="/settings/billing" className="font-medium underline underline-offset-4">Choisir ma formule</Link></p>}
          {ctx.role !== "client" && <OfflineBar owner={`${ctx.userId}:${ctx.companyId}`} renderedAt={new Date().toISOString()} prepare={prepare} />}
          <EmojiSystem apple={/iPhone|iPad|iPod|Macintosh/.test((await headers()).get("user-agent") ?? "")}>{children}</EmojiSystem>
        </main>
      </div>
      <LiveUpdates />
      <AppBadge count={unread.n} />
      {canCall(ctx) && <CallCenter />}
      {(await nativeApp()) && can(ctx, "ai.use") && !ctx.aiConsent && aiRecipients().length > 0 && <AiConsent providers={aiRecipients()} />}
      {can(ctx, "ai.use") && ctx.role !== "client" && <VoiceTalk ready={aiConfigured()} server={speechConfigured()} natural={voiceConfigured()} leader={ctx.role === "owner"} confidence={{ groups: trustGroups(ctx), trust: ctx.trust }} />}
      {can(ctx, "ai.use") && <ChatPanel team={!can(ctx, "finance.read")} confidence={{ groups: trustGroups(ctx), trust: ctx.trust }} />}
    </div>
  );
}
