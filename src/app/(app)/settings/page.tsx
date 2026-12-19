import Link from "next/link";
import { desc, eq } from "drizzle-orm";
import { requireCtx } from "@/server/auth/session";
import { can } from "@/server/permissions";
import { ROLE_LABELS, type Role } from "@/server/permissions/catalog";
import { db } from "@/server/db";
import { companies, memberships, users } from "@/server/db/schema";
import { listSites } from "@/server/services/sites";
import { ActionForm } from "@/components/action-form";
import { Card, Field, PageHeader, Select } from "@/components/ui";
import { inviteAction, saveAutonomyAction, saveSettingsAction } from "@/app/_actions/admin";

export const metadata = { title: "Paramètres" };

const AUTONOMY_KEYS: [string, string][] = [
  ["chat", "Demandes directes dans le chat"],
  ["clients", "Agents : clients et chantiers"],
  ["planning", "Agents : planning et tâches"],
  ["team", "Agents : équipes"],
  ["billing", "Agents : devis et factures"],
  ["finance", "Agents : dépenses"],
  ["ai", "Agents : mémoire et alertes"],
];

export default async function SettingsPage() {
  const ctx = await requireCtx();
  const [company] = await db.select().from(companies).where(eq(companies.id, ctx.companyId));
  const members = can(ctx, "admin.users")
    ? await db.select({ id: memberships.id, role: memberships.role, status: memberships.status, name: users.name, email: users.email }).from(memberships).innerJoin(users, eq(users.id, memberships.userId)).where(eq(memberships.companyId, ctx.companyId)).orderBy(desc(memberships.createdAt))
    : [];
  const sites = can(ctx, "admin.users") ? await listSites(ctx, {}) : [];
  const a = ctx.settings.autonomy ?? {};
  return (
    <>
      <PageHeader title="Paramètres" actions={<Link href="/settings/security" className="press rounded-lg border border-line bg-paper px-3.5 py-2 text-sm">Sécurité du compte</Link>} />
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
              <Field label="Délai de paiement (jours)" name="paymentTermsDays" defaultValue={String(ctx.settings.paymentTermsDays ?? 30)} />
              <Field label="Heure du brief quotidien" name="dailyBriefHour" type="number" min={0} max={23} defaultValue={String(ctx.settings.dailyBriefHour ?? 7)} />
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
                </li>
              ))}
            </ul>
            <ActionForm action={inviteAction} submit="Créer l'invitation" className="space-y-2">
              <Field label="Email" name="email" type="email" required />
              <Select label="Rôle" name="role" options={(["site_manager", "worker", "subcontractor", "client", ...(ctx.role === "owner" ? ["admin"] : [])] as Role[]).map((r) => ({ value: r, label: ROLE_LABELS[r] }))} />
              {sites.length > 0 && <Select label="Chantiers partagés (sous-traitant, client)" name="siteIds" multiple options={sites.map((s) => ({ value: s.id, label: s.name }))} />}
            </ActionForm>
          </Card>
        )}
      </div>
    </>
  );
}
