"use server";
import { redirect } from "next/navigation";
import { requireCtx } from "@/server/auth/session";
import * as clients from "@/server/services/clients";
import { setClientPermission } from "@/server/services/contacts";
import * as sites from "@/server/services/sites";
import * as tasks from "@/server/services/tasks";
import * as workers from "@/server/services/workers";
import { cents, list, num, str, type ActionState } from "@/lib/forms";
import { AppError } from "@/server/lib/errors";
import { run } from "./run";

// ---------- Clients ----------
const clientFields = (fd: FormData) => ({
  kind: (str(fd, "kind") ?? "individual") as "individual" | "company",
  status: (str(fd, "status") ?? "client") as "prospect" | "client",
  name: str(fd, "name") ?? "",
  contactName: str(fd, "contactName"),
  email: str(fd, "email"),
  phone: str(fd, "phone"),
  address: str(fd, "address"),
  city: str(fd, "city"),
  postalCode: str(fd, "postalCode"),
  siret: str(fd, "siret"),
  vatNumber: str(fd, "vatNumber"),
  notes: str(fd, "notes"),
});

export async function createClientAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const ctx = await requireCtx();
  let id = "";
  const res = await run(async () => {
    id = (await clients.createClient(ctx, clientFields(fd))).id;
  });
  if (res?.error) return res;
  redirect(`/clients/${id}`);
}

export async function updateClientAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const ctx = await requireCtx();
  return run(async () => void (await clients.updateClient(ctx, str(fd, "id") ?? "", clientFields(fd))));
}

export async function setClientPermissionAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const ctx = await requireCtx();
  return run(async () => {
    await setClientPermission(ctx, { clientId: str(fd, "clientId"), channel: str(fd, "channel"), status: str(fd, "status"), source: str(fd, "source") ?? "" });
    return "Décision enregistrée";
  });
}

// ---------- Chantiers ----------
const siteFields = (fd: FormData) => ({
  clientId: str(fd, "clientId"),
  name: str(fd, "name") ?? "",
  description: str(fd, "description"),
  workType: str(fd, "workType"),
  address: str(fd, "address"),
  city: str(fd, "city"),
  postalCode: str(fd, "postalCode"),
  startDate: str(fd, "startDate"),
  endDate: str(fd, "endDate"),
  budgetCents: cents(fd, "budget"),
  instructions: str(fd, "instructions"),
  accessInfo: str(fd, "accessInfo"),
  agencyId: str(fd, "agencyId"),
  managerEmployeeId: str(fd, "managerEmployeeId"),
  actualStartDate: str(fd, "actualStartDate"),
  actualEndDate: str(fd, "actualEndDate"),
});

export async function createSiteAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const ctx = await requireCtx();
  let id = "";
  const res = await run(async () => {
    id = (await sites.createSite(ctx, { ...siteFields(fd), status: "planned" })).id;
  });
  if (res?.error) return res;
  redirect(`/sites/${id}`);
}

export async function updateSiteAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const ctx = await requireCtx();
  return run(async () => {
    // Un champ absent du formulaire n'est pas un champ vidé : le client ou le type de travaux ne doivent pas s'effacer.
    const { budgetCents, ...all } = siteFields(fd);
    const rest = Object.fromEntries(Object.entries(all).filter(([k]) => fd.has(k)));
    const r = await sites.updateSite(ctx, str(fd, "id") ?? "", {
      ...rest,
      ...(fd.has("budget") ? { budgetCents } : {}),
      status: (str(fd, "status") ?? undefined) as never,
      progress: num(fd, "progress") ?? undefined,
      expectedVersion: num(fd, "version") ?? undefined,
    });
    return r.geoWarning ? `Enregistré. ${r.geoWarning}` : "Enregistré";
  });
}

export async function shiftSiteAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const ctx = await requireCtx();
  return run(async () => {
    const r = await sites.shiftSite(ctx, str(fd, "id") ?? "", num(fd, "days") ?? 0);
    return `Chantier décalé, ${r.tasksMoved} tâche(s) déplacée(s)`;
  });
}

export async function assignWorkersAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const ctx = await requireCtx();
  return run(async () => {
    const r = await sites.assignWorkers(ctx, str(fd, "siteId") ?? "", { workerIds: list(fd, "workerIds"), role: str(fd, "role"), startDate: str(fd, "startDate"), endDate: str(fd, "endDate") });
    return r.conflicts.length ? `Affecté. Attention : ${r.conflicts.map((c) => c.detail).join(" ; ")}` : "Affecté";
  });
}

export async function unassignWorkerAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const ctx = await requireCtx();
  return run(async () => void (await sites.unassignWorker(ctx, str(fd, "siteId") ?? "", str(fd, "workerId") ?? "")));
}

export async function addSiteEventAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const ctx = await requireCtx();
  return run(async () => void (await sites.addSiteEvent(ctx, str(fd, "siteId") ?? "", { kind: (str(fd, "kind") ?? "note") as "note", title: str(fd, "title") ?? "", body: str(fd, "body"), severity: num(fd, "severity") ?? 2 })));
}

export async function resolveSiteEventAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const ctx = await requireCtx();
  return run(async () => void (await sites.resolveSiteEvent(ctx, str(fd, "eventId") ?? "", str(fd, "solution"))));
}

export async function deleteSiteAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const ctx = await requireCtx();
  const res = await run(async () => void (await sites.deleteSite(ctx, str(fd, "id") ?? "")));
  if (res?.error) return res;
  redirect("/sites");
}

// ---------- Tâches ----------
export async function createTaskAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const ctx = await requireCtx();
  return run(async () => {
    await tasks.createTask(ctx, {
      siteId: str(fd, "siteId"),
      zoneId: str(fd, "zoneId"),
      title: str(fd, "title") ?? "",
      description: str(fd, "description"),
      startDate: str(fd, "startDate"),
      dueDate: str(fd, "dueDate"),
      priority: num(fd, "priority") ?? 2,
      estimatedHours: num(fd, "estimatedHours"),
      assigneeIds: list(fd, "assigneeIds"),
      leadWorkerId: str(fd, "leadWorkerId"),
      requiresValidation: fd.get("requiresValidation") === "on",
      requiresProof: fd.get("requiresProof") === "on",
    });
    return "Tâche créée";
  });
}

export async function setTaskStatusAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const ctx = await requireCtx();
  return run(async () => void (await tasks.setTaskStatus(ctx, str(fd, "taskId") ?? "", { status: (str(fd, "status") ?? "todo") as "todo", blockedReason: str(fd, "blockedReason") })));
}

// ---------- Équipes ----------
export async function createWorkerAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const ctx = await requireCtx();
  return run(async () => {
    await workers.createWorker(ctx, {
      kind: (str(fd, "kind") ?? "employee") as "employee",
      firstName: str(fd, "firstName") ?? "",
      lastName: str(fd, "lastName") ?? "",
      companyName: str(fd, "companyName"),
      jobTitle: str(fd, "jobTitle"),
      trade: str(fd, "trade"),
      contract: (str(fd, "contract") || null) as "cdi" | null,
      skills: (str(fd, "skills") ?? "").split(",").map((s) => s.trim()).filter(Boolean),
      email: str(fd, "email"),
      phone: str(fd, "phone"),
      hourlyCostCents: cents(fd, "hourlyCost"),
      agencyId: str(fd, "agencyId"),
    });
    return "Intervenant ajouté";
  });
}

export async function createAbsenceAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const ctx = await requireCtx();
  return run(async () => {
    const start = str(fd, "startDate") ?? "";
    const r = await workers.createAbsence(ctx, { workerId: str(fd, "workerId") ?? ctx.workerId ?? "", type: (str(fd, "type") ?? "absence") as "absence", startDate: start, endDate: str(fd, "endDate") ?? start, reason: str(fd, "reason") });
    if (r.absence.type === "sick" && !r.absence.decidedAt) {
      const f = fd.get("proof");
      // L'arrêt est enregistré quoi qu'il arrive : un fichier refusé ne doit pas empêcher de prévenir le patron.
      if (f instanceof File && f.size) {
        try {
          await workers.addSickProof(ctx, r.absence.id, { name: f.name, bytes: new Uint8Array(await f.arrayBuffer()) });
          return "Arrêt enregistré avec son justificatif. Votre responsable est prévenu.";
        } catch (e) {
          return `Arrêt enregistré et responsable prévenu, mais le justificatif n'est pas passé : ${e instanceof AppError ? e.message : "réessayez"}`;
        }
      }
      return "Arrêt enregistré, votre responsable est prévenu. Joignez le justificatif sous 48 h.";
    }
    if (r.absence.status === "requested") return "Demande envoyée. Vous serez prévenu de la réponse.";
    const n = r.impacted.sites.length + r.impacted.tasks.length;
    return n ? `Absence enregistrée. Impact : ${r.impacted.sites.map((s) => s.name).join(", ") || "—"} ; ${r.impacted.tasks.length} tâche(s). Une alerte a été créée.` : "Absence enregistrée, aucun chantier impacté";
  });
}

export async function decideAbsenceAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const ctx = await requireCtx();
  return run(async () => {
    const approve = str(fd, "decision") === "approve";
    const r = await workers.decideAbsence(ctx, { id: str(fd, "id"), approve, note: str(fd, "note") });
    return `Absence de ${r.worker} ${approve ? "acceptée" : "refusée"}`;
  });
}

export async function acknowledgeSickAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const ctx = await requireCtx();
  return run(async () => {
    await workers.acknowledgeSick(ctx, str(fd, "id") ?? "");
    return "Arrêt marqué comme vu, le salarié est prévenu";
  });
}

export async function sickProofAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const ctx = await requireCtx();
  return run(async () => {
    if (fd.get("paper")) {
      await workers.addSickProof(ctx, str(fd, "id") ?? "", null);
      return "Justificatif papier noté comme reçu";
    }
    const f = fd.get("proof");
    if (!(f instanceof File) || !f.size) throw new AppError("Choisissez une photo ou un PDF", "invalid");
    await workers.addSickProof(ctx, str(fd, "id") ?? "", { name: f.name, bytes: new Uint8Array(await f.arrayBuffer()) });
    return "Justificatif envoyé";
  });
}

export async function updateAbsenceAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const ctx = await requireCtx();
  return run(async () => {
    const start = str(fd, "startDate") ?? "";
    const r = await workers.updateAbsence(ctx, str(fd, "id") ?? "", { type: str(fd, "type") ?? "absence", startDate: start, endDate: str(fd, "endDate") ?? start, reason: str(fd, "reason") });
    return r.impacted.sites.length ? `Absence modifiée. Chantiers touchés : ${r.impacted.sites.map((s) => s.name).join(", ")}` : "Absence modifiée";
  });
}

export async function deleteAbsenceAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const ctx = await requireCtx();
  return run(async () => void (await workers.deleteAbsence(ctx, str(fd, "id") ?? "")));
}

/** Glisser-déposer du planning. */
export async function moveTaskAction(input: { taskId: string; shiftDays: number; fromWorkerId: string | null; toWorkerId: string | null }): Promise<ActionState> {
  const ctx = await requireCtx();
  return run(async () => {
    const r = await tasks.moveTask(ctx, input.taskId, { shiftDays: input.shiftDays, fromWorkerId: input.fromWorkerId, toWorkerId: input.toWorkerId });
    return [r.pushed.length ? `Tâche déplacée, ainsi que ${r.pushed.length} tâche(s) qui l'attendent : ${r.pushed.map((p) => p.title).join(", ")}` : "Tâche déplacée", r.warning].filter(Boolean).join(". ");
  });
}

/** Chantier dont l'adresse n'a pas été reconnue : la personne montre l'endroit sur la carte. */
export async function placeSiteAction(input: { id: string; latitude: number; longitude: number }): Promise<ActionState> {
  const ctx = await requireCtx();
  return run(async () => {
    void (await sites.updateSite(ctx, String(input.id), { latitude: Number(input.latitude), longitude: Number(input.longitude) }));
  });
}
