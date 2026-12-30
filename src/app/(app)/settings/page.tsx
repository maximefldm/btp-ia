import Link from "@/components/link";
import { desc, eq } from "drizzle-orm";
import { requireCtx } from "@/server/auth/session";
import { can } from "@/server/permissions";
import { CORE_MODULES, MODULES, ROLE_LABELS, type Role } from "@/server/permissions/catalog";
import { db } from "@/server/db";
import { companies, memberships, users } from "@/server/db/schema";
import { listSites } from "@/server/services/sites";
import { ActionForm } from "@/components/action-form";
import { InstallCard } from "@/components/install-app";
import { Card, Field, PageHeader, Select } from "@/components/ui";
import { saveReminderDelaysAction } from "@/app/_actions/billing";
import { saveSignSmsAction } from "@/app/_actions/signing";
import { nativeApp } from "@/server/lib/native";
import { delaysOf } from "@/server/services/reminders";
import { inviteAction, saveAutonomyAction, saveLegalAction, saveModulesAction, saveSettingsAction } from "@/app/_actions/admin";

export const metadata = { title: "Paramètres" };

const AUTONOMY_KEYS: [string, string][] = [
  ["chat", "Demandes directes dans le chat"],
  ["clients", "Agents : clients et chantiers"],
  ["planning", "Agents : planning et tâches"],
  ["team", "Agents : équipes"],
  ["billing", "Agents : devis et factures"],
  ["finance", "Agents : dépenses"],
  ["stock", "Agents : stock et commandes"],
  ["documents", "Agents : documents"],
  ["messaging", "Agents : messages"],
  ["ai", "Agents : mémoire et alertes"],
  ["sales", "Agents : prospection"],
];

export default async function SettingsPage() {
  const ctx = await requireCtx();
  const delays = delaysOf(ctx), native = await nativeApp();
  const [company] = await db.select().from(companies).where(eq(companies.id, ctx.companyId));
  const members = can(ctx, "admin.users")
    ? await db.select({ id: memberships.id, role: memberships.role, status: memberships.status, name: users.name, email: users.email }).from(memberships).innerJoin(users, eq(users.id, memberships.userId)).where(eq(memberships.companyId, ctx.companyId)).orderBy(desc(memberships.createdAt))
    : [];
  const sites = can(ctx, "admin.users") ? await listSites(ctx, {}) : [];
  const a = ctx.settings.autonomy ?? {};
  const legal = ctx.settings.legal ?? {};
  return (
    <>
      <PageHeader title="Paramètres" actions={
          <div className="flex flex-wrap gap-2">
            {can(ctx, "admin.permissions") && <Link href="/settings/permissions" className="press rounded-lg border border-line bg-paper px-3.5 py-2 text-sm">Permissions</Link>}
            {can(ctx, "audit.read") && <Link href="/settings/audit" className="press rounded-lg border border-line bg-paper px-3.5 py-2 text-sm">Journal</Link>}
            {can(ctx, "admin.settings") && <Link href="/settings/connections" className="press rounded-lg border border-line bg-paper px-3.5 py-2 text-sm">Connexions</Link>}
            {can(ctx, "admin.settings") && <Link href="/settings/privacy" className="press rounded-lg border border-line bg-paper px-3.5 py-2 text-sm">Données personnelles</Link>}
            <Link href="/aide" className="press rounded-lg border border-line bg-paper px-3.5 py-2 text-sm">Aide et contact</Link>
            {ctx.role === "owner" && <Link href="/settings/payments" className="press rounded-lg border border-line bg-paper px-3.5 py-2 text-sm">Paiement des factures</Link>}
            {ctx.role === "owner" && !native && <Link href="/settings/billing" className="press rounded-lg border border-line bg-paper px-3.5 py-2 text-sm">Abonnement</Link>}
            {ctx.role === "owner" && <a href="/api/export/company" className="press rounded-lg border border-line bg-paper px-3.5 py-2 text-sm">Exporter les données</a>}
            {can(ctx, "ai.use") && <Link href="/settings/assistant" className="press rounded-lg border border-line bg-paper px-3.5 py-2 text-sm">Assistant</Link>}
            <Link href="/settings/notifications" className="press rounded-lg border border-line bg-paper px-3.5 py-2 text-sm">Notifications</Link>
            {ctx.role !== "client" && <Link href="/settings/appareil" className="press rounded-lg border border-line bg-paper px-3.5 py-2 text-sm">Cet appareil, hors ligne</Link>}
            <Link href="/settings/security" className="press rounded-lg border border-line bg-paper px-3.5 py-2 text-sm">Sécurité du compte</Link>
          </div>
        } />
      <div className="grid gap-4 lg:grid-cols-2">
        {can(ctx, "admin.settings") && (
          <Card title="Entreprise">
            <ActionForm action={saveSettingsAction} className="grid gap-3 sm:grid-cols-2">
              <Field label="Nom" name="name" defaultValue={company.name} required className="sm:col-span-2" />
              <Field label="SIRET" name="siret" defaultValue={company.siret ?? ""} />
              <Field label="N° TVA" name="vatNumber" defaultValue={company.vatNumber ?? ""} />
              <Field label="Adresse" name="address" defaultValue={company.address ?? ""} className="sm:col-span-2" />
              <Field label="Téléphone" name="phone" defaultValue={company.phone ?? ""} />
              <Field label="Email" name="email" defaultValue={company.email ?? ""} />
              <Field label="TVA par défaut (%)" name="defaultVatRate" defaultValue={String(ctx.settings.defaultVatRate ?? 20)} />
              <Field label="Délai de paiement (jours, 60 au plus)" name="paymentTermsDays" defaultValue={String(ctx.settings.paymentTermsDays ?? 30)} />
              <Field label="Heure du brief quotidien" name="dailyBriefHour" type="number" min={0} max={23} defaultValue={String(ctx.settings.dailyBriefHour ?? 7)} />
            </ActionForm>
          </Card>
        )}
        {["owner", "admin"].includes(ctx.role) && (
          <Card title="Relances des factures impayées">
            <p className="mb-3 text-sm">Les deux premières partent seules de votre boîte mail. La mise en demeure attend toujours votre relecture.</p>
            <ActionForm action={saveReminderDelaysAction} className="grid gap-3 sm:grid-cols-2">
              <Field label="Rappel (jours après l'échéance)" name="first" type="number" min={1} max={90} required defaultValue={delays.first} />
              <Field label="Relance ferme (jours)" name="second" type="number" min={2} max={120} required defaultValue={delays.second} />
              <Field label="Mise en demeure à relire (jours)" name="notice" type="number" min={3} max={180} required defaultValue={delays.notice} />
              <Field label="Délai laissé par la lettre (jours)" name="deadline" type="number" min={8} max={60} required defaultValue={delays.deadline} />
            </ActionForm>
          </Card>
        )}
        {["owner", "admin"].includes(ctx.role) && (
          <Card title="Signature en ligne des devis">
            <p className="mb-3 text-sm">Le client reçoit son code par email, gratuitement.</p>
            <ActionForm action={saveSignSmsAction}>
              <label className="flex items-start gap-2 text-sm">
                <input type="checkbox" name="signSms" value="1" defaultChecked={!!ctx.settings.signSms} className="mt-1 shrink-0" />
                <span>Proposer aussi le code par SMS. Il part de votre numéro BTP IA, à demander dans <Link href="/settings/connections" className="underline">Branchements</Link>.</span>
              </label>
            </ActionForm>
          </Card>
        )}
        {can(ctx, "admin.settings") && (
          <Card title="Mentions légales des devis et factures">
            <span id="mentions" className="block scroll-mt-20" />
            <p className="mb-3 text-xs text-muted">Imprimées sur chaque PDF. L&apos;assurance décennale est obligatoire sur les devis et factures de travaux.</p>
            <ActionForm action={saveLegalAction} className="grid gap-3 sm:grid-cols-2">
              <Field label="Forme juridique" name="legalForm" placeholder="SARL, SAS, EI…" defaultValue={legal.legalForm ?? ""} maxLength={40} />
              <Field label="Capital" name="capital" placeholder="10 000 €" defaultValue={legal.capital ?? ""} maxLength={40} />
              <Field label="RCS ou RM" name="rcs" placeholder="RCS Lyon 123 456 789" defaultValue={legal.rcs ?? ""} maxLength={120} className="sm:col-span-2" />
              <Field label="Assureur décennale" name="insurer" defaultValue={legal.insurer ?? ""} maxLength={200} />
              <Field label="N° de contrat" name="insurancePolicy" defaultValue={legal.insurancePolicy ?? ""} maxLength={80} />
              <Field label="Couverture géographique" name="insuranceCoverage" placeholder="France métropolitaine" defaultValue={legal.insuranceCoverage ?? ""} maxLength={200} className="sm:col-span-2" />
              <Field label="IBAN" name="iban" defaultValue={legal.iban ?? ""} maxLength={40} className="sm:col-span-2" />
              <Field label="Pénalités de retard" name="latePenaltyRate" placeholder="3 fois le taux d'intérêt légal" defaultValue={legal.latePenaltyRate ?? ""} maxLength={200} className="sm:col-span-2" />
              <label className="flex items-center gap-2 text-sm sm:col-span-2">
                <input type="checkbox" name="vatExempt" value="1" defaultChecked={!!legal.vatExempt} /> TVA non applicable (franchise en base)
              </label>
              <label className="flex items-center gap-2 text-sm sm:col-span-2">
                <input type="checkbox" name="vatOnDebits" value="1" defaultChecked={!!legal.vatOnDebits} /> J&apos;ai choisi de payer la TVA d&apos;après les débits
              </label>
              <Field label="Médiateur de la consommation" name="mediator" placeholder="Nom, adresse, site internet" hint="Obligatoire si vous travaillez pour des particuliers. Jusqu'à 15 000 € d'amende." defaultValue={legal.mediator ?? ""} maxLength={300} className="sm:col-span-2" />
              <Field label="Prix d'un devis" name="quoteFee" placeholder="Vide = gratuit" defaultValue={legal.quoteFee ?? ""} maxLength={200} />
              <Field label="Label RGE" name="rge" placeholder="Qualibat n° 12345, jusqu'au 30/06/2028" defaultValue={legal.rge ?? ""} maxLength={200} />
              <Field label="Où vont vos déchets" name="wasteSite" placeholder="Déchetterie pro de Vénissieux, 12 rue…" defaultValue={legal.wasteSite ?? ""} maxLength={300} />
              <Field label="Tri et enlèvement" name="wasteMethod" placeholder="Triés sur place, emportés par nos soins" defaultValue={legal.wasteMethod ?? ""} maxLength={300} />
            </ActionForm>
          </Card>
        )}
        {can(ctx, "admin.settings") && (
          <Card title="Modules utilisés">
            <p className="mb-3 text-xs text-muted">Masquez ce dont votre entreprise ne se sert pas : le module disparaît des menus et de l&apos;assistant pour tout le monde. Les données sont conservées et réapparaissent si vous le réactivez.</p>
            <ActionForm action={saveModulesAction} className="grid gap-2 sm:grid-cols-2">
              {MODULES.filter((m) => !CORE_MODULES.includes(m.key)).map((m) => {
                const byPlan = ctx.disabledModules.has(m.key) && !(ctx.settings.disabledModules ?? []).includes(m.key);
                return (
                  <label key={m.key} className="flex items-center gap-2 text-sm">
                    <input type="checkbox" name="modules" value={m.key} defaultChecked={!(ctx.settings.disabledModules ?? []).includes(m.key)} disabled={byPlan} />
                    {m.label}
                    {byPlan && <span className="text-xs text-muted">(non inclus dans votre formule)</span>}
                  </label>
                );
              })}
            </ActionForm>
          </Card>
        )}
        {can(ctx, "ai.configure") && (
          <Card title="Autonomie de l'IA">
            <p className="mb-3 text-xs text-muted">1 = l&apos;IA conseille seulement · 2 = elle prépare et vous validez · 3 = elle exécute seule. Suppressions, émissions de factures, paiements et envois demandent toujours une confirmation.</p>
            <ActionForm action={saveAutonomyAction} className="grid gap-3 sm:grid-cols-2">
              {AUTONOMY_KEYS.map(([k, label]) => (
                <Select key={k} label={label} name={k} defaultValue={String(a[k] ?? (k === "chat" ? 3 : 2))} options={[{ value: "1", label: "1 · Assistant" }, { value: "2", label: "2 · Exécutant (validation)" }, { value: "3", label: "3 · Autonome" }]} />
              ))}
              <details className="sm:col-span-2">
                <summary className="cursor-pointer text-sm font-medium text-accent">Limiter par rôle</summary>
                <p className="my-2 text-[13px]">L&apos;IA ne dépasse jamais ce niveau quand elle agit pour une personne de ce rôle.</p>
                <div className="grid gap-3 sm:grid-cols-2">
                  {Object.entries(ROLE_LABELS).filter(([r]) => r !== "client").map(([r, label]) => (
                    <Select key={r} label={label} name={`role_${r}`} defaultValue={String(ctx.settings.autonomyRoles?.[r] ?? 3)} options={[{ value: "1", label: "1 · Assistant" }, { value: "2", label: "2 · Exécutant (validation)" }, { value: "3", label: "3 · Pas de limite de plus" }]} />
                  ))}
                </div>
              </details>
              <input type="hidden" name="autoReviewShown" value="1" />
              <label className="flex items-start gap-2 text-sm sm:col-span-2"><input type="checkbox" name="autoReviewSites" defaultChecked={!!ctx.settings.autoReviewSites} className="mt-1" /><span>L&apos;IA compare chaque jour les nouveaux documents des chantiers <span className="text-[13px] text-ink-2">(utilise vos crédits IA)</span></span></label>
            </ActionForm>
          </Card>
        )}
        {can(ctx, "admin.users") && (
          <Card title="Membres et invitations">
            <ul className="mb-4 divide-y divide-line">
              {members.map((m) => (
                <li key={m.id} className="flex items-center gap-2 py-2 text-sm">
                  <span className="flex-1">{m.name} <span className="text-xs text-muted">{m.email}</span></span>
                  <span className="text-xs">{ROLE_LABELS[m.role as Role]}</span>
                  {m.status !== "active" && <span className="text-xs text-muted">Accès coupé</span>}
                </li>
              ))}
            </ul>
            <ActionForm action={inviteAction} submit="Créer l'invitation" className="space-y-2">
              <Field label="Email" name="email" type="email" required />
              <Select label="Rôle" name="role" options={(["site_manager", "worker", "office", "subcontractor", "client", ...(ctx.role === "owner" ? ["admin"] : [])] as Role[]).map((r) => ({ value: r, label: ROLE_LABELS[r] }))} />
              {sites.length > 0 && <Select label="Chantiers partagés (sous-traitant, client)" name="siteIds" multiple options={sites.map((s) => ({ value: s.id, label: s.name }))} />}
            </ActionForm>
          </Card>
        )}
        <InstallCard />
      </div>
    </>
  );
}
