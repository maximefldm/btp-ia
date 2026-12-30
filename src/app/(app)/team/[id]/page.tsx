import Link from "@/components/link";
import { requireCtx } from "@/server/auth/session";
import { orNotFound } from "@/server/lib/page";
import { can } from "@/server/permissions";
import { BadgeCheck, Info } from "lucide-react";
import { autoSendOf, missingDocs } from "@/lib/auto-send";
import { today } from "@/server/services/_base";
import { agencyChoices } from "@/server/services/agencies";
import { listCertifications } from "@/server/services/certifications";
import { getWorker } from "@/server/services/workers";
import { CertificationFields, CertificationList } from "@/components/certifications";
import { Check } from "@/components/check";
import { saveCertificationAction, updateWorkerAction } from "@/app/_actions/team";
import { callableMember } from "@/server/services/calls";
import { CallButtons } from "@/components/call-center";
import { lostPhoneAction } from "@/app/_actions/devices";
import { InviteTeam } from "@/components/invite-team";
import { ActionForm } from "@/components/action-form";
import { eraseWorkerAction } from "@/app/_actions/privacy";
import { Badge, Card, Empty, Field, PageHeader, Select, TextArea } from "@/components/ui";
import { ABSENCE_STATUS, ABSENCE_TYPE, CONTRACT, SITE_STATUS, TASK_STATUS, dateFr, datesFr, dateTimeFr, euros } from "@/lib/format";

export const metadata = { title: "Intervenant" };

export default async function WorkerPage({ params }: { params: Promise<{ id: string }> }) {
  const ctx = await requireCtx();
  const { id } = await params;
  const { worker: w, assignments, tasks, absences, timeEntries } = await orNotFound(getWorker(ctx, id));
  const manage = can(ctx, "team.write");
  const [certs, agencies, callee] = await Promise.all([listCertifications(ctx, id), agencyChoices(ctx), callableMember(ctx, w.membershipId)]);
  const sub = w.kind === "subcontractor";
  const missing = sub && w.active ? missingDocs(certs.map((c) => c.name)) : [];
  const day = today();
  const away = absences.find((a) => a.status === "approved" && a.startDate <= day && a.endDate >= day);
  const on = assignments.filter((a) => ["in_progress", "planned", "delayed"].includes(a.site.status) && (a.a.startDate ?? a.site.startDate ?? "0") <= day && (a.a.endDate ?? a.site.endDate ?? "9") >= day);
  const cost = can(ctx, "field.worker.cost");
  return (
    <>
      <PageHeader title={`${w.firstName} ${w.lastName}`.trim()} subtitle={[w.companyName, w.jobTitle ?? w.trade, w.phone, w.email, w.hourlyCostCents != null ? `${euros(w.hourlyCostCents)}/h` : null].filter(Boolean).join(" · ")} actions={callee ? <CallButtons to={callee.membershipId} name={callee.name} /> : manage && w.active && !w.membershipId && can(ctx, "admin.users") ? <InviteTeam worker={{ id: w.id, name: w.firstName, phone: w.phone, email: w.email, subcontractor: sub }} /> : null} />
      <div className="mb-4 flex flex-wrap items-center gap-2 text-sm">
        {!w.active ? <Badge>Inactif</Badge> : away ? <Badge tone="amber">Absent jusqu&apos;au {dateFr(away.endDate)}</Badge> : on.length ? <Badge tone="blue">Sur {on.map((a) => a.site.name).join(", ")}</Badge> : <Badge tone="green">Disponible aujourd&apos;hui</Badge>}
        {w.kind === "subcontractor" && <Badge>Sous-traitant</Badge>}
        {w.contract && <Badge>{CONTRACT[w.contract]}</Badge>}
        {agencies.find((a) => a.id === w.agencyId) && <Badge>{agencies.find((a) => a.id === w.agencyId)!.name}</Badge>}
        {w.skills.map((s) => <Badge key={s} tone="blue">{s}</Badge>)}
      </div>
      <div className="grid gap-4 lg:grid-cols-2">
        <Card title={sub ? "Attestations et assurances" : "Habilitations et formations"} count={certs.length} icon={<BadgeCheck size={17} />}>
          {manage && missing.length > 0 && <p className="mb-3 text-sm"><span className="font-semibold text-warn">Il manque :</span> {missing.join(", ")}.</p>}
          {manage && sub && w.active && !w.email && autoSendOf(ctx.settings).documents.on && <p className="mb-3 text-sm text-warn">Sans adresse email, l&apos;application ne peut pas lui réclamer ses documents.</p>}
          <CertificationList sub={sub} certs={certs} canEdit={manage} canOpen={manage || w.id === ctx.workerId} />
          {manage && (
            <details className="mt-3 border-t border-line pt-3">
              <summary className="cursor-pointer text-sm font-medium text-accent">{sub ? "Ajouter un document" : "Ajouter une habilitation"}</summary>
              <ActionForm action={saveCertificationAction} submit="Ajouter" className="mt-3 space-y-3"><CertificationFields sub={sub} workerId={w.id} /></ActionForm>
            </details>
          )}
        </Card>
        {manage && (
          <Card title="Fiche" icon={<Info size={17} />}>
            {w.notes && <p className="mb-3 whitespace-pre-wrap text-sm">{w.notes}</p>}
            <details>
              <summary className="cursor-pointer text-sm font-medium text-accent">Modifier la fiche</summary>
              <ActionForm action={updateWorkerAction} className="mt-3 space-y-3">
                <input type="hidden" name="id" value={w.id} />
                <Select label="Type" name="kind" defaultValue={w.kind} options={[{ value: "employee", label: "Salarié" }, { value: "subcontractor", label: "Sous-traitant" }]} />
                <div className="grid grid-cols-2 gap-2">
                  <Field label="Prénom" name="firstName" required defaultValue={w.firstName} />
                  <Field label="Nom" name="lastName" defaultValue={w.lastName} />
                  <Field label="Poste / métier" name="jobTitle" defaultValue={w.jobTitle ?? ""} />
                  <Select label="Contrat (salarié)" name="contract" defaultValue={w.contract ?? ""} options={[{ value: "", label: "Non précisé" }, ...Object.entries(CONTRACT).map(([value, label]) => ({ value, label }))]} />
                  <Field label="Société (sous-traitant)" name="companyName" defaultValue={w.companyName ?? ""} />
                  <Field label="Téléphone" name="phone" type="tel" defaultValue={w.phone ?? ""} />
                  <Field label="Email" name="email" type="email" defaultValue={w.email ?? ""} />
                  {cost && <Field label="Coût horaire chargé (€)" name="hourlyCost" inputMode="decimal" defaultValue={w.hourlyCostCents != null ? w.hourlyCostCents / 100 : ""} />}
                  {agencies.length > 0 && <Select label="Établissement" name="agencyId" defaultValue={w.agencyId ?? ""} options={[{ value: "", label: "Aucun" }, ...agencies.map((a) => ({ value: a.id, label: a.name }))]} />}
                </div>
                <Field label="Compétences" name="skills" hint="Séparées par des virgules" defaultValue={w.skills.join(", ")} />
                <TextArea label="Notes" name="notes" rows={2} defaultValue={w.notes ?? ""} />
                <Check name="active" label="En activité" defaultChecked={w.active} />
                <p className="text-xs text-muted">Décocher coupe tout de suite son accès à l&apos;application. Pour le lui rendre, envoyez-lui une nouvelle invitation.</p>
              </ActionForm>
            </details>
          </Card>
        )}
        <Card title="Affectations">
          {assignments.length ? assignments.map((a) => (
            <div key={a.a.id} className="flex items-center gap-2 py-1 text-sm">
              <Badge tone={SITE_STATUS[a.site.status]?.tone}>{SITE_STATUS[a.site.status]?.label}</Badge> {a.canOpenSite ? <Link href={`/sites/${a.site.id}`} className="hover:underline">{a.site.name}</Link> : a.site.name}
              <span className="text-xs text-muted">{datesFr(a.a.startDate ?? a.site.startDate, a.a.endDate ?? a.site.endDate)}</span>
            </div>
          )) : <Empty>Aucune affectation.</Empty>}
        </Card>
        <Card title="Tâches en cours">
          {tasks.length ? tasks.map((t) => (
            <div key={t.t.id} className="flex items-center gap-2 py-1 text-sm">
              <Badge tone={TASK_STATUS[t.t.status]?.tone}>{TASK_STATUS[t.t.status]?.label}</Badge> <Link href={`/planning/tasks/${t.t.id}`} className="hover:underline">{t.t.title}</Link> <span className="text-xs text-muted">{t.siteName} · {dateFr(t.t.dueDate)}</span>
            </div>
          )) : <Empty>Aucune tâche.</Empty>}
        </Card>
        <Card title="Absences">
          {absences.length ? absences.map((a) => (
            <div key={a.id} className="py-1 text-sm">{ABSENCE_TYPE[a.type]} · {dateFr(a.startDate)} → {dateFr(a.endDate)} {a.reason && <span className="text-muted">({a.reason})</span>} {a.status !== "approved" && <Badge tone={ABSENCE_STATUS[a.status]?.tone}>{ABSENCE_STATUS[a.status]?.label}</Badge>}</div>
          )) : <Empty>Aucune absence.</Empty>}
        </Card>
        <Card title="Derniers pointages">
          {timeEntries.length ? timeEntries.map((t) => (
            <div key={t.id} className="py-1 text-sm">{dateTimeFr(t.startedAt)} → {t.endedAt ? dateTimeFr(t.endedAt) : "en cours"}</div>
          )) : <Empty>Aucun pointage.</Empty>}
        </Card>
        {(ctx.role === "owner" || ctx.role === "admin") && can(ctx, "team.write") && w.membershipId && w.id !== ctx.workerId && (
          <Card title="Téléphone perdu ou volé">
            <p className="mb-3 text-xs text-muted">Déconnecte tous ses appareils et efface ce qu&apos;ils gardaient pour le hors ligne, dès qu&apos;ils ont du réseau. Son compte reste actif : la personne se reconnecte sur un autre téléphone avec son mot de passe.</p>
            <ActionForm action={lostPhoneAction} submit="Déconnecter ses appareils" variant="danger"><input type="hidden" name="id" value={w.id} /></ActionForm>
          </Card>
        )}
        {(ctx.role === "owner" || ctx.role === "admin") && can(ctx, "team.write") && w.id !== ctx.workerId && (
          <Card title="Cette personne a quitté l'entreprise">
            <p className="mb-3 text-xs text-muted">Efface téléphone, email, compétences, notes et positions GPS, et coupe son accès. Le nom et les heures restent, car ils servent à la paie et aux contrôles. C&apos;est définitif.</p>
            <ActionForm action={eraseWorkerAction} submit="Effacer ses coordonnées" variant="danger">
              <input type="hidden" name="id" value={w.id} />
              <Field label="Tapez EFFACER" name="confirm" required autoComplete="off" />
            </ActionForm>
          </Card>
        )}
      </div>
    </>
  );
}
