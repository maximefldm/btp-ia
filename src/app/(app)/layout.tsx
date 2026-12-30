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
import { ModuleFrame, Nav, type NavItem } from "@/components/nav";
import { pendingAbsenceCount } from "@/server/services/workers";
import { Avatar } from "@/components/ui";
import { ChatPanel } from "@/components/chat-panel";
import { VoiceTalk } from "@/components/voice-talk";
import { ThemeToggle } from "@/components/theme-toggle";
import { AssistantDock, BellLink } from "@/components/topbar";
import { listConversations } from "@/server/ai/assistant";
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
  const [companies, [unread], unreadMessages, unreadInbox, highRisks, pendingAbs, sites, talks] = await Promise.all([
    companiesOf(ctx.userId),
    read(ctx, (tx) => tx.select({ n: count() }).from(notifications).where(and(eq(notifications.userId, ctx.userId), isNull(notifications.readAt)))),
    unreadTotal(ctx).catch(() => 0),
    unreadInboxCount(ctx).catch(() => 0),
    highRiskCount(ctx).catch(() => 0),
    pendingAbsenceCount(ctx).catch(() => 0),
    ctx.role !== "subcontractor" && can(ctx, "sites.read") ? activeSiteNames(ctx) : Promise.resolve([]),
    can(ctx, "ai.use") ? listConversations(ctx, 6).catch(() => []) : Promise.resolve([]),
  ]);
  // Navigation filtrée par permissions : aucun lien vers un module non autorisé ou non développé.
  // Portail client : espace dédié, sans les modules internes de l'entreprise.
  const clientItems: NavItem[] = [
    { module: "reglages", href: "/portal", label: "Mon espace", icon: "home" },
    { module: "reglages", href: "/messages", label: "Messages", icon: "message", badge: unreadMessages || undefined },
    { module: "reglages", href: "/notifications", label: "Notifications", icon: "bell", badge: unread.n || undefined },
    { module: "reglages", href: "/settings/security", label: "Mon compte", icon: "settings" },
  ];
  // Sept modules : la première page de chacun est celle qu'ouvre le menu, les autres sont ses onglets (components/nav.tsx).
  const inOffice = can(ctx, "clients.read");
  const staffItems: NavItem[] = [
    { module: "assistant", href: "/", label: can(ctx, "ai.use") ? "Assistant" : "Accueil", icon: can(ctx, "ai.use") ? "sparkles" : "home" },
    can(ctx, "inbox.read") && { module: "messages", href: "/inbox", label: "Boîte de réception", icon: "inbox", badge: unreadInbox || undefined },
    can(ctx, "messaging.read") && { module: "messages", href: "/messages", label: "Équipe", icon: "message", badge: unreadMessages || undefined },
    canCall(ctx) && { module: "messages", href: "/messages/appels", label: "Appels", icon: "phone" },
    can(ctx, "sites.read") && { module: "chantiers", href: "/sites", label: "Tous les chantiers", icon: "hardhat" },
    ctx.role !== "subcontractor" && (["documents.write", "expenses.write", "stock.read"] as const).some((p) => can(ctx, p)) && { module: "chantiers", href: "/scanner", label: "Scanner", icon: "scan" },
    ctx.role !== "subcontractor" && can(ctx, "documents.read") && { module: "chantiers", href: "/sites/drawings", label: "Plans et 3D", icon: "cube" },
    canCapture(ctx) && { module: "chantiers", href: "/capture", label: "Montrer et dire", icon: "capture" },
    can(ctx, "documents.read") && { module: "chantiers", href: "/documents", label: "Documents", icon: "folder" },
    (canControl(ctx) || canRisks(ctx)) && { module: "chantiers", href: "/a-surveiller", label: "À surveiller", icon: "risk", badge: highRisks || undefined },
    canPassport(ctx) && { module: "chantiers", href: "/passeports", label: "Passeports", icon: "building" },
    canDispute(ctx) && { module: "chantiers", href: "/litiges", label: "Litiges", icon: "dispute" },
    !inOffice && can(ctx, "time.read") && { module: "equipe", href: "/time", label: "Mes heures", icon: "clock" },
    can(ctx, "tasks.read") && { module: "equipe", href: "/planning", label: "Planning", icon: "calendar" },
    can(ctx, "team.read") && { module: "equipe", href: "/team", label: "Équipes", icon: "team" },
    can(ctx, "absences.read") && { module: "equipe", href: "/team/absences", label: "Absences", icon: "calendarOff", badge: pendingAbs || undefined },
    inOffice && can(ctx, "time.read") && { module: "equipe", href: "/time", label: "Pointage", icon: "clock" },
    { module: "equipe", href: "/field", label: "Terrain", icon: "smartphone" },
    can(ctx, "clients.read") && { module: "clients", href: "/clients", label: "Clients", icon: "users" },
    can(ctx, "quotes.read") && { module: "clients", href: "/quotes", label: "Devis", icon: "file" },
    can(ctx, "invoices.read") && { module: "clients", href: "/invoices", label: "Factures", icon: "receipt" },
    can(ctx, "prospects.read") && { module: "clients", href: "/prospects", label: "Prospection", icon: "target" },
    can(ctx, "prospects.read") && { module: "clients", href: "/avis", label: "Avis Google", icon: "star" },
    can(ctx, "prospects.read") && { module: "clients", href: "/publications", label: "Réseaux sociaux", icon: "megaphone" },
    canWebsite(ctx) && !(await nativeApp()) && { module: "clients", href: "/site-web", label: "Mon site web", icon: "globe" },
    can(ctx, "finance.read") && { module: "argent", href: "/finance", label: "Finances", icon: "chart" },
    grantOf(ctx, "finance.read")?.scope === "all" && { module: "argent", href: "/finance/cash", label: "Trésorerie", icon: "receipt" },
    grantOf(ctx, "finance.read")?.scope === "all" && { module: "argent", href: "/simulations", label: "Simulations", icon: "scale" },
    canConnect(ctx) && { module: "materiel", href: "/connect", label: "Connect", icon: "connect" },
    can(ctx, "stock.read") && { module: "materiel", href: "/stock", label: "Stock et achats", icon: "package" },
    can(ctx, "stock.read") && ctx.role !== "subcontractor" && { module: "materiel", href: "/materiaux", label: "Matériaux et déchets", icon: "recycle" },
    { module: "reglages", href: "/settings", label: "Paramètres", icon: "settings" },
    { module: "reglages", href: "/aide", label: "Aide", icon: "help" },
  ].filter(Boolean) as NavItem[];
  const items = ctx.role === "client" ? clientItems : staffItems;

  // Pages gardées d'avance sur l'appareil pour un chantier sans réseau (public/sw.js). Les pages d'argent ne le sont qu'une fois ouvertes.
  const prepare = ctx.role === "client" ? [] : [
    "/field",
    ...(canControl(ctx) ? ["/a-surveiller", "/a-surveiller?vue=documents", "/a-surveiller?vue=avancement", ...sites.slice(0, 6).flatMap((s) => [`/sites/${s.id}/controle`, `/sites/${s.id}/controle?tab=travaux`])] : []),
    ...(ctx.role !== "subcontractor" && can(ctx, "sites.read") ? ["/memoire"] : []),
    ...(can(ctx, "stock.read") && ctx.role !== "subcontractor" ? ["/materiaux", ...sites.slice(0, 6).flatMap((s) => [`/materiaux?site=${s.id}`, `/materiaux?tab=dechets&site=${s.id}`])] : []),
    ...(ctx.role !== "subcontractor" && can(ctx, "sites.read") ? sites.slice(0, 6).map((s) => `/sites/${s.id}/quality`) : []),
    ...(canRisks(ctx) ? ["/a-surveiller?vue=risques"] : []),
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
      <aside className="border-r border-line bg-side sticky top-0 hidden h-screen w-62 shrink-0 self-start flex-col px-3 pb-4 pt-[calc(1rem+var(--safe-top))] md:flex">
        <div className="mb-4 flex items-center gap-2.5 px-1.5">
          <span aria-hidden className="flex h-9 w-9 shrink-0 items-center justify-center rounded-[11px] brand-fill text-base font-bold">{initial}</span>
          <div className="min-w-0">
            <div className="truncate text-sm font-semibold">{ctx.companyName}</div>
            <div className="text-xs text-muted">BTP IA</div>
          </div>
          <BellLink unread={unread.n} className="ml-auto h-9 w-9 rounded-xl" />
        </div>
        <div className="-mx-1 relative min-h-0 flex-1 overflow-y-auto overscroll-contain px-1">
          <Nav items={items} talks={talks.length ? talks.map((t) => ({ id: t.id, title: t.title ?? "Conversation" })) : undefined} />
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
      <ModuleFrame items={ctx.role === "client" ? [] : items} className="module-page flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-20 flex items-center gap-2.5 border-b border-line bg-canvas/85 px-4 pb-2 pt-[calc(0.5rem+var(--safe-top))] backdrop-blur-md md:hidden">
          <span aria-hidden className="flex h-8 w-8 shrink-0 items-center justify-center rounded-[10px] brand-fill text-sm font-bold">{initial}</span>
          <span className="min-w-0 flex-1 truncate text-sm font-semibold">{ctx.companyName}</span>
          <BellLink unread={unread.n} className="h-10 w-10 rounded-xl" />
        </header>
        <Nav items={items} mobile footer={<div className="mt-3 space-y-2 border-t border-line pt-3">{switcher}<ThemeToggle className="w-full" /><form action={logoutAction}><button className="press flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-sm text-ink-2 hover:bg-soft"><LogOut size={18} strokeWidth={1.8} className="text-muted" aria-hidden />Se déconnecter</button></form></div>} />
        <main id="contenu" tabIndex={-1} className="mx-auto w-full max-w-[88rem] flex-1 px-4 pb-[calc(6rem+var(--safe-bottom))] pt-5 md:px-8 md:pb-32 md:pt-7">
          {trial && <p role="status" className="mb-4 flex flex-wrap items-center gap-x-4 gap-y-1 rounded-xl border border-line bg-soft px-4 py-3 text-sm"><span>Essai gratuit jusqu&apos;au {dateFr(ctx.trialEndsAt)}. Rien n&apos;est effacé ensuite.</span><Link href="/settings/billing" className="font-medium underline underline-offset-4">Choisir ma formule</Link></p>}
          {ctx.role !== "client" && <OfflineBar owner={`${ctx.userId}:${ctx.companyId}`} renderedAt={new Date().toISOString()} prepare={prepare} />}
          <EmojiSystem apple={/iPhone|iPad|iPod|Macintosh/.test((await headers()).get("user-agent") ?? "")}>{children}</EmojiSystem>
          {ctx.role !== "client" && can(ctx, "ai.use") && <AssistantDock />}
        </main>
      </ModuleFrame>
      <LiveUpdates />
      <AppBadge count={unread.n} />
      {canCall(ctx) && <CallCenter />}
      {(await nativeApp()) && can(ctx, "ai.use") && !ctx.aiConsent && aiRecipients().length > 0 && <AiConsent providers={aiRecipients()} />}
      {can(ctx, "ai.use") && ctx.role !== "client" && <VoiceTalk ready={aiConfigured()} server={speechConfigured()} natural={voiceConfigured()} leader={ctx.role === "owner"} confidence={{ groups: trustGroups(ctx), trust: ctx.trust }} />}
      {can(ctx, "ai.use") && <ChatPanel team={!can(ctx, "finance.read")} confidence={{ groups: trustGroups(ctx), trust: ctx.trust }} />}
    </div>
  );
}
