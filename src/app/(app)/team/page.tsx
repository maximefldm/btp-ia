import Link from "next/link";
import { requireCtx } from "@/server/auth/session";
import { requirePage } from "@/server/lib/page";
import { can } from "@/server/permissions";
import { listWorkers } from "@/server/services/workers";
import { ActionForm } from "@/components/action-form";
import { Badge, Card, Empty, Field, LinkButton, PageHeader, Select, Table, Td } from "@/components/ui";
import { euros } from "@/lib/format";
import { createWorkerAction } from "@/app/_actions/core";

export const metadata = { title: "Équipes" };

export default async function TeamPage() {
  const ctx = await requireCtx();
  requirePage(ctx, "team.read");
  const workers = await listWorkers(ctx);
  return (
    <>
      <PageHeader title="Équipes et sous-traitants" subtitle={`${workers.filter((w) => w.active).length} intervenant(s) actif(s)`} actions={can(ctx, "absences.read") && <LinkButton href="/team/absences">Absences</LinkButton>} />
      <div className="grid gap-4 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          {workers.length ? (
            <Table head={["Nom", "Métier", "Compétences", "Contact", "Coût horaire", ""]}>
              {workers.map((w) => (
                <tr key={w.id} className="hover:bg-soft">
                  <Td>
                    <Link href={`/team/${w.id}`} className="font-medium hover:underline">
                      {w.firstName} {w.lastName}
                    </Link>
                    {w.companyName && <div className="text-xs text-muted">{w.companyName}</div>}
                  </Td>
                  <Td>{w.jobTitle ?? w.trade ?? "—"}</Td>
                  <Td className="text-xs">{w.skills.join(", ") || "—"}</Td>
                  <Td className="text-xs">{w.phone ?? w.email ?? "—"}</Td>
                  <Td>{w.hourlyCostCents != null ? euros(w.hourlyCostCents) : "—"}</Td>
                  <Td>
                    {w.kind === "subcontractor" && <Badge tone="blue">Sous-traitant</Badge>} {!w.active && <Badge>Inactif</Badge>}
                  </Td>
                </tr>
              ))}
            </Table>
          ) : (
            <Empty>Aucun intervenant.</Empty>
          )}
        </Card>
        <div className="space-y-4">
          {can(ctx, "team.write") && (
            <Card title="Ajouter un intervenant">
              <ActionForm action={createWorkerAction} submit="Ajouter" className="space-y-3">
                <Select label="Type" name="kind" options={[{ value: "employee", label: "Salarié" }, { value: "subcontractor", label: "Sous-traitant" }]} />
                <div className="grid grid-cols-2 gap-2">
                  <Field label="Prénom" name="firstName" required />
                  <Field label="Nom" name="lastName" />
                </div>
                <Field label="Société (sous-traitant)" name="companyName" />
                <Field label="Poste / métier" name="jobTitle" />
                <Field label="Compétences" name="skills" hint="Séparées par des virgules" />
                <div className="grid grid-cols-2 gap-2">
                  <Field label="Téléphone" name="phone" type="tel" />
                  <Field label="Email" name="email" type="email" />
                </div>
                {can(ctx, "field.worker.cost") && <Field label="Coût horaire chargé (€)" name="hourlyCost" inputMode="decimal" />}
              </ActionForm>
            </Card>
          )}
        </div>
      </div>
    </>
  );
}
