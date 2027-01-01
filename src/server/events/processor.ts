import "server-only";
import { publish } from "../lib/realtime";
import { dateFr, euros, periodFr } from "@/lib/format";
import { and, asc, eq, inArray, isNull, lt, sql } from "drizzle-orm";
import { withSystem, type Tx } from "../db";
import { alerts, channelMembers, clients, domainEvents, memberships, messages, notificationPreferences, notifications, siteAssignments, siteFindings, sites, taskAssignees, taskComments, tasks, users, workers, connectDevices } from "../db/schema";
import { runAutomationsForEvent, resumeWaitingRuns } from "../automations/engine";
import { categoryOf } from "../../lib/notification-types";

type Event = typeof domainEvents.$inferSelect;

let running = false;
let again = false;

/** Déclenche le traitement des événements en attente (non bloquant, sérialisé dans le processus). */
export function kickEventProcessor() {
  if (running) {
    again = true;
    return;
  }
  running = true;
  setImmediate(async () => {
    try {
      do {
        again = false;
        await processPendingEvents();
      } while (again);
      // Sans worker permanent, un message ne doit pas attendre le prochain passage programmé pour faire sonner le téléphone.
      if (process.env.VERCEL) await (await import("../services/push")).deliverPendingPush();
    } catch (e) {
      console.error("[events] processor error", e);
    } finally {
      running = false;
    }
  });
}

/**
 * Traite un lot d'événements. FOR UPDATE SKIP LOCKED : plusieurs workers possibles sans double traitement.
 * Chaque événement est traité dans sa propre transaction ; en cas d'échec il est retenté (5 essais max).
 */
export async function processPendingEvents(limit = 50) {
  const batch = await withSystem((tx) =>
    tx
      .select({ id: domainEvents.id })
      .from(domainEvents)
      .where(and(isNull(domainEvents.processedAt), lt(domainEvents.attempts, 5)))
      .orderBy(asc(domainEvents.createdAt))
      .limit(limit),
  );
  for (const { id } of batch) {
    try {
      await withSystem(async (tx) => {
        const [ev] = await tx.select().from(domainEvents).where(and(eq(domainEvents.id, id), isNull(domainEvents.processedAt))).for("update", { skipLocked: true });
        if (!ev) return;
        await builtInReactions(tx, ev);
        await tx.update(domainEvents).set({ processedAt: new Date(), attempts: ev.attempts + 1 }).where(eq(domainEvents.id, id));
      });
      // Les automatisations ont leur propre idempotence (automation_runs unique par événement).
      const [ev] = await withSystem((tx) => tx.select().from(domainEvents).where(eq(domainEvents.id, id)));
      if (ev) await runAutomationsForEvent(ev);
    } catch (e) {
      await withSystem((tx) =>
        tx
          .update(domainEvents)
          .set({ attempts: sql`${domainEvents.attempts} + 1`, lastError: String(e instanceof Error ? e.message : e).slice(0, 1000) })
          .where(eq(domainEvents.id, id)),
      );
    }
  }
  await resumeWaitingRuns();
  return batch.length;
}

// ---------- Réactions intégrées (notifications, alertes, résolution automatique) ----------

async function usersByRoles(tx: Tx, companyId: string, roles: string[]) {
  const rows = await tx
    .select({ userId: memberships.userId })
    .from(memberships)
    .where(and(eq(memberships.companyId, companyId), eq(memberships.status, "active"), inArray(memberships.role, roles as ("owner" | "admin")[])));
  return rows.map((r) => r.userId);
}

async function usersOfWorkers(tx: Tx, workerIds: string[]) {
  if (!workerIds.length) return [];
  const rows = await tx
    .select({ userId: memberships.userId })
    .from(workers)
    .innerJoin(memberships, eq(memberships.id, workers.membershipId))
    .where(inArray(workers.id, workerIds));
  return rows.map((r) => r.userId);
}

async function siteManagerUsers(tx: Tx, siteIds: string[]) {
  if (!siteIds.length) return [];
  const mgr = await tx.select({ id: sites.managerEmployeeId }).from(sites).where(inArray(sites.id, siteIds));
  return usersOfWorkers(tx, mgr.map((m) => m.id).filter(Boolean) as string[]);
}

/**
 * Notification selon les préférences de chacun (catégorie : application, email).
 * Les notifications urgentes (priorité 1) restent toujours visibles dans l'application.
 * Désactivée dans l'application mais demandée par email : la ligne sert de file d'envoi, marquée lue.
 */
export async function notify(tx: Tx, companyId: string, userIds: string[], n: { type: string; title: string; body?: string; link?: string; priority?: number }, exceptUserId?: string | null) {
  const unique = [...new Set(userIds)].filter((u) => u && u !== exceptUserId);
  if (!unique.length) return;
  const priority = n.priority ?? 2;
  const category = categoryOf(n.type);
  const prefs = await tx
    .select()
    .from(notificationPreferences)
    .where(and(eq(notificationPreferences.companyId, companyId), inArray(notificationPreferences.userId, unique), eq(notificationPreferences.type, category)));
  const rows = unique.flatMap((userId) => {
    const p = prefs.find((x) => x.userId === userId);
    const inApp = priority === 1 || (p?.inApp ?? true);
    const email = p?.email ?? false;
    const push = p?.push ?? true;
    if (!inApp && !email && !push) return [];
    return [{ companyId, userId, type: n.type, title: n.title.slice(0, 200), body: n.body?.slice(0, 2000), link: n.link, priority, readAt: inApp ? null : new Date(), emailStatus: email ? "pending" : null, pushStatus: push ? "pending" : null }];
  });
  if (rows.length) {
    await tx.insert(notifications).values(rows);
    await publish(tx, { c: companyId, k: "notification", u: rows.filter((r) => !r.readAt).map((r) => r.userId) });
  }
}

/** Alerte vivante dédupliquée par clé : réapparition = incrément, pas de doublon. */
export async function upsertAlert(
  tx: Tx,
  companyId: string,
  a: { key: string; type: string; severity: number; title: string; body?: string; siteId?: string | null; entityType?: string; entityId?: string; suggestion?: { text: string; tool?: string; input?: Record<string, unknown> } },
) {
  await tx
    .insert(alerts)
    .values({ companyId, ...a })
    .onConflictDoUpdate({
      target: [alerts.companyId, alerts.key],
      set: {
        title: a.title,
        body: a.body,
        severity: a.severity,
        suggestion: a.suggestion,
        lastSeenAt: new Date(),
        occurrences: sql`${alerts.occurrences} + 1`,
        // Une alerte ignorée reste ignorée ; une alerte résolue se rouvre si le problème revient.
        status: sql`case when ${alerts.status} = 'dismissed' then 'dismissed' else 'open' end`,
        resolvedAt: null,
      },
    });
}

export async function resolveAlerts(tx: Tx, companyId: string, keys: string[]) {
  if (!keys.length) return;
  await tx.update(alerts).set({ status: "resolved", resolvedAt: new Date() }).where(and(eq(alerts.companyId, companyId), inArray(alerts.key, keys), eq(alerts.status, "open")));
}

/** Une alerte ignorée ne doit pas cacher un nouvel épisode : le signal suivant la rouvre. */
const wakeAlert = (tx: Tx, companyId: string, key: string) => tx.update(alerts).set({ status: "resolved" }).where(and(eq(alerts.companyId, companyId), eq(alerts.key, key), eq(alerts.status, "dismissed")));

async function siteNamed(tx: Tx, id: unknown) {
  if (!id) return null;
  return (await tx.select({ name: sites.name }).from(sites).where(eq(sites.id, id as string)))[0]?.name ?? null;
}

async function builtInReactions(tx: Tx, ev: Event) {
  const p = ev.payload as Record<string, unknown>;
  const c = ev.companyId;
  const actor = ev.actorUserId;
  // Fin de chantier : c'est le moment de noter ce qu'on a appris.
  if (ev.entityType === "site" && (p.to as { status?: string } | undefined)?.status === "completed" && (p.from as { status?: string } | undefined)?.status !== "completed")
    await notify(tx, c, await usersByRoles(tx, c, ["owner", "admin", "site_manager"]), { type: "site_lessons", title: `« ${p.name} » est terminé : qu'avez-vous appris ?`, body: "Notez un problème et sa solution : l'entreprise s'en servira sur les prochains chantiers.", link: `/memoire?site=${ev.entityId}` });
  switch (ev.type) {
    case "task.created": {
      const ids = (p.assigneeIds as string[]) ?? [];
      await notify(tx, c, await usersOfWorkers(tx, ids), { type: "task", title: `Nouvelle tâche : ${p.title}`, link: `/planning/tasks/${ev.entityId}` }, actor);
      break;
    }
    case "task.commented":
    case "task.proof_added": {
      // Équipe de la tâche, personne qui l'a créée et participants à la discussion.
      const [t] = await tx.select({ createdBy: tasks.createdBy }).from(tasks).where(eq(tasks.id, ev.entityId!));
      if (!t) break;
      const team = await tx.select({ id: taskAssignees.workerId }).from(taskAssignees).where(eq(taskAssignees.taskId, ev.entityId!));
      const talk = await tx.select({ userId: taskComments.userId }).from(taskComments).where(eq(taskComments.taskId, ev.entityId!));
      const who = [...(await usersOfWorkers(tx, team.map((x) => x.id))), ...talk.map((x) => x.userId), ...(t.createdBy ? [t.createdBy] : [])];
      const active = who.length ? await tx.select({ userId: memberships.userId }).from(memberships).where(and(eq(memberships.companyId, c), eq(memberships.status, "active"), inArray(memberships.userId, who))) : [];
      await notify(tx, c, active.map((x) => x.userId), { type: "task", title: `${ev.type === "task.commented" ? "Commentaire" : "Preuve ajoutée"} : ${p.title}`, body: p.preview ? String(p.preview) : undefined, link: `/planning/tasks/${ev.entityId}` }, actor);
      break;
    }
    case "message.posted": {
      if (p.kind !== "direct" && p.kind !== "group") break;
      const [m] = await tx.select({ id: messages.id }).from(messages).where(and(eq(messages.id, ev.entityId!), isNull(messages.deletedAt)));
      if (!m) break; // retiré entre-temps (bouton Annuler)
      const people = await tx.select({ userId: users.id, name: users.name }).from(channelMembers).innerJoin(memberships, eq(memberships.id, channelMembers.membershipId)).innerJoin(users, eq(users.id, memberships.userId)).where(and(eq(channelMembers.channelId, p.channelId as string), eq(channelMembers.muted, false)));
      const author = people.find((x) => x.userId === actor)?.name ?? "l'équipe";
      await notify(tx, c, people.map((x) => x.userId), { type: "message", title: `Message de ${author}${p.kind === "group" && p.name ? ` dans ${p.name}` : ""}`, body: String(p.preview || "Pièce jointe"), link: `/messages/${p.channelId}#${m.id}` }, actor);
      break;
    }
    case "task.blocked": {
      const siteIds = p.siteId ? [p.siteId as string] : [];
      const users = [...(await usersByRoles(tx, c, ["owner", "admin"])), ...(await siteManagerUsers(tx, siteIds))];
      await notify(tx, c, users, { type: "task_blocked", title: `Tâche bloquée : ${p.title}`, body: String(p.blockedReason ?? ""), link: `/planning/tasks/${ev.entityId}`, priority: 1 }, actor);
      await upsertAlert(tx, c, {
        key: `task_blocked:${ev.entityId}`,
        type: "task_blocked",
        severity: 1,
        title: `Tâche bloquée : ${p.title}`,
        body: String(p.blockedReason ?? ""),
        siteId: (p.siteId as string) ?? null,
        entityType: "task",
        entityId: ev.entityId ?? undefined,
        suggestion: { text: "Demander à l'assistant d'analyser le blocage et de proposer une solution (commande, réorganisation)." },
      });
      break;
    }
    case "task.done":
    case "task.validated":
    case "task.in_progress":
    case "task.todo":
    case "task.cancelled":
    case "task.deleted":
      await resolveAlerts(tx, c, [`task_blocked:${ev.entityId}`]);
      break;
    case "site.workers_assigned": {
      await notify(tx, c, await usersOfWorkers(tx, (p.workerIds as string[]) ?? []), { type: "assignment", title: "Nouvelle affectation de chantier", body: p.startDate ? periodFr(p.startDate as string, p.endDate as string).replace(/^./, (l) => l.toUpperCase()) : undefined, link: `/sites/${ev.entityId}` }, actor);
      break;
    }
    case "absence.requested": {
      const users = [...(await usersByRoles(tx, c, ["owner", "admin"])), ...(await siteManagerUsers(tx, (p.siteIds as string[]) ?? []))];
      await notify(tx, c, users, { type: "absence", title: `${p.workerName} demande une absence`, body: `${periodFr(p.startDate as string, p.endDate as string)}. À accepter ou refuser.`, link: "/team/absences", priority: 1 }, actor);
      break;
    }
    // Le patron est prévenu tout de suite ; les chefs des chantiers touchés savent l'absence, pas sa raison.
    case "absence.sick_declared": {
      const bosses = await usersByRoles(tx, c, ["owner", "admin"]);
      const when = periodFr(p.startDate as string, p.endDate as string);
      await notify(tx, c, bosses, { type: "absence", title: `${p.workerName} est en arrêt maladie`, body: `${when}. Confirmez l'avoir vu.`, link: "/team/absences", priority: 1 }, actor);
      await notify(tx, c, (await siteManagerUsers(tx, (p.siteIds as string[]) ?? [])).filter((u) => !bosses.includes(u)), { type: "absence", title: `${p.workerName} est absent ${when}`, body: "Pensez à réorganiser l'équipe.", link: "/planning", priority: 1 }, actor);
      break;
    }
    case "absence.acknowledged":
      await notify(tx, c, await usersOfWorkers(tx, [p.workerId as string]), { type: "absence", title: "Votre arrêt a été vu par votre responsable", body: periodFr(p.startDate as string, p.endDate as string), link: "/team/absences" }, actor);
      break;
    case "absence.proof_added":
      await resolveAlerts(tx, c, [`absence_proof:${ev.entityId}`]);
      if (!p.paper) await notify(tx, c, await usersByRoles(tx, c, ["owner", "admin"]), { type: "absence", title: `Justificatif reçu : ${p.workerName}`, body: `Arrêt ${periodFr(p.startDate as string, p.endDate as string)}`, link: "/team/absences" }, actor);
      break;
    case "absence.approved":
    case "absence.rejected": {
      const ok = ev.type === "absence.approved";
      await notify(tx, c, await usersOfWorkers(tx, [p.workerId as string]), { type: "absence", title: `Votre absence est ${ok ? "acceptée" : "refusée"}`, body: [periodFr(p.startDate as string, p.endDate as string), p.note].filter(Boolean).join(". "), link: "/team/absences", priority: 1 }, actor);
      break;
    }
    case "time.auto_closed":
      await notify(tx, c, await usersOfWorkers(tx, [p.workerId as string]), { type: "time", title: "Pointage oublié : à quelle heure avez-vous fini ?", body: `Votre pointage du ${dateFr(p.startedAt as string)} a été arrêté automatiquement. Indiquez l'heure réelle.`, link: "/time", priority: 1 });
      break;
    case "time.confirmed":
      await resolveAlerts(tx, c, [`time_open:${ev.entityId}`]);
      break;
    case "quote.renewal_requested": {
      await notify(tx, c, await usersByRoles(tx, c, ["owner", "admin"]), { type: "quote_renewal", title: `Le client veut une mise à jour du devis ${p.number}`, body: "Sa date de validité est dépassée. Prolongez-le ou révisez les prix.", link: `/quotes/${ev.entityId}`, priority: 1 });
      await upsertAlert(tx, c, { key: `quote_renewal:${ev.entityId}`, type: "quote_renewal", severity: 2, title: `Devis ${p.number} : le client demande une mise à jour`, body: String(p.title ?? ""), siteId: (p.siteId as string) ?? null, entityType: "quote", entityId: ev.entityId ?? undefined });
      break;
    }
    case "quote.extended": {
      await resolveAlerts(tx, c, [`quote_renewal:${ev.entityId}`]);
      if (!p.sent) break;
      const portal = await tx.select({ userId: memberships.userId }).from(clients).innerJoin(memberships, eq(memberships.id, clients.portalMembershipId)).where(eq(clients.id, p.clientId as string));
      await notify(tx, c, portal.map((x) => x.userId), { type: "quote_renewal", title: `Devis ${p.number} : valable jusqu'au ${dateFr(p.validUntil as string)}`, link: `/portal/quotes/${ev.entityId}`, priority: 1 }, actor);
      break;
    }
    case "absence.created": {
      const siteIds = (p.siteIds as string[]) ?? [];
      const taskIds = (p.taskIds as string[]) ?? [];
      if (siteIds.length || taskIds.length) {
        const names = siteIds.length ? await tx.select({ id: sites.id, name: sites.name }).from(sites).where(inArray(sites.id, siteIds)) : [];
        await upsertAlert(tx, c, {
          key: `absence_impact:${ev.entityId}`,
          type: "absence_impact",
          severity: 1,
          title: `${p.workerName} absent ${periodFr(p.startDate as string, p.endDate as string)}`,
          body: [names.length && `Chantier${names.length > 1 ? "s" : ""} : ${names.map((n) => n.name).join(", ")}.`, taskIds.length && `${taskIds.length} tâche${taskIds.length > 1 ? "s" : ""} à confier à quelqu'un d'autre.`].filter(Boolean).join(" "),
          siteId: siteIds[0] ?? null,
          entityType: "absence",
          entityId: ev.entityId ?? undefined,
          suggestion: { text: `Réorganise les équipes pour couvrir l'absence de ${p.workerName} ${periodFr(p.startDate as string, p.endDate as string)}.` },
        });
      }
      break;
    }
    case "site.deleted":
      await tx.update(alerts).set({ status: "resolved", resolvedAt: new Date() }).where(and(eq(alerts.companyId, c), eq(alerts.siteId, ev.entityId!), eq(alerts.status, "open")));
      break;
    case "absence.deleted":
      await resolveAlerts(tx, c, [`absence_impact:${ev.entityId}`, `absence_proof:${ev.entityId}`]);
      break;
    case "quote.accepted":
      await notify(tx, c, await usersByRoles(tx, c, ["owner", "admin"]), { type: "quote_accepted", title: `Devis ${p.number} ${p.signedByName ? `signé en ligne par ${p.signedByName}` : "accepté"}`, link: `/quotes/${ev.entityId}`, priority: 1 }, p.byClient ? null : actor);
      await resolveAlerts(tx, c, [`quote_followup:${ev.entityId}`, `quote_renewal:${ev.entityId}`]);
      // Avenant signé : le travail en plus qu'il couvre est réglé.
      await tx.update(siteFindings).set({ status: "resolved", decisionNote: `Devis ${p.number} accepté` }).where(and(eq(siteFindings.companyId, c), eq(siteFindings.quoteId, ev.entityId!), inArray(siteFindings.status, ["open", "confirmed"])));
      break;
    case "quote.refused":
      await notify(tx, c, await usersByRoles(tx, c, ["owner", "admin"]), { type: "quote_refused", title: `Devis ${p.number} refusé`, body: String(p.reason ?? ""), link: `/quotes/${ev.entityId}` }, p.byClient ? null : actor);
      await resolveAlerts(tx, c, [`quote_followup:${ev.entityId}`, `quote_renewal:${ev.entityId}`]);
      break;
    case "quote.withdrawn":
      await notify(tx, c, await usersByRoles(tx, c, ["owner", "admin"]), { type: "quote_refused", title: `Devis ${p.number} : le client se rétracte`, body: "Ne commencez pas les travaux, ou arrêtez-les. Les sommes déjà versées sont à rembourser sous 14 jours : faites un avoir sur la facture d'acompte, puis « Rendre ».", link: `/quotes/${ev.entityId}`, priority: 1 });
      break;
    case "payment.received":
      // Paiement partiel fait en ligne par le client : personne ne l'a saisi, le patron ne le saurait pas.
      if (ev.actorKind === "system") await notify(tx, c, await usersByRoles(tx, c, ["owner"]), { type: "invoice_paid", title: `Facture ${p.number} : ${euros(Number(p.amountCents))} reçus`, link: `/invoices/${ev.entityId}` });
      break;
    case "invoice.paid":
      await notify(tx, c, await usersByRoles(tx, c, ["owner"]), { type: "invoice_paid", title: `Facture ${p.number} payée`, link: `/invoices/${ev.entityId}` }, ev.actorKind === "system" ? null : actor);
      await resolveAlerts(tx, c, [`invoice_overdue:${ev.entityId}`]);
      break;
    case "site.blocker_reported":
    case "site.incident_reported": {
      const users = [...(await usersByRoles(tx, c, ["owner", "admin"])), ...(await siteManagerUsers(tx, [ev.entityId!]))];
      await notify(tx, c, users, { type: "incident", title: `${ev.type === "site.blocker_reported" ? "Blocage" : "Incident"} : ${p.title}`, link: `/sites/${ev.entityId}`, priority: Number(p.severity ?? 2) }, actor);
      if (ev.type === "site.blocker_reported") {
        await upsertAlert(tx, c, { key: `site_blocker:${p.eventId}`, type: "site_blocker", severity: 1, title: `Blocage : ${p.title}`, siteId: ev.entityId, entityType: "site_event", entityId: p.eventId as string, suggestion: { text: "Analyser le blocage : stocks, fournisseurs, impact planning." } });
      }
      break;
    }
    case "site.event_resolved":
      await resolveAlerts(tx, c, [`site_blocker:${p.eventId}`]);
      break;
    case "site.rescheduled": {
      const team = await tx.select({ id: siteAssignments.workerId }).from(siteAssignments).where(eq(siteAssignments.siteId, ev.entityId!));
      await notify(tx, c, await usersOfWorkers(tx, team.map((t) => t.id)), { type: "planning", title: "Dates de chantier modifiées", body: `Nouvelle date de début : ${dateFr((p.startDate as string) ?? (p.to as { startDate?: string })?.startDate)}`, link: `/sites/${ev.entityId}` }, actor);
      break;
    }
    case "task.rescheduled": {
      const a = await tx.select({ id: taskAssignees.workerId }).from(taskAssignees).where(eq(taskAssignees.taskId, ev.entityId!));
      await notify(tx, c, await usersOfWorkers(tx, a.map((x) => x.id)), { type: "planning", title: "Échéance de tâche modifiée", link: `/planning/tasks/${ev.entityId}` }, actor);
      break;
    }
    // ---------- BTP IA Connect ----------
    case "device.alarm": {
      const [d] = await tx.select({ first: workers.firstName, last: workers.lastName }).from(connectDevices).innerJoin(workers, eq(workers.id, connectDevices.workerId)).where(eq(connectDevices.id, ev.entityId!));
      const site = await siteNamed(tx, p.siteId);
      const title = `${p.label} : ${d ? `${d.first} ${d.last}`.trim() : p.name}`;
      const body = [site && `Chantier ${site}.`, `Signal reçu à ${new Date(p.at as string).toLocaleTimeString("fr-FR", { timeZone: "Europe/Paris", hour: "2-digit", minute: "2-digit" })}.`, "Appelez la personne ou un collègue sur place. En cas de danger : 15, 18 ou 112."].filter(Boolean).join(" ");
      const users = [...(await usersByRoles(tx, c, ["owner", "admin"])), ...(await siteManagerUsers(tx, p.siteId ? [p.siteId as string] : []))];
      await notify(tx, c, users, { type: "device", title, body, link: `/connect/devices/${ev.entityId}`, priority: 1 });
      await wakeAlert(tx, c, `device_alarm:${ev.entityId}`);
      await upsertAlert(tx, c, { key: `device_alarm:${ev.entityId}`, type: "device_alarm", severity: 1, title, body, siteId: (p.siteId as string) ?? null, entityType: "connect_device", entityId: ev.entityId! });
      break;
    }
    case "device.threshold": {
      const site = await siteNamed(tx, p.siteId);
      const title = `${p.label} ${p.over ? "au-dessus" : "en dessous"} de la limite : ${p.text}${site ? `, ${site}` : ""}`;
      const body = `${p.name}. Limite réglée : ${p.limit}.`;
      // Le chef du chantier d'abord ; sans lui, les responsables de l'entreprise.
      const chief = await siteManagerUsers(tx, p.siteId ? [p.siteId as string] : []);
      await notify(tx, c, chief.length ? chief : await usersByRoles(tx, c, ["owner", "admin"]), { type: "device", title, body, link: `/connect/devices/${ev.entityId}`, priority: 1 });
      await wakeAlert(tx, c, `device_threshold:${ev.entityId}:${p.metric}`);
      await upsertAlert(tx, c, { key: `device_threshold:${ev.entityId}:${p.metric}`, type: "device_threshold", severity: 2, title, body, siteId: (p.siteId as string) ?? null, entityType: "connect_device", entityId: ev.entityId!, suggestion: { text: `${title}. ${body} Que faut-il vérifier sur ce chantier, et faut-il décaler une tâche ?` } });
      break;
    }
    case "device.back_to_normal":
      await resolveAlerts(tx, c, ((p.metrics as string[]) ?? []).map((m) => `device_threshold:${ev.entityId}:${m}`));
      break;
    case "device.located": {
      const [to, from] = [await siteNamed(tx, p.siteId), await siteNamed(tx, p.from)];
      await wakeAlert(tx, c, `device_moved:${ev.entityId}`);
      await upsertAlert(tx, c, { key: `device_moved:${ev.entityId}`, type: "device_moved", severity: 2, title: `${p.name} est sur ${to}`, body: `Rangé dans BTP IA : ${from ?? "au dépôt"}. Confirmez le déplacement ou corrigez.`, siteId: p.siteId as string, entityType: "connect_device", entityId: ev.entityId! });
      break;
    }
    // Le matériel a changé de chantier, à la main ou d'après sa balise : l'appareil suit.
    case "surplus.transfer_proposed": {
      const p = ev.payload as { siteId: string | null; toSiteId: string; label: string; quantity: number; unit: string };
      const who = await siteManagerUsers(tx, [p.siteId, p.toSiteId].filter((x): x is string => !!x));
      await notify(tx, ev.companyId, [...who, ...(await usersByRoles(tx, ev.companyId, ["owner", "admin"]))], { type: "surplus", title: `Transfert proposé : ${p.quantity} ${p.unit} de ${p.label}`, body: "À accepter ou à refuser.", link: "/materiaux" }, ev.actorUserId);
      break;
    }
    case "stock.equipment_moved": {
      const moved = await tx.update(connectDevices).set({ siteId: (p.siteId as string) ?? null, state: sql`${connectDevices.state} - 'proposed' - 'place'` }).where(and(eq(connectDevices.companyId, c), eq(connectDevices.stockItemId, ev.entityId!))).returning({ id: connectDevices.id });
      await resolveAlerts(tx, c, moved.map((d) => `device_moved:${d.id}`));
      break;
    }
    case "device.paused":
    case "device.removed":
      await tx.update(alerts).set({ status: "resolved", resolvedAt: new Date() }).where(and(eq(alerts.companyId, c), eq(alerts.entityId, ev.entityId!), eq(alerts.entityType, "connect_device"), eq(alerts.status, "open")));
      break;
    case "device.discovered":
      await notify(tx, c, await usersByRoles(tx, c, ["owner", "admin"]), { type: "device", title: `Nouvel appareil à identifier : ${p.name}`, body: `Vu par ${p.hub}. Ses données sont ignorées tant que vous ne l'avez pas accepté.`, link: `/connect/devices/${ev.entityId}` });
      break;
    case "connect.order_requested":
      await notify(tx, c, await usersByRoles(tx, c, ["owner", "admin"]), { type: "device_order", title: `${p.by} demande : ${p.name}${Number(p.quantity) > 1 ? ` × ${p.quantity}` : ""}`, body: "À valider ou refuser.", link: `/connect/orders/${ev.entityId}`, priority: 1 }, actor);
      break;
    case "connect.order_approved":
    case "connect.order_refused":
    case "connect.order_received":
    case "connect.order_paid":
    case "connect.order_ordered":
    case "connect.order_refunded":
      if (p.requestedBy) await notify(tx, c, [p.requestedBy as string], { type: "device_order", title: `${p.name} : ${{ approved: "demande acceptée", refused: "demande refusée", received: "bien reçu", paid: "payé, en préparation", ordered: "en cours de livraison", refunded: "commande remboursée" }[ev.type.slice(14)]}`, link: `/connect/orders/${ev.entityId}` }, actor);
      break;
  }
}
