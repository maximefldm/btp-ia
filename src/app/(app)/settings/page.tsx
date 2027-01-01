import Link from "@/components/link";
import { and, count, eq } from "drizzle-orm";
import { Bell, BookOpen, Bot, Building2, CreditCard, Database, Download, FileText, LayoutGrid, LifeBuoy, Lock, Plug, ReceiptText, Scale, ScrollText, ShieldCheck, Smartphone, Sparkles, TimerReset, Users, Zap } from "lucide-react";
import { requireCtx } from "@/server/auth/session";
import { can } from "@/server/permissions";
import { CORE_MODULES, MODULES } from "@/server/permissions/catalog";
import { db } from "@/server/db";
import { companies, memberships } from "@/server/db/schema";
import { nativeApp } from "@/server/lib/native";
import { delaysOf } from "@/server/services/reminders";
import { canWatch } from "@/server/services/watch";
import { InstallCard } from "@/components/install-app";
import { PageHeader } from "@/components/ui";

export const metadata = { title: "Paramètres" };

const LEVEL = { 1: "Elle conseille", 2: "Elle prépare, vous validez", 3: "Elle agit seule" } as const;
type Tile = { href: string; icon: typeof Bell; title: string; state: string; todo?: boolean; file?: boolean };

/** Sommaire : chaque carte dit où l'on en est et ouvre une page qui ne parle que de ça. */
export default async function SettingsPage() {
  const ctx = await requireCtx();
  const boss = ["owner", "admin"].includes(ctx.role), admin = can(ctx, "admin.settings"), native = await nativeApp();
  const [[company], [people]] = await Promise.all([
    db.select({ name: companies.name, siret: companies.siret }).from(companies).where(eq(companies.id, ctx.companyId)),
    db.select({ n: count() }).from(memberships).where(and(eq(memberships.companyId, ctx.companyId), eq(memberships.status, "active"))),
  ]);
  const legal = ctx.settings.legal ?? {}, delays = delaysOf(ctx);
  const missing = [!legal.legalForm && "forme juridique", !legal.insurer && "assurance", !legal.iban && "IBAN"].filter(Boolean);
  const off = new Set(ctx.settings.disabledModules ?? []);
  const optional = MODULES.filter((m) => !CORE_MODULES.includes(m.key));
  const groups: { title: string; module: string; tiles: (Tile | false)[] }[] = [
    { title: "Votre entreprise", module: "chantiers", tiles: [
      admin && { href: "/settings/entreprise", icon: Building2, title: "Entreprise", state: company.siret ? company.name : "Le SIRET manque", todo: !company.siret },
      admin && { href: "/settings/mentions", icon: FileText, title: "Mentions des devis et factures", state: missing.length ? `À compléter : ${missing.join(", ")}` : "Complètes", todo: missing.length > 0 },
      admin && { href: "/settings/modules", icon: LayoutGrid, title: "Ce que vous utilisez", state: `${optional.filter((m) => !off.has(m.key)).length} modules sur ${optional.length}` },
      admin && { href: "/settings/connections", icon: Plug, title: "Connexions", state: "Email, agenda, téléphone, réseaux" },
    ] },
    { title: "Votre équipe", module: "equipe", tiles: [
      can(ctx, "admin.users") && { href: "/settings/membres", icon: Users, title: "Membres et invitations", state: `${people.n} personne${people.n > 1 ? "s" : ""} dans l'application` },
      can(ctx, "admin.permissions") && { href: "/settings/permissions", icon: ShieldCheck, title: "Qui a le droit de quoi", state: "Par rôle et par personne" },
      can(ctx, "audit.read") && { href: "/settings/audit", icon: ScrollText, title: "Journal", state: "Qui a fait quoi, et quand" },
    ] },
    { title: "L'assistant et l'IA", module: "assistant", tiles: [
      can(ctx, "ai.use") && { href: "/settings/assistant", icon: Sparkles, title: "Mon assistant", state: "Ce qu'il fait seul, ce qu'il retient" },
      can(ctx, "ai.configure") && { href: "/settings/autonomie", icon: Bot, title: "Liberté de l'IA", state: LEVEL[(ctx.settings.autonomy?.chat ?? 3) as 1 | 2 | 3] },
      can(ctx, "automations.read") && { href: "/automations", icon: Zap, title: "Automatisations", state: "Ce qui part tout seul" },
      can(ctx, "ai.use") && { href: "/agents", icon: Bot, title: "Agents IA", state: "Leur travail, un par un" },
      ctx.role !== "subcontractor" && can(ctx, "sites.read") && { href: "/memoire", icon: BookOpen, title: "Mémoire de l'entreprise", state: "Les leçons de vos chantiers" },
      canWatch(ctx) && { href: "/vigie", icon: Scale, title: "Vigie réglementaire", state: "Les règles qui changent pour vous" },
    ] },
    { title: "L'argent", module: "argent", tiles: [
      boss && { href: "/settings/relances", icon: TimerReset, title: "Relances et signature", state: `Rappel après ${delays.first} jours, relance à ${delays.second}` },
      ctx.role === "owner" && { href: "/settings/payments", icon: CreditCard, title: "Paiement des factures", state: "Carte, virement, plusieurs fois" },
      ctx.role === "owner" && !native && { href: "/settings/billing", icon: ReceiptText, title: "Abonnement BTP IA", state: "Votre formule et vos factures" },
    ] },
    { title: "Vous", module: "messages", tiles: [
      { href: "/settings/security", icon: Lock, title: "Sécurité du compte", state: "Mot de passe et appareils" },
      { href: "/settings/notifications", icon: Bell, title: "Notifications", state: "Ce qui vous prévient, et comment" },
      ctx.role !== "client" && { href: "/settings/appareil", icon: Smartphone, title: "Cet appareil", state: "Travailler sans réseau, code, téléphone perdu" },
      admin && { href: "/settings/privacy", icon: Database, title: "Données personnelles", state: "Demandes, durées de conservation" },
      ctx.role === "owner" && { href: "/api/export/company", icon: Download, title: "Exporter les données", state: "Tout, dans un fichier", file: true },
      { href: "/aide", icon: LifeBuoy, title: "Aide et contact", state: "Poser une question, nous écrire" },
    ] },
  ];
  return (
    <>
      <PageHeader title="Paramètres" subtitle="Choisissez un sujet. Vous pouvez aussi demander à l'assistant : « change mon délai de paiement »." />
      <div className="space-y-8">
        {groups.map((g) => {
          const tiles = g.tiles.filter((t) => t !== false);
          return tiles.length > 0 && (
            <section key={g.title} data-module={g.module} aria-label={g.title}>
              <h2 className="mb-3 text-lg font-semibold">{g.title}</h2>
              <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
                {tiles.map((t) => {
                  const inner = <>
                    <span aria-hidden className="tile-module flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl"><t.icon size={22} /></span>
                    <span className="min-w-0"><span className="block font-semibold leading-tight">{t.title}</span><span className={`mt-1 block text-sm ${t.todo ? "font-medium text-warn" : "text-ink-2"}`}>{t.state}</span></span>
                  </>;
                  const look = "card press flex h-full items-center gap-4 p-4 hover:border-line-2 hover:bg-soft";
                  return <li key={t.href}>{t.file ? <a href={t.href} className={look}>{inner}</a> : <Link href={t.href} className={look}>{inner}</Link>}</li>;
                })}
              </ul>
            </section>
          );
        })}
        <InstallCard />
      </div>
    </>
  );
}
