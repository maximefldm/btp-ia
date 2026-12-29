import Link from "@/components/link";
import { redirect } from "next/navigation";
import { Camera, FileText, History, Info, ListTree, MessageSquare } from "lucide-react";
import { requireCtx } from "@/server/auth/session";
import { orNotFound } from "@/server/lib/page";
import { can } from "@/server/permissions";
import { getTask, listTasks } from "@/server/services/tasks";
import { listWorkers } from "@/server/services/workers";
import { ActionForm } from "@/components/action-form";
import { FileInput } from "@/components/file-input";
import { Check, PickList } from "@/components/check";
import { Avatar, Badge, Card, Field, KeyPoints, PageHeader, Select, TextArea, type KeyPoint } from "@/components/ui";
import { HISTORY_LABEL, TASK_STATUS, dateFr, dateTimeFr, datesFr } from "@/lib/format";
import { setTaskStatusAction } from "@/app/_actions/core";
import { attachToTaskAction, commentTaskAction, deleteTaskAction, returnTaskAction, updateTaskAction } from "@/app/_actions/tasks";

export const metadata = { title: "Tâche" };

const PRIORITY: Record<number, string> = { 1: "Haute", 2: "Normale", 3: "Basse" };
const IMAGES = ["image/jpeg", "image/png", "image/webp"];

export default async function TaskPage({ params }: { params: Promise<{ id: string }> }) {
  const ctx = await requireCtx();
  if (ctx.role === "client") redirect("/portal");
  const t = await orNotFound(getTask(ctx, (await params).id));
  const write = can(ctx, "tasks.write");
  const seesTeam = can(ctx, "team.read");
  const [workers, others] = await Promise.all([
    write && seesTeam ? listWorkers(ctx, { activeOnly: true }) : [],
    write && t.siteId ? listTasks(ctx, { siteId: t.siteId }) : [],
  ]);
  const people = [...workers.map((w) => ({ value: w.id, label: `${w.firstName} ${w.lastName}`.trim() + (w.jobTitle ? ` · ${w.jobTitle}` : "") })), ...t.assignees.filter((a) => !workers.some((w) => w.id === a.id)).map((a) => ({ value: a.id, label: a.name }))];
  const today = new Date().toLocaleDateString("sv-SE", { timeZone: "Europe/Paris" });
  const open = !["done", "validated", "cancelled"].includes(t.status);
  const waiting = t.dependsOn.filter((d) => !["done", "validated", "cancelled"].includes(d.status));
  const proofs = t.files.filter((f) => f.proof);
  const canAttach = write && can(ctx, "documents.write") && t.status !== "cancelled";
  const canValidate = can(ctx, "tasks.validate");
  const points: KeyPoint[] = [
    ...(t.status === "blocked" ? [{ tone: "red" as const, title: "Tâche bloquée", detail: t.blockedReason }] : []),
    ...(open && t.dueDate && t.dueDate < today ? [{ tone: "red" as const, title: "En retard", detail: `Échéance le ${dateFr(t.dueDate)}` }] : []),
    ...(open && waiting.length ? [{ tone: "amber" as const, title: "En attente d'une autre tâche", detail: waiting.map((d) => d.title).join(", ") }] : []),
    ...(open && t.requiresProof && !proofs.length ? [{ tone: "amber" as const, title: "Preuve demandée", detail: "Ajoutez une photo ou un document du travail fini avant de terminer." }] : []),
    ...(t.status === "done" && t.requiresValidation ? [{ tone: "amber" as const, title: "À valider", detail: canValidate ? "Contrôlez le travail, puis validez ou renvoyez à reprendre." : "Un responsable doit contrôler le travail." }] : []),
  ];
  const step = (status: string, label: string, main = false) => (
    <button key={status} name="status" value={status} className={`press rounded-lg px-3.5 py-2 text-sm font-medium ${main ? "bg-brand text-white" : "border border-line-2 bg-paper text-ink hover:bg-soft"}`}>{label}</button>
  );

  return (
    <>
      <PageHeader
        title={t.title}
        subtitle={
          <span className="flex flex-wrap items-center gap-2">
            <Badge tone={TASK_STATUS[t.status]?.tone}>{TASK_STATUS[t.status]?.label}</Badge>
            {t.siteId ? t.canOpenSite ? <Link href={`/sites/${t.siteId}`} className="hover:underline">{t.siteName}</Link> : <span>{t.siteName}</span> : <span>Hors chantier</span>}
            <span>· {datesFr(t.startDate, t.dueDate)}</span>
          </span>
        }
      />
      <KeyPoints points={points} className="mb-4" />

      {write && t.status !== "cancelled" && (
        <div className="mb-4 flex flex-wrap items-start gap-x-3 gap-y-2">
          <ActionForm action={setTaskStatusAction} hideSubmit className="flex flex-wrap items-center gap-2 [&>div:last-child]:mt-0">
            <input type="hidden" name="taskId" value={t.id} />
            {t.status === "todo" && step("in_progress", "Démarrer")}
            {t.status === "blocked" && step("in_progress", "Débloquer")}
            {open && step("done", "Terminer", true)}
            {t.status === "done" && canValidate && step("validated", "Valider le travail", true)}
            {t.status === "done" && !canValidate && step("in_progress", "Rouvrir")}
          </ActionForm>
          {open && t.status !== "blocked" && (
            <details className="min-w-0">
              <summary className="press cursor-pointer list-none rounded-lg border border-danger-line bg-paper px-3.5 py-2 text-sm font-medium text-danger">Signaler un blocage</summary>
              <ActionForm action={setTaskStatusAction} submit="Bloquer la tâche" variant="danger" className="mt-2 rounded-xl border border-line bg-paper p-3">
                <input type="hidden" name="taskId" value={t.id} />
                <input type="hidden" name="status" value="blocked" />
                <Field label="Ce qui bloque" name="blockedReason" required maxLength={1000} placeholder="Livraison absente, accès fermé…" />
              </ActionForm>
            </details>
          )}
          {["done", "validated"].includes(t.status) && canValidate && (
            <details className="min-w-0">
              <summary className="press cursor-pointer list-none rounded-lg border border-line-2 bg-paper px-3.5 py-2 text-sm font-medium">À reprendre</summary>
              <ActionForm action={returnTaskAction} submit="Renvoyer à l'équipe" variant="secondary" className="mt-2 rounded-xl border border-line bg-paper p-3">
                <input type="hidden" name="taskId" value={t.id} />
                <TextArea label="Ce qu'il faut reprendre" name="body" rows={2} required maxLength={4000} />
              </ActionForm>
            </details>
          )}
        </div>
      )}

      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_340px]">
        <div className="space-y-4">
          <Card title="Photos et documents" count={t.files.length} icon={<Camera size={17} />}>
            {t.files.length ? (
              <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
                {t.files.map((f) => (
                  <li key={f.id} className="min-w-0">
                    <Link href={`/documents/${f.id}`} className="block" title={f.name}>
                      {IMAGES.includes(f.mimeType) ? (
                        // eslint-disable-next-line @next/next/no-img-element -- fichier privé servi après contrôle d'accès
                        <img src={`/api/documents/${f.id}?size=thumb`} alt={f.name} loading="lazy" className="aspect-square w-full rounded-lg border border-line object-cover" />
                      ) : (
                        <span className="flex aspect-square w-full items-center justify-center rounded-lg border border-line bg-soft text-muted"><FileText size={28} aria-hidden /></span>
                      )}
                      <span className="mt-1 block truncate text-[13px]">{f.name}</span>
                    </Link>
                    <div className="flex flex-wrap items-center gap-1 text-xs text-muted">{f.proof && <Badge tone="green">Preuve</Badge>}<span>{f.author ?? "—"}, {dateFr(f.createdAt)}</span></div>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-sm text-ink-2">Aucune photo pour l&apos;instant.</p>
            )}
            {canAttach && (
              <ActionForm action={attachToTaskAction} submit="Ajouter" variant="secondary" className="mt-4 space-y-2 border-t border-line pt-3">
                <input type="hidden" name="taskId" value={t.id} />
                <FileInput label="Photos ou documents" multiple required accept="image/jpeg,image/png,image/webp,image/heic,.heic,application/pdf,.docx,.xlsx" />
                <Check name="proof" label="Preuve que le travail est fait" defaultChecked={open && t.requiresProof} />
              </ActionForm>
            )}
          </Card>

          <Card title="Commentaires" count={t.comments.length} icon={<MessageSquare size={17} />}>
            {t.comments.length > 0 && (
              <ul className="mb-4 space-y-3 text-sm">
                {t.comments.map((c) => (
                  <li key={c.id} className="flex gap-2.5">
                    <Avatar name={c.author ?? "?"} size={28} />
                    <div className="min-w-0">
                      <span className="font-semibold">{c.author ?? "—"}</span> <span className="text-xs text-muted">{dateTimeFr(c.createdAt)}</span>
                      <p className="whitespace-pre-wrap [overflow-wrap:anywhere]">{c.body}</p>
                    </div>
                  </li>
                ))}
              </ul>
            )}
            <ActionForm action={commentTaskAction} submit="Commenter" variant="secondary">
              <input type="hidden" name="taskId" value={t.id} />
              <TextArea label="Votre commentaire" name="body" rows={2} required maxLength={4000} />
              <p className="mt-1 text-xs text-muted">Les personnes affectées à la tâche sont prévenues.</p>
            </ActionForm>
          </Card>

          <Card title="Historique" count={t.history.length} icon={<History size={17} />}>
            <ul className="space-y-1.5 text-sm">
              {t.history.map((h) => (
                <li key={h.id} className="flex flex-wrap items-baseline gap-x-3">
                  <span className="shrink-0 text-xs tabular-nums text-muted">{dateTimeFr(h.createdAt)}</span>
                  <span>{HISTORY_LABEL[h.action] ?? "Modification"}{h.author ? `, ${h.author}` : ""}</span>
                  {h.actor === "ai" && <Badge tone="blue">IA</Badge>}
                </li>
              ))}
            </ul>
          </Card>
        </div>

        <div className="space-y-4">
          <Card title="Informations" icon={<Info size={17} />}>
            {t.description && <p className="mb-3 whitespace-pre-wrap text-sm [overflow-wrap:anywhere]">{t.description}</p>}
            <dl className="space-y-2.5 text-sm [&_dd]:font-medium [&_dt]:text-xs [&_dt]:text-muted">
              <div><dt>Responsable</dt><dd>{t.lead?.name ?? <span className="text-warn">Aucun</span>}</dd></div>
              <div><dt>Participants</dt><dd>{t.assignees.filter((a) => a.id !== t.lead?.id).map((a) => a.name).join(", ") || "—"}</dd></div>
              <div><dt>Priorité</dt><dd>{PRIORITY[t.priority] ?? "Normale"}</dd></div>
              {t.estimatedHours != null && <div><dt>Temps estimé</dt><dd>{t.estimatedHours} h</dd></div>}
              <div><dt>Créée par</dt><dd>{t.createdByName ?? "BTP IA"}, le {dateFr(t.createdAt)}</dd></div>
              {t.completedAt && <div><dt>Terminée</dt><dd>{dateTimeFr(t.completedAt)}</dd></div>}
              {t.status === "validated" && <div><dt>Validée par</dt><dd>{t.validatedByName ?? "—"}</dd></div>}
            </dl>
            {write && (
              <details className="mt-4 border-t border-line pt-3">
                <summary className="cursor-pointer text-sm font-medium text-accent">Modifier</summary>
                <ActionForm action={updateTaskAction} className="mt-3 space-y-3" key={t.version}>
                  <input type="hidden" name="id" value={t.id} />
                  <input type="hidden" name="version" value={t.version} />
                  <Field label="Titre" name="title" required maxLength={300} defaultValue={t.title} />
                  <TextArea label="Description" name="description" rows={3} maxLength={10000} defaultValue={t.description ?? ""} />
                  <div className="grid grid-cols-2 gap-2">
                    <Field label="Début" name="startDate" type="date" defaultValue={t.startDate ?? ""} />
                    <Field label="Échéance" name="dueDate" type="date" defaultValue={t.dueDate ?? ""} />
                    <Select label="Priorité" name="priority" defaultValue={String(t.priority)} options={Object.entries(PRIORITY).map(([value, label]) => ({ value, label }))} />
                    <Field label="Heures estimées" name="estimatedHours" inputMode="decimal" defaultValue={t.estimatedHours ?? ""} />
                  </div>
                  {seesTeam && (
                    <>
                      <input type="hidden" name="teamShown" value="1" />
                      <Select label="Responsable" name="leadWorkerId" defaultValue={t.leadWorkerId ?? ""} options={[{ value: "", label: "Aucun" }, ...people]} />
                      <PickList label="Participants" name="assigneeIds" selected={t.assignees.map((a) => a.id)} options={people} />
                    </>
                  )}
                  {others.length > 1 && (
                    <>
                      <input type="hidden" name="depsShown" value="1" />
                      <PickList label="À faire après" name="dependsOnIds" selected={t.dependsOn.map((d) => d.id)} options={others.filter((o) => o.id !== t.id && (o.status !== "cancelled" || t.dependsOn.some((d) => d.id === o.id))).map((o) => ({ value: o.id, label: o.title }))} />
                    </>
                  )}
                  <Check name="requiresProof" label="Demander une photo ou un document avant de terminer" defaultChecked={t.requiresProof} />
                  <Check name="requiresValidation" label="Faire valider par un responsable" defaultChecked={t.requiresValidation} />
                </ActionForm>
              </details>
            )}
          </Card>

          {(t.dependsOn.length > 0 || t.blocks.length > 0) && (
            <Card title="Enchaînement" icon={<ListTree size={17} />}>
              {[{ label: "À finir avant", rows: t.dependsOn }, { label: "Attendent cette tâche", rows: t.blocks }].filter((g) => g.rows.length).map((g) => (
                <div key={g.label} className="mb-2 last:mb-0">
                  <p className="text-xs text-muted">{g.label}</p>
                  <ul className="text-sm">
                    {g.rows.map((d) => (
                      <li key={d.id} className="flex items-center gap-2 py-1">
                        <Badge tone={TASK_STATUS[d.status]?.tone}>{TASK_STATUS[d.status]?.label}</Badge>
                        <Link href={`/planning/tasks/${d.id}`} className="min-w-0 flex-1 truncate hover:underline">{d.title}</Link>
                      </li>
                    ))}
                  </ul>
                </div>
              ))}
            </Card>
          )}

          {write && (canValidate || t.createdBy === ctx.userId) && (
            <Card title="Zone sensible">
              <div className="flex flex-wrap gap-2">
                {open && (
                  <ActionForm action={setTaskStatusAction} submit="Annuler la tâche" variant="secondary">
                    <input type="hidden" name="taskId" value={t.id} /><input type="hidden" name="status" value="cancelled" />
                  </ActionForm>
                )}
                {t.status === "cancelled" && (
                  <ActionForm action={setTaskStatusAction} submit="Rétablir" variant="secondary">
                    <input type="hidden" name="taskId" value={t.id} /><input type="hidden" name="status" value="todo" />
                  </ActionForm>
                )}
                <ActionForm action={deleteTaskAction} submit="Supprimer" variant="danger"><input type="hidden" name="id" value={t.id} /></ActionForm>
              </div>
            </Card>
          )}
        </div>
      </div>
    </>
  );
}
