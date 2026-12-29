import Link from "@/components/link";
import { Building2 } from "lucide-react";
import { requireCtx } from "@/server/auth/session";
import { requirePage } from "@/server/lib/page";
import { can } from "@/server/permissions";
import { canManageAgencies, listAgencies } from "@/server/services/agencies";
import { listWorkers } from "@/server/services/workers";
import { ActionForm } from "@/components/action-form";
import { Card, Empty, Field, LinkButton, PageHeader, Select } from "@/components/ui";
import { euros0 } from "@/lib/format";
import { removeAgencyAction, saveAgencyAction } from "@/app/_actions/team";

export const metadata = { title: "Établissements" };

type Agency = Awaited<ReturnType<typeof listAgencies>>["agencies"][number];

function Fields({ a, people }: { a?: Agency; people: { value: string; label: string }[] }) {
  return (
    <>
      {a && <input type="hidden" name="id" value={a.id} />}
      <Field label="Nom" name="name" required maxLength={160} defaultValue={a?.name} placeholder="Agence de Lyon, filiale Électricité…" />
      <Field label="Adresse" name="address" defaultValue={a?.address ?? ""} />
      <div className="grid grid-cols-2 gap-2">
        <Field label="Code postal" name="postalCode" defaultValue={a?.postalCode ?? ""} />
        <Field label="Ville" name="city" defaultValue={a?.city ?? ""} />
        <Field label="Téléphone" name="phone" type="tel" defaultValue={a?.phone ?? ""} />
        <Field label="Email" name="email" type="email" defaultValue={a?.email ?? ""} />
      </div>
      <Field label="SIRET" name="siret" inputMode="numeric" defaultValue={a?.siret ?? ""} />
      <Select label="Responsable" name="managerWorkerId" defaultValue={a?.managerWorkerId ?? ""} options={[{ value: "", label: "Aucun" }, ...people]} />
    </>
  );
}

function Numbers({ s }: { s: Pick<Agency, "sites" | "late" | "people" | "billedCents" | "dueCents"> }) {
  const cells: [string, React.ReactNode, boolean?][] = [
    ["Personnes", s.people],
    ...(s.sites != null ? ([["Chantiers ouverts", s.sites], ["En retard", s.late, !!s.late]] as [string, React.ReactNode, boolean?][]) : []),
    ...(s.billedCents != null ? ([["Facturé cette année", euros0(s.billedCents)], ["Reste à encaisser", euros0(s.dueCents ?? 0)]] as [string, React.ReactNode][]) : []),
  ];
  return (
    <dl className="grid grid-cols-2 gap-x-4 gap-y-3 sm:grid-cols-3">
      {cells.map(([k, v, bad]) => <div key={k}><dt className="text-xs text-muted">{k}</dt><dd className={`text-lg font-semibold tabular-nums ${bad ? "text-danger" : ""}`}>{v}</dd></div>)}
    </dl>
  );
}

export default async function AgenciesPage() {
  const ctx = await requireCtx();
  requirePage(ctx, "team.read");
  const manage = canManageAgencies(ctx);
  const [{ agencies, unassigned }, workers] = await Promise.all([listAgencies(ctx), manage ? listWorkers(ctx, { activeOnly: true }) : []]);
  const people = workers.map((w) => ({ value: w.id, label: `${w.firstName} ${w.lastName}`.trim() }));
  const canSites = can(ctx, "sites.read");
  return (
    <>
      <PageHeader title="Établissements" subtitle="Agences, filiales et dépôts de l'entreprise" actions={<LinkButton href="/team">Équipes</LinkButton>} />
      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_340px]">
        <div className="space-y-4">
          {!agencies.length && <Card><Empty>Aucun établissement. Utile dès que l&apos;entreprise travaille depuis plusieurs villes ou avec des filiales.</Empty></Card>}
          {agencies.map((a) => (
            <Card key={a.id} title={a.name} icon={<Building2 size={17} />} actions={<span className="flex gap-3 text-sm font-medium text-accent">{canSites && <Link href={`/sites?agence=${a.id}`} className="hover:underline">Chantiers</Link>}<Link href={`/team?agence=${a.id}`} className="hover:underline">Équipe</Link></span>}>
              <p className="mb-3 text-sm text-ink-2">{[[a.postalCode, a.city].filter(Boolean).join(" "), a.phone, a.manager && `Responsable : ${a.manager}`].filter(Boolean).join(" · ") || "Coordonnées à compléter"}</p>
              <Numbers s={a} />
              {manage && (
                <details className="mt-3 border-t border-line pt-3">
                  <summary className="cursor-pointer text-sm text-accent">Modifier</summary>
                  <ActionForm action={saveAgencyAction} className="mt-3 max-w-lg space-y-3"><Fields a={a} people={people} /></ActionForm>
                  <ActionForm action={removeAgencyAction} submit="Fermer l'établissement" variant="danger" className="mt-3">
                    <input type="hidden" name="id" value={a.id} />
                    <p className="text-xs text-muted">Ses chantiers et son équipe restent dans l&apos;entreprise, sans rattachement.</p>
                  </ActionForm>
                </details>
              )}
            </Card>
          ))}
          {agencies.length > 0 && (unassigned.people > 0 || !!unassigned.sites) && <Card title="Sans établissement"><Numbers s={unassigned} /></Card>}
        </div>
        <div className="space-y-4">
          {manage && (
            <Card title="Ajouter un établissement">
              <ActionForm action={saveAgencyAction} submit="Ajouter" className="space-y-3"><Fields people={people} /></ActionForm>
            </Card>
          )}
          <Card title="Qui voit quoi">
            <p className="text-sm text-ink-2">Le responsable d&apos;un établissement voit tous les chantiers de cet établissement, avec les droits de son rôle. La direction voit tout.</p>
            <p className="mt-2 text-sm text-ink-2">Des sociétés qui doivent rester séparées se créent comme des entreprises distinctes : une même personne passe de l&apos;une à l&apos;autre dans le menu, sans mélanger les données.</p>
          </Card>
        </div>
      </div>
    </>
  );
}
