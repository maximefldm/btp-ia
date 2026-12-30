import Link from "@/components/link";
import { notFound } from "next/navigation";
import { desc, eq } from "drizzle-orm";
import type { Ctx } from "@/server/permissions";
import { requireCtx } from "@/server/auth/session";
import { can } from "@/server/permissions";
import { CORE_MODULES, MODULES, ROLE_LABELS, type Role } from "@/server/permissions/catalog";
import { db } from "@/server/db";
import { companies, memberships, users } from "@/server/db/schema";
import { listSites } from "@/server/services/sites";
import { delaysOf } from "@/server/services/reminders";
import { ActionForm } from "@/components/action-form";
import { InviteTeam } from "@/components/invite-team";
import { AddPanel } from "@/components/add-panel";
import { RadioCards } from "@/components/radio-cards";
import { Avatar, Badge, Card, Field, PageHeader, Select } from "@/components/ui";
import { saveReminderDelaysAction } from "@/app/_actions/billing";
import { saveSignSmsAction } from "@/app/_actions/signing";
import { inviteAction, saveAutonomyAction, saveLegalAction, saveModulesAction, saveSettingsAction } from "@/app/_actions/admin";

const boss = (ctx: Ctx) => ["owner", "admin"].includes(ctx.role);
/** Une rubrique = une page. L'adresse sert aussi de lien depuis le reste de l'application. */
const PAGES: Record<string, { title: string; subtitle: string; open: (ctx: Ctx) => boolean; body: (p: { ctx: Ctx }) => React.ReactNode | Promise<React.ReactNode> }> = {
  entreprise: { title: "Votre entreprise", subtitle: "Ces informations s'impriment sur vos devis et vos factures.", open: (c) => can(c, "admin.settings"), body: Company },
  mentions: { title: "Mentions des devis et factures", subtitle: "Obligatoires pour vos travaux. À remplir une seule fois.", open: (c) => can(c, "admin.settings"), body: Legal },
  relances: { title: "Relances et signature", subtitle: "Comment vos clients sont relancés, et comment ils signent.", open: boss, body: Reminders },
  modules: { title: "Ce que vous utilisez", subtitle: "Ce que vous masquez disparaît pour tout le monde. Rien n'est effacé.", open: (c) => can(c, "admin.settings"), body: Modules },
  autonomie: { title: "Liberté de l'IA", subtitle: "Pour toute l'entreprise. Chacun peut ensuite régler son propre assistant.", open: (c) => can(c, "ai.configure"), body: Autonomy },
  membres: { title: "Membres et invitations", subtitle: "Les personnes qui ont accès à l'application.", open: (c) => can(c, "admin.users"), body: Members },
};
type Props = { params: Promise<{ rubrique: string }> };
const pageOf = async (p: Props["params"]) => { const k = (await p).rubrique; return Object.hasOwn(PAGES, k) ? PAGES[k] : null; };

export async function generateMetadata({ params }: Props) {
  return { title: (await pageOf(params))?.title ?? "Paramètres" };
}
export default async function SettingsSection({ params }: Props) {
  const ctx = await requireCtx();
  const page = await pageOf(params);
  if (!page?.open(ctx)) notFound();
  return (
    <>
      <PageHeader title={page.title} subtitle={page.subtitle} />
      <div className="max-w-4xl space-y-4">{await page.body({ ctx })}</div>
    </>
  );
}

const More = ({ title, hint, children }: { title: string; hint?: string; children: React.ReactNode }) => (
  <details className="rounded-2xl border border-line sm:col-span-2">
    <summary className="cursor-pointer p-4 font-semibold">{title}{hint && <span className="ml-2 text-sm font-normal text-ink-2">{hint}</span>}</summary>
    <div className="grid gap-4 px-4 pb-4 sm:grid-cols-2">{children}</div>
  </details>
);

async function Company({ ctx }: { ctx: Ctx }) {
  const [c] = await db.select().from(companies).where(eq(companies.id, ctx.companyId));
  return (
    <Card>
      <ActionForm action={saveSettingsAction} className="grid gap-4 sm:grid-cols-2 [&>div:last-child]:mt-0">
        <Field label="Nom" name="name" defaultValue={c.name} required className="sm:col-span-2" />
        <Field label="SIRET" name="siret" defaultValue={c.siret ?? ""} />
        <Field label="Téléphone" name="phone" defaultValue={c.phone ?? ""} />
        <Field label="Adresse" name="address" defaultValue={c.address ?? ""} className="sm:col-span-2" />
        <Field label="Email" name="email" defaultValue={c.email ?? ""} className="sm:col-span-2" />
        <More title="TVA, paiement et brief du matin" hint="déjà réglés">
          <Field label="N° TVA" name="vatNumber" defaultValue={c.vatNumber ?? ""} />
          <Field label="TVA par défaut (%)" name="defaultVatRate" defaultValue={String(ctx.settings.defaultVatRate ?? 20)} />
          <Field label="Délai de paiement (jours, 60 au plus)" name="paymentTermsDays" defaultValue={String(ctx.settings.paymentTermsDays ?? 30)} />
          <Field label="Heure du brief quotidien" name="dailyBriefHour" type="number" min={0} max={23} defaultValue={String(ctx.settings.dailyBriefHour ?? 7)} />
        </More>
        <span hidden />
      </ActionForm>
    </Card>
  );
}

function Legal({ ctx }: { ctx: Ctx }) {
  const l = ctx.settings.legal ?? {};
  return (
    <Card>
      <span id="mentions" className="block scroll-mt-20" />
      <ActionForm action={saveLegalAction} className="grid gap-4 sm:grid-cols-2">
        <Field label="Forme juridique" name="legalForm" placeholder="SARL, SAS, EI…" defaultValue={l.legalForm ?? ""} maxLength={40} />
        <Field label="Capital" name="capital" placeholder="10 000 €" defaultValue={l.capital ?? ""} maxLength={40} />
        <Field label="RCS ou RM" name="rcs" placeholder="RCS Lyon 123 456 789" defaultValue={l.rcs ?? ""} maxLength={120} className="sm:col-span-2" />
        <Field label="Assureur décennale" name="insurer" defaultValue={l.insurer ?? ""} maxLength={200} />
        <Field label="N° de contrat" name="insurancePolicy" defaultValue={l.insurancePolicy ?? ""} maxLength={80} />
        <Field label="Couverture géographique" name="insuranceCoverage" placeholder="France métropolitaine" defaultValue={l.insuranceCoverage ?? ""} maxLength={200} className="sm:col-span-2" />
        <Field label="IBAN" name="iban" defaultValue={l.iban ?? ""} maxLength={40} className="sm:col-span-2" />
        <Field label="Médiateur de la consommation" name="mediator" placeholder="Nom, adresse, site internet" hint="Obligatoire si vous travaillez pour des particuliers. Jusqu'à 15 000 € d'amende." defaultValue={l.mediator ?? ""} maxLength={300} className="sm:col-span-2" />
        <More title="TVA et retards de paiement">
          <label className="flex items-center gap-2 text-sm sm:col-span-2"><input type="checkbox" name="vatExempt" value="1" defaultChecked={!!l.vatExempt} /> TVA non applicable (franchise en base)</label>
          <label className="flex items-center gap-2 text-sm sm:col-span-2"><input type="checkbox" name="vatOnDebits" value="1" defaultChecked={!!l.vatOnDebits} /> J&apos;ai choisi de payer la TVA d&apos;après les débits</label>
          <Field label="Pénalités de retard" name="latePenaltyRate" placeholder="3 fois le taux d'intérêt légal" defaultValue={l.latePenaltyRate ?? ""} maxLength={200} className="sm:col-span-2" />
        </More>
        <More title="Prix du devis, label RGE et déchets">
          <Field label="Prix d'un devis" name="quoteFee" placeholder="Vide = gratuit" defaultValue={l.quoteFee ?? ""} maxLength={200} />
          <Field label="Label RGE" name="rge" placeholder="Qualibat n° 12345, jusqu'au 30/06/2028" defaultValue={l.rge ?? ""} maxLength={200} />
          <Field label="Où vont vos déchets" name="wasteSite" placeholder="Déchetterie pro de Vénissieux, 12 rue…" defaultValue={l.wasteSite ?? ""} maxLength={300} />
          <Field label="Tri et enlèvement" name="wasteMethod" placeholder="Triés sur place, emportés par nos soins" defaultValue={l.wasteMethod ?? ""} maxLength={300} />
        </More>
      </ActionForm>
    </Card>
  );
}

function Reminders({ ctx }: { ctx: Ctx }) {
  const d = delaysOf(ctx);
  return (
    <>
      <Card title="Quand un client ne paie pas">
        <p className="mb-4 text-[15px]">Les deux premières relances partent seules de votre boîte mail. La mise en demeure attend toujours votre relecture.</p>
        <ActionForm action={saveReminderDelaysAction}>
          <ol className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {([["1", "Un rappel aimable", "first", 1, 90, d.first], ["2", "Une relance ferme", "second", 2, 120, d.second], ["3", "La mise en demeure", "notice", 3, 180, d.notice], ["4", "Le délai laissé", "deadline", 8, 60, d.deadline]] as const).map(([n, t, name, min, max, v]) => (
              <li key={name} className="rounded-2xl border border-line bg-soft p-4">
                <span aria-hidden className="tile mb-2 flex h-8 w-8 items-center justify-center rounded-full text-sm font-bold">{n}</span>
                <label className="block"><span className="block font-semibold leading-tight">{t}</span>
                  <span className="mt-3 flex items-center gap-2"><input name={name} type="number" required min={min} max={max} defaultValue={v} className="w-20 rounded-xl border border-line-2 bg-paper px-3 py-2 text-lg font-semibold tabular-nums" /><span className="text-sm text-ink-2">{name === "deadline" ? "jours pour payer" : "jours après l'échéance"}</span></span>
                </label>
              </li>
            ))}
          </ol>
        </ActionForm>
      </Card>
      <Card title="Signature en ligne des devis">
        <p className="mb-3 text-[15px]">Le client reçoit son code par email, gratuitement.</p>
        <ActionForm action={saveSignSmsAction}>
          <label className="flex items-start gap-2 text-sm">
            <input type="checkbox" name="signSms" value="1" defaultChecked={!!ctx.settings.signSms} className="mt-1 shrink-0" />
            <span>Proposer aussi le code par SMS. Il part de votre numéro BTP IA, à demander dans <Link href="/settings/connections" className="underline">Connexions</Link>.</span>
          </label>
        </ActionForm>
      </Card>
    </>
  );
}

function Modules({ ctx }: { ctx: Ctx }) {
  const off = ctx.settings.disabledModules ?? [];
  return (
    <Card>
      <ActionForm action={saveModulesAction}>
        <div className="grid gap-3 sm:grid-cols-2">
          {MODULES.filter((m) => !CORE_MODULES.includes(m.key)).map((m) => {
            const byPlan = ctx.disabledModules.has(m.key) && !off.includes(m.key);
            return (
              <label key={m.key} className="flex cursor-pointer items-center gap-3 rounded-2xl border border-line-2 p-4 has-checked:border-brand has-checked:bg-accent-soft">
                <input type="checkbox" name="modules" value={m.key} defaultChecked={!off.includes(m.key)} disabled={byPlan} className="h-5 w-5 accent-[var(--color-brand)]" />
                <span className="font-semibold">{m.label}{byPlan && <span className="block text-xs font-normal text-ink-2">Non inclus dans votre formule</span>}</span>
              </label>
            );
          })}
        </div>
      </ActionForm>
    </Card>
  );
}

const AGENTS: [string, string][] = [["clients", "Clients et chantiers"], ["planning", "Planning et tâches"], ["team", "Équipes"], ["billing", "Devis et factures"], ["finance", "Dépenses"], ["stock", "Stock et commandes"], ["documents", "Documents"], ["messaging", "Messages"], ["ai", "Mémoire et alertes"], ["sales", "Prospection"]];
const LEVELS = [{ value: "1", label: "Elle conseille" }, { value: "2", label: "Elle prépare, je valide" }, { value: "3", label: "Elle agit seule" }];
function Autonomy({ ctx }: { ctx: Ctx }) {
  const a = ctx.settings.autonomy ?? {};
  return (
    <Card>
      <ActionForm action={saveAutonomyAction}>
        <RadioCards name="chat" legend="Quand vous demandez quelque chose à l'assistant, que peut-il faire ?" defaultValue={String(a.chat ?? 3)} options={[
          { value: "3", title: "Le faire tout de suite", text: "Le plus rapide. Il crée le devis, le rendez-vous, la commande, et vous montre le résultat." },
          { value: "2", title: "Le préparer, je valide", text: "Tout est prêt, rien ne se fait sans votre accord." },
          { value: "1", title: "Seulement me conseiller", text: "Il répond et propose. Vous faites vous-même." },
        ]} />
        <p className="mt-3 text-sm">Dans tous les cas, il demande avant de supprimer, d&apos;envoyer une facture ou d&apos;enregistrer un paiement.</p>
        <div className="mt-6 space-y-3">
          <More title="Quand l'IA travaille seule en arrière-plan" hint="sujet par sujet">
            {AGENTS.map(([k, label]) => <Select key={k} label={label} name={k} defaultValue={String(a[k] ?? 2)} options={LEVELS} />)}
          </More>
          <More title="Limiter pour certaines personnes" hint="selon leur rôle">
            {Object.entries(ROLE_LABELS).filter(([r]) => r !== "client").map(([r, label]) => <Select key={r} label={label} name={`role_${r}`} defaultValue={String(ctx.settings.autonomyRoles?.[r] ?? 3)} options={[LEVELS[0], LEVELS[1], { value: "3", label: "Pas de limite de plus" }]} />)}
          </More>
          <input type="hidden" name="autoReviewShown" value="1" />
          <label className="flex items-start gap-3 rounded-2xl border border-line p-4 text-sm"><input type="checkbox" name="autoReviewSites" defaultChecked={!!ctx.settings.autoReviewSites} className="mt-0.5 h-5 w-5 accent-[var(--color-brand)]" /><span><span className="block font-semibold">Comparer chaque jour les nouveaux documents des chantiers</span><span className="text-ink-2">L&apos;IA repère ce qui ne colle pas. Utilise vos crédits IA.</span></span></label>
        </div>
      </ActionForm>
    </Card>
  );
}

async function Members({ ctx }: { ctx: Ctx }) {
  const [members, sites] = await Promise.all([
    db.select({ id: memberships.id, role: memberships.role, status: memberships.status, name: users.name, email: users.email }).from(memberships).innerJoin(users, eq(users.id, memberships.userId)).where(eq(memberships.companyId, ctx.companyId)).orderBy(desc(memberships.createdAt)),
    listSites(ctx, {}),
  ]);
  const roles = ["site_manager", "worker", "office", "subcontractor", "client", ...(ctx.role === "owner" ? ["admin"] : [])] as Role[];
  return (
    <>
      <div className="flex flex-wrap gap-2.5">
      {can(ctx, "team.write") && <InviteTeam className="press inline-flex min-h-11 items-center gap-2 rounded-xl bg-brand px-4 font-semibold text-brand-ink" />}
      <AddPanel label="Inviter un client, ou par email" variant="secondary" intro="Vous recevez un lien à lui transmettre, valable 7 jours." keepOpen>
        <ActionForm action={inviteAction} submit="Créer l'invitation" className="space-y-4">
          <Field label="Son email" name="email" type="email" required />
          <Select label="Son rôle" name="role" options={roles.map((r) => ({ value: r, label: ROLE_LABELS[r] }))} />
          {sites.length > 0 && <Select label="Chantiers partagés (sous-traitant, client)" name="siteIds" multiple options={sites.map((s) => ({ value: s.id, label: s.name }))} />}
        </ActionForm>
      </AddPanel>
      </div>
      <ul className="grid gap-3 sm:grid-cols-2">
        {members.map((m) => (
          <li key={m.id} className="card flex items-center gap-3 p-4">
            <Avatar name={m.name} />
            <span className="min-w-0 flex-1"><span className="block truncate font-semibold">{m.name}</span><span className="block truncate text-sm text-ink-2">{m.email}</span></span>
            {m.status === "active" ? <Badge>{ROLE_LABELS[m.role as Role]}</Badge> : <Badge tone="red">Accès coupé</Badge>}
          </li>
        ))}
      </ul>
    </>
  );
}
