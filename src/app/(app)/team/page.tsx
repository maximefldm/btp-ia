import Link from "next/link";
import { requireCtx } from "@/server/auth/session";
import { requirePage } from "@/server/lib/page";
import { can } from "@/server/permissions";
import { listAbsences, listWorkers } from "@/server/services/workers";
import { ActionForm } from "@/components/action-form";
import { Badge, Card, Empty, Field, PageHeader, Select, Table, Td } from "@/components/ui";
import { ABSENCE_TYPE, dateFr, euros } from "@/lib/format";
import { createAbsenceAction, createWorkerAction, deleteAbsenceAction } from "@/app/_actions/core";

export const metadata = { title: "Équipes" };

export default async function TeamPage() {
  const ctx = await requireCtx();
  requirePage(ctx, "team.read");
  const today = new Date().toISOString().slice(0, 10);
  const [workers, absences] = await Promise.all([listWorkers(ctx), can(ctx, "absences.read") ? listAbsences(ctx, { from: today }) : Promise.resolve([])]);
  return (
    <>
      <PageHeader title="Équipes et sous-traitants" subtitle={`${workers.filter((w) => w.active).length} intervenant(s) actif(s)`} />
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
          {can(ctx, "absences.write") && workers.length > 0 && (
            <Card title="Enregistrer une absence">
              <ActionForm action={createAbsenceAction} className="space-y-3">
                <Select label="Intervenant" name="workerId" options={workers.filter((w) => w.active).map((w) => ({ value: w.id, label: `${w.firstName} ${w.lastName}`.trim() }))} />
                <Select label="Type" name="type" options={Object.entries(ABSENCE_TYPE).map(([value, label]) => ({ value, label }))} />
                <div className="grid grid-cols-2 gap-2">
                  <Field label="Du" name="startDate" type="date" required />
                  <Field label="Au" name="endDate" type="date" />
                </div>
                <Field label="Motif" name="reason" />
              </ActionForm>
            </Card>
          )}
          {absences.length > 0 && (
            <Card title="Absences à venir">
              {absences.map((a) => (
                <div key={a.a.id} className="flex items-center gap-2 py-1 text-sm">
                  <span className="flex-1">
                    {a.firstName} {a.lastName} · {ABSENCE_TYPE[a.a.type]} · {dateFr(a.a.startDate)} → {dateFr(a.a.endDate)}
                  </span>
                  {can(ctx, "absences.write") && (
                    <ActionForm action={deleteAbsenceAction} hideSubmit>
                      <input type="hidden" name="id" value={a.a.id} />
                      <button className="text-xs text-muted hover:text-danger">Annuler</button>
                    </ActionForm>
                  )}
                </div>
              ))}
            </Card>
          )}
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
