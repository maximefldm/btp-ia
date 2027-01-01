import "server-only";
import { and, eq, getTableName, inArray, isNotNull, isNull, lt, ne, notInArray, or, sql, type SQL } from "drizzle-orm";
import { relayConfigured } from "../lib/ice";
import { getTableConfig, PgTable } from "drizzle-orm/pg-core";
import { z } from "zod";
import { db, withSystem, type Tx } from "../db";
import * as schema from "../db/schema";
import { cutAccess } from "./workers";
import { buildings, buildingEvents, siteCaptures, callNotes, disputes, siteHandovers, agentRuns, aiConversations, appointments, auditLogs, automationRuns, autoMessages, calls, clients, companies, companyConnections, connectDevices, connectReadings, dailyBriefs, documents, domainEvents, expertRequests, inboxMessages, landStudies, invitations, invoices, jobAds, memberships, notifications, prospects, quoteSignatures, quotes, resourceShares, sessions, sites, subscriptions, timeEntries, users, workers, absences, clientNotes, opportunities, supportTickets, workerCertifications } from "../db/schema";
import { verifyPassword } from "../auth/password";
import { record } from "../events/record";
import { AppError, forbidden, notFound } from "../lib/errors";
import { storage } from "../lib/storage";
import { loadCtx, requirePerm, type Ctx } from "../permissions";
import { CLOSURE_DAYS, HISTORY_DAYS, LOG_DAYS, LOG_IP_DAYS, RETENTION, RETENTION_KEYS, retentionDays, type RetentionKey } from "@/lib/privacy";
import { parse, zId } from "./_base";
import { inboxVoiceKey } from "./documents";
import { forgetGrants } from "./contacts";
import { autoClosureValid } from "./expiry";

/**
 * RGPD : durées de conservation, effacement d'un client ou d'un ancien salarié, fermeture d'une entreprise.
 * Les exports et la suppression du compte personnel sont dans gdpr.ts.
 */

/** Transaction autorisée à passer outre la protection des factures émises et du journal (déclencheurs SQL). */
const withErase = <T>(fn: (tx: Tx) => Promise<T>) =>
  withSystem(async (tx) => {
    await tx.execute(sql`select set_config('app.erase', 'on', true)`);
    return fn(tx);
  });

const before = (days: number) => new Date(Date.now() - days * 86_400_000);

/* ---------- Durées de conservation ---------- */

const retentionInput = z.object(Object.fromEntries(RETENTION_KEYS.map((k) => [k, z.number().int().min(RETENTION[k].min).max(RETENTION[k].max)])) as Record<RetentionKey, z.ZodNumber>);

export async function saveRetention(ctx: Ctx, input: unknown) {
  requirePerm(ctx, "admin.settings");
  const retention = parse(retentionInput, input);
  await patchSettings(ctx, { retention }, { type: "company.retention_updated", payload: retention });
}

async function patchSettings(ctx: Ctx, patch: Partial<schema.CompanySettings>, event: Parameters<typeof record>[2]) {
  await withSystem(async (tx) => {
    await tx.update(companies).set({ settings: sql`${companies.settings} || ${JSON.stringify(patch)}::jsonb` }).where(eq(companies.id, ctx.companyId));
    await record(tx, ctx, { entityType: "company", entityId: ctx.companyId, ...event });
  });
}

/** Tâche quotidienne : efface ce qui a dépassé sa durée de conservation, entreprise par entreprise. */
export async function applyRetention() {
  for (const c of await db.select({ id: companies.id, settings: companies.settings }).from(companies)) {
    const old = (k: RetentionKey) => before(retentionDays(c.settings, k));
    await withErase(async (tx) => {
      await tx.update(timeEntries).set({ latitude: null, longitude: null }).where(and(eq(timeEntries.companyId, c.id), isNotNull(timeEntries.latitude), lt(timeEntries.startedAt, old("geo"))));
      // Positions des appareils connectés : même durée. Relevés de plus d'un an effacés, sauf les cotes, qui servent aux travaux.
      await tx.update(connectReadings).set({ latitude: null, longitude: null }).where(and(eq(connectReadings.companyId, c.id), isNotNull(connectReadings.latitude), lt(connectReadings.at, old("geo"))));
      await tx.update(connectDevices).set({ latitude: null, longitude: null, positionAt: null }).where(and(eq(connectDevices.companyId, c.id), lt(connectDevices.positionAt, old("geo"))));
      await tx.delete(connectReadings).where(and(eq(connectReadings.companyId, c.id), ne(connectReadings.kind, "measure"), lt(connectReadings.at, before(HISTORY_DAYS))));
      await tx.delete(inboxMessages).where(and(eq(inboxMessages.companyId, c.id), or(and(eq(inboxMessages.channel, "call"), lt(inboxMessages.receivedAt, old("calls"))), lt(inboxMessages.receivedAt, old("inbox")))));
      await tx.delete(aiConversations).where(and(eq(aiConversations.companyId, c.id), lt(aiConversations.updatedAt, old("ai"))));
      // Paroles transcrites : les phrases partent, le résumé et les actions restent.
      await tx.update(siteCaptures).set({ text: null, points: sql`(select coalesce(jsonb_agg(p || '{"quote":null}'), '[]') from jsonb_array_elements(${siteCaptures.points}) p)` }).where(and(eq(siteCaptures.companyId, c.id), isNotNull(siteCaptures.text), lt(siteCaptures.createdAt, old("captures"))));
      // Appels écrits : même règle. Le brief part avec l'appel, au bout d'un an.
      await tx.update(callNotes).set({ lines: [], points: sql`(select coalesce(jsonb_agg(p || '{"quote":null}'), '[]') from jsonb_array_elements(${callNotes.points}) p)` }).where(and(eq(callNotes.companyId, c.id), sql`${callNotes.lines} <> '[]'::jsonb`, lt(callNotes.createdAt, old("calls"))));
      const history = before(HISTORY_DAYS);
      await tx.delete(calls).where(and(eq(calls.companyId, c.id), lt(calls.createdAt, history)));
      // Une ligne d'envoi automatique sert aussi d'anti-doublon : un an suffit, aucune clé ne resservira.
      await tx.delete(autoMessages).where(and(eq(autoMessages.companyId, c.id), lt(autoMessages.createdAt, history)));
      await tx.delete(notifications).where(and(eq(notifications.companyId, c.id), lt(notifications.createdAt, history)));
      await tx.delete(dailyBriefs).where(and(eq(dailyBriefs.companyId, c.id), lt(dailyBriefs.createdAt, history)));
      await tx.delete(agentRuns).where(and(eq(agentRuns.companyId, c.id), ne(agentRuns.status, "running"), lt(agentRuns.createdAt, history)));
      await tx.delete(automationRuns).where(and(eq(automationRuns.companyId, c.id), inArray(automationRuns.status, ["completed", "failed", "cancelled"]), lt(automationRuns.createdAt, history)));
      await tx.update(auditLogs).set({ ip: null }).where(and(eq(auditLogs.companyId, c.id), isNotNull(auditLogs.ip), lt(auditLogs.createdAt, before(LOG_IP_DAYS))));
      await tx.delete(auditLogs).where(and(eq(auditLogs.companyId, c.id), lt(auditLogs.createdAt, before(LOG_DAYS))));
      // Dossiers transmis à un bureau d'études : nom et email du destinataire.
      await tx.delete(expertRequests).where(and(eq(expertRequests.companyId, c.id), lt(expertRequests.createdAt, before(LOG_DAYS))));
      // Les événements portent des noms dans leur contenu et servent d'anti-doublon aux alertes : mêmes 3 ans que le journal.
      await tx.delete(domainEvents).where(and(eq(domainEvents.companyId, c.id), isNotNull(domainEvents.processedAt), lt(domainEvents.createdAt, before(LOG_DAYS))));
    }).catch((e) => console.error("[retention]", c.id, e)); // une entreprise en échec ne bloque pas les autres
  }
}

/* ---------- Effacement d'une personne ---------- */

const eraseInput = z.object({ id: zId, confirm: z.string() });
function checkErase(ctx: Ctx, input: unknown) {
  if (ctx.role !== "owner" && ctx.role !== "admin") throw forbidden("Seul le patron ou un administrateur peut effacer une personne");
  const d = parse(eraseInput, input);
  if (d.confirm.trim().toUpperCase() !== "EFFACER") throw new AppError("Tapez EFFACER pour confirmer", "invalid");
  return d.id;
}

/** Retire les données jointes aux traces d'une fiche : l'action et sa date restent. */
async function scrubTraces(tx: Tx, companyId: string, entityId: string) {
  await tx.update(auditLogs).set({ data: null }).where(and(eq(auditLogs.companyId, companyId), eq(auditLogs.entityId, entityId)));
  await tx.update(domainEvents).set({ payload: {} }).where(and(eq(domainEvents.companyId, companyId), eq(domainEvents.entityId, entityId), isNotNull(domainEvents.processedAt)));
}

/**
 * Demande d'effacement d'un client.
 * - Facture émise ou devis accepté : nom et adresse restent (comptabilité 10 ans, garantie décennale), tout le reste part.
 * - Sinon : devis et brouillons supprimés, fiche et chantiers rendus anonymes.
 */
export async function eraseClient(ctx: Ctx, input: unknown) {
  requirePerm(ctx, "clients.delete");
  const id = checkErase(ctx, input);
  return withErase(async (tx) => {
    const [c] = await tx.select().from(clients).where(and(eq(clients.companyId, ctx.companyId), eq(clients.id, id))).for("update");
    if (!c) throw notFound("Client");
    const [invoice] = await tx.select({ id: invoices.id }).from(invoices).where(and(eq(invoices.clientId, id), ne(invoices.status, "draft"))).limit(1);
    const [signed] = await tx.select({ id: quotes.id }).from(quotes).where(and(eq(quotes.clientId, id), eq(quotes.status, "accepted"))).limit(1);
    const legal = !!(invoice || signed);
    // Un litige ouvert justifie de garder les données (défense de droits en justice, RGPD article 17.3 e). Clos, il part avec la fiche.
    const about = and(eq(disputes.companyId, ctx.companyId), or(eq(disputes.clientId, id), inArray(disputes.siteId, tx.select({ id: sites.id }).from(sites).where(eq(sites.clientId, id)))));
    const [open] = await tx.select({ number: disputes.number }).from(disputes).where(and(about, eq(disputes.status, "open"))).limit(1);
    if (open) throw new AppError(`Le litige ${open.number} est ouvert avec ce client : ses données servent à votre défense. Clôturez-le avant d'effacer la fiche.`, "conflict");
    await tx.delete(disputes).where(about);

    const addresses = [c.email && sql`lower(${inboxMessages.fromAddr}) = ${c.email.toLowerCase()}`, c.email && sql`lower(${inboxMessages.toAddr}) = ${c.email.toLowerCase()}`].filter(Boolean) as SQL[];
    await tx.delete(inboxMessages).where(and(eq(inboxMessages.companyId, ctx.companyId), or(eq(inboxMessages.clientId, id), ...addresses)));
    await tx.delete(autoMessages).where(and(eq(autoMessages.companyId, ctx.companyId), or(inArray(autoMessages.entityId, tx.select({ id: appointments.id }).from(appointments).where(eq(appointments.clientId, id))), and(eq(autoMessages.kind, "weekly"), inArray(autoMessages.entityId, tx.select({ id: sites.id }).from(sites).where(eq(sites.clientId, id)))))));
    await tx.delete(appointments).where(and(eq(appointments.companyId, ctx.companyId), eq(appointments.clientId, id)));
    await tx.delete(clientNotes).where(and(eq(clientNotes.companyId, ctx.companyId), eq(clientNotes.clientId, id)));
    await tx.delete(opportunities).where(and(eq(opportunities.companyId, ctx.companyId), eq(opportunities.clientId, id)));
    await tx.delete(invitations).where(and(eq(invitations.companyId, ctx.companyId), eq(invitations.clientId, id)));
    const linked = (await tx.select({ id: prospects.id }).from(prospects).where(and(eq(prospects.companyId, ctx.companyId), eq(prospects.clientId, id)))).map((p) => p.id);
    if (linked.length) {
      await tx.delete(jobAds).where(inArray(jobAds.prospectId, linked));
      await tx.delete(prospects).where(inArray(prospects.id, linked));
    }
    await forgetGrants(tx, c, ctx.companyId);
    if (c.portalMembershipId) {
      await tx.update(memberships).set({ status: "disabled", updatedAt: new Date() }).where(eq(memberships.id, c.portalMembershipId));
      await tx.delete(resourceShares).where(eq(resourceShares.membershipId, c.portalMembershipId));
    }

    const siteIds = (await tx.select({ id: sites.id }).from(sites).where(eq(sites.clientId, id))).map((s) => s.id);
    if (siteIds.length) {
      // Dossiers transmis (le message peut nommer le client, le lien ouvre ses documents) et adresses étudiées.
      await tx.delete(expertRequests).where(inArray(expertRequests.siteId, siteIds));
      // Dossier de fin de chantier : destinataire oublié et lien coupé. Le dossier lui-même suit la garantie.
      await tx.update(siteHandovers).set({ recipientName: null, recipientEmail: null, tokenHash: null, expiresAt: null }).where(inArray(siteHandovers.siteId, siteIds));
      // Fiches de terrain : paroles transcrites et comptes rendus de réunion, sans valeur comptable.
      await tx.delete(siteCaptures).where(inArray(siteCaptures.siteId, siteIds));
      if (!legal) await tx.delete(landStudies).where(inArray(landStudies.siteId, siteIds));
    }
    // Passeport du bâtiment : lien coupé et destinataire oublié. Sans obligation légale, il ne dit plus où ni chez qui.
    const homes = (await tx.update(buildings).set({ tokenHash: null, expiresAt: null, sharedWith: null, notes: null, ...(legal ? {} : { name: "Bâtiment effacé", address: null, postalCode: null, city: null, cadastralRef: null, clientId: null }) }).where(eq(buildings.clientId, id)).returning({ id: buildings.id })).map((b) => b.id);
    if (!legal && homes.length) await tx.update(buildingEvents).set({ detail: null, doneBy: null }).where(inArray(buildingEvents.buildingId, homes));
    if (!legal) {
      await tx.delete(invoices).where(eq(invoices.clientId, id));
      await tx.delete(quotes).where(eq(quotes.clientId, id));
      await tx
        .update(sites)
        .set({ name: sql`'Chantier ' || ${sites.reference}`, description: null, address: null, city: null, postalCode: null, latitude: null, longitude: null, accessInfo: null, instructions: null, setup: {}, quoteId: null })
        .where(eq(sites.clientId, id));
    } else {
      // Signatures en ligne jamais finies (adresses IP, emails) : seules celles qui prouvent un contrat restent.
      await tx.delete(quoteSignatures).where(and(eq(quoteSignatures.status, "open"), inArray(quoteSignatures.quoteId, tx.select({ id: quotes.id }).from(quotes).where(eq(quotes.clientId, id)))));
      // Codes d'accès et consignes : inutiles à la comptabilité comme à la garantie.
      await tx.update(sites).set({ accessInfo: null, instructions: null }).where(eq(sites.clientId, id));
    }
    await tx
      .update(clients)
      .set({ ...(legal ? {} : { name: "Client effacé", address: null, city: null, postalCode: null, siret: null, vatNumber: null }), contactName: null, email: null, phone: null, notes: null, source: null, portalMembershipId: null, status: "archived", deletedAt: new Date(), version: sql`${clients.version} + 1` })
      .where(eq(clients.id, id));
    for (const e of [id, ...(legal ? [] : [...siteIds, ...homes])]) await scrubTraces(tx, ctx.companyId, e);
    // Pièces rangées sur la fiche seule, sans chantier : à la corbeille, puis effacées par la purge.
    await tx.update(documents).set({ deletedAt: new Date() }).where(and(eq(documents.companyId, ctx.companyId), eq(documents.clientId, id), isNull(documents.siteId), isNull(documents.deletedAt)));
    const [files] = siteIds.length ? await tx.select({ n: sql<number>`count(*)::int` }).from(documents).where(and(inArray(documents.siteId, siteIds), isNull(documents.deletedAt), ne(documents.kind, "invoice_pdf"))) : [{ n: 0 }];
    await record(tx, ctx, { type: "client.erased", entityType: "client", entityId: id, payload: { legalHold: legal } });
    return { legalHold: legal, files: files.n };
  });
}

/** Ancien salarié ou sous-traitant : coordonnées, notes et positions effacées. Nom et heures restent (obligations sociales). */
export async function eraseWorker(ctx: Ctx, input: unknown) {
  requirePerm(ctx, "team.write");
  const id = checkErase(ctx, input);
  let proofs: string[] = [];
  await withErase(async (tx) => {
    const [w] = await tx.select().from(workers).where(and(eq(workers.companyId, ctx.companyId), eq(workers.id, id))).for("update");
    if (!w) throw notFound("Intervenant");
    if (w.id === ctx.workerId) throw new AppError("Vous ne pouvez pas effacer votre propre fiche", "conflict");
    if (w.membershipId) {
      const [m] = await tx.select({ role: memberships.role }).from(memberships).where(eq(memberships.id, w.membershipId));
      if (m?.role === "owner") throw new AppError("La fiche d'un patron ne peut pas être effacée ici", "conflict");
      await cutAccess(tx, ctx, w.membershipId);
    }
    await tx.update(workers).set({ email: null, phone: null, notes: null, skills: [], active: false, version: sql`${workers.version} + 1` }).where(eq(workers.id, id));
    await tx.update(timeEntries).set({ latitude: null, longitude: null, note: null }).where(eq(timeEntries.workerId, id));
    // Appareils portés : la personne et ses alertes de détresse localisées disparaissent, l'appareil reste à l'inventaire.
    const worn = (await tx.update(connectDevices).set({ workerId: null, latitude: null, longitude: null, positionAt: null }).where(eq(connectDevices.workerId, id)).returning({ id: connectDevices.id })).map((d) => d.id);
    if (worn.length) await tx.delete(connectReadings).where(and(inArray(connectReadings.deviceId, worn), eq(connectReadings.kind, "alarm")));
    proofs = (await tx.select({ key: absences.proofKey }).from(absences).where(and(eq(absences.workerId, id), isNotNull(absences.proofKey)))).map((a) => a.key!);
    proofs.push(...(await tx.delete(workerCertifications).where(eq(workerCertifications.workerId, id)).returning({ key: workerCertifications.fileKey })).flatMap((c) => c.key ?? []));
    await tx.delete(autoMessages).where(and(eq(autoMessages.companyId, ctx.companyId), eq(autoMessages.entityId, id)));
    await tx.update(absences).set({ reason: null, proofKey: null, proofName: null, proofMime: null }).where(eq(absences.workerId, id));
    await scrubTraces(tx, ctx.companyId, id);
    await record(tx, ctx, { type: "worker.erased", entityType: "worker", entityId: id });
  });
  for (const key of proofs) await storage().remove(key).catch((e) => console.error("[effacement] justificatif", e));
}

/* ---------- Fermeture de l'entreprise ---------- */

export async function requestClosure(ctx: Ctx, d: { password: string; confirm: string }) {
  if (ctx.role !== "owner") throw forbidden("Seul le patron peut fermer l'entreprise");
  if (d.confirm.trim().toLowerCase() !== ctx.companyName.trim().toLowerCase()) throw new AppError("Recopiez le nom exact de l'entreprise pour confirmer", "invalid");
  const [u] = await db.select({ hash: users.passwordHash }).from(users).where(eq(users.id, ctx.userId));
  if (!u || !(await verifyPassword(u.hash, d.password))) throw new AppError("Mot de passe incorrect", "invalid");
  const [sub] = await withSystem((tx) => tx.select().from(subscriptions).where(eq(subscriptions.companyId, ctx.companyId)));
  if (sub?.providerSubscriptionId && sub.status !== "cancelled") throw new AppError("Résiliez d'abord l'abonnement dans Paramètres > Abonnement : il continuerait d'être prélevé.", "conflict");
  const eraseOn = new Date(Date.now() + CLOSURE_DAYS * 86_400_000).toISOString().slice(0, 10);
  await patchSettings(ctx, { closure: { eraseOn, requestedBy: ctx.userId } }, { type: "company.closure_requested", payload: { eraseOn } });
  return eraseOn;
}

export async function cancelClosure(ctx: Ctx) {
  if (ctx.role !== "owner") throw forbidden("Seul le patron peut annuler la fermeture");
  await patchSettings(ctx, { closure: null }, { type: "company.closure_cancelled" });
}

/** Tâche quotidienne : efface les entreprises dont le délai de 30 jours est écoulé. */
export async function eraseClosedCompanies() {
  const due = await db
    .select({ id: companies.id, closure: sql<{ requestedBy: string }>`${companies.settings}->'closure'` })
    .from(companies)
    .where(and(sql`(${companies.settings}->'closure'->>'eraseOn')::date <= current_date`, autoClosureValid));
  for (const c of due) await eraseCompany(c.id, c.closure.requestedBy).catch((e) => console.error("[closure]", c.id, e));
}

const tenantTables = () => (Object.values(schema) as unknown[]).filter((t): t is PgTable => t instanceof PgTable && getTableConfig(t).columns.some((c) => c.name === "company_id"));

/** Efface toutes les données d'une entreprise : comptes externes débranchés, tables, fichiers, comptes devenus sans entreprise. */
async function eraseCompany(companyId: string, requestedBy: string) {
  const { disconnect } = await import("./connections");
  const connected = await withSystem((tx) => tx.select({ provider: companyConnections.provider }).from(companyConnections).where(and(eq(companyConnections.companyId, companyId), eq(companyConnections.status, "connected"))));
  if (connected.length) {
    const ctx = await loadCtx(requestedBy, companyId, { evenLocked: true });
    for (const c of connected) await disconnect(ctx, c.provider as Parameters<typeof disconnect>[1]);
  }
  const keys = await withErase(async (tx) => {
    // Relu sous verrou : une annulation de dernière minute gagne.
    const [c] = await tx.select({ id: companies.id }).from(companies).where(and(eq(companies.id, companyId), sql`(${companies.settings}->'closure'->>'eraseOn')::date <= current_date`, autoClosureValid)).for("update");
    if (!c) return [];
    const files: { key: string; preview?: string | null; thumb?: string | null }[] = await tx.select({ key: documents.storageKey, preview: documents.previewKey, thumb: documents.thumbKey }).from(documents).where(eq(documents.companyId, companyId));
    for (const a of await tx.select({ key: absences.proofKey }).from(absences).where(and(eq(absences.companyId, companyId), isNotNull(absences.proofKey)))) files.push({ key: a.key! });
    for (const c of await tx.select({ key: workerCertifications.fileKey }).from(workerCertifications).where(and(eq(workerCertifications.companyId, companyId), isNotNull(workerCertifications.fileKey)))) files.push({ key: c.key! });
    for (const t of await tx.select({ key: supportTickets.fileKey }).from(supportTickets).where(and(eq(supportTickets.companyId, companyId), isNotNull(supportTickets.fileKey)))) files.push({ key: t.key! });
    for (const m of await tx.select({ key: inboxVoiceKey }).from(inboxMessages).where(and(eq(inboxMessages.companyId, companyId), isNotNull(inboxVoiceKey)))) files.push({ key: m.key });
    const members = (await tx.select({ id: memberships.userId }).from(memberships).where(eq(memberships.companyId, companyId))).map((m) => m.id);
    // Ordre imposé par les clés étrangères : on repasse sur les tables encore retenues par une autre.
    let left = tenantTables();
    while (left.length) {
      const blocked: PgTable[] = [];
      for (const t of left) {
        await tx.transaction((sp) => sp.delete(t).where(sql`company_id = ${companyId}`)).catch((e) => {
          if ((e?.cause?.code ?? e?.code) !== "23503") throw e;
          blocked.push(t);
        });
      }
      if (blocked.length === left.length) throw new Error(`Effacement impossible : ${blocked.map((t) => getTableName(t)).join(", ")}`);
      left = blocked;
    }
    await tx.delete(companies).where(eq(companies.id, companyId));
    if (members.length) {
      const orphans = and(inArray(users.id, members), eq(users.isPlatformAdmin, false), notInArray(users.id, tx.select({ id: memberships.userId }).from(memberships)));
      await tx.delete(sessions).where(inArray(sessions.userId, tx.select({ id: users.id }).from(users).where(orphans)));
      await tx.delete(users).where(orphans);
    }
    await tx.insert(auditLogs).values({ companyId: null, actor: "system", action: "platform.company_erased", entityType: "company", entityId: companyId });
    return files.flatMap((f) => [f.key, f.preview, f.thumb]).filter((k): k is string => !!k);
  });
  // Un fichier oublié ici est repris par la purge des fichiers orphelins.
  for (const key of keys) await storage().remove(key).catch((e) => console.error("[closure] fichier", e));
}

/** Fournisseurs d'IA branchés, tels qu'annoncés à la personne avant de demander son accord. */
export const aiRecipients = () => dataRecipients().filter((r) => r.active && ["Anthropic (Claude)", "Passerelle IA", "Mistral AI", "ElevenLabs", "Google (Gemini)"].includes(r.name)).map((r) => ({ name: r.name, use: r.role.replace(/^./, (l) => l.toLowerCase()) }));

/* ---------- Où vont les données ---------- */

/** Prestataires qui reçoivent des données, et s'ils sont branchés sur cette installation. */
export function dataRecipients() {
  const e = process.env;
  const region = /eu-(west|central|north|south)-\d/.exec(e.DATABASE_URL ?? "")?.[0];
  const gateway = e.AI_PROVIDER === "openai-compatible" || e.AI_FAST_ROUTE === "openai-compatible";
  return [
    { name: /supabase/.test(e.DATABASE_URL ?? "") ? "Supabase" : "Serveur PostgreSQL", role: "Base de données", data: "Toutes les données de l'entreprise", place: region ? `Union européenne (${region})` : "Voir l'hébergeur", active: true },
    { name: e.VERCEL ? "Vercel" : "Serveur de l'application", role: "Hébergement de l'application", data: "Données affichées ou envoyées, le temps du traitement", place: e.VERCEL ? `Exécution : ${e.VERCEL_REGION ?? "région réglée"} ; société américaine` : "Voir l'hébergeur", active: true },
    { name: "Annuaire des entreprises (service public)", role: "Inscription", data: "Le nom ou le SIRET tapé pour retrouver l'entreprise", place: "France", active: true },
    { name: "Cloudflare", role: "Appels entre collègues", data: `Adresse internet de l'appareil pendant l'appel${relayConfigured() ? ", et passage de la voix et de l'image chiffrées, qu'il ne peut pas lire" : ""}. Aucun son gardé`, place: "Réseau mondial, société américaine", active: true },
    { name: "Stockage de fichiers", role: "Photos, plans, PDF", data: "Tous les documents déposés", place: e.STORAGE_DRIVER === "s3" ? e.S3_REGION || "Voir l'hébergeur" : "Serveur de l'application", active: true },
    { name: "Anthropic (Claude)", role: "Assistant, agents, lecture de plans et de photos, brief des appels", data: "La demande et les données utiles pour y répondre ; le texte d'un appel que les deux personnes ont accepté d'écrire, ou d'un appel pris par l'agent vocal", place: "États-Unis et autres pays ; pas d'entraînement sur vos données", active: !!e.ANTHROPIC_API_KEY },
    { name: "Passerelle IA", role: "Tâches simples de l'IA", data: "Messages de chantier à trier, relances", place: "Selon la passerelle", active: gateway && !!e.OPENAI_COMPAT_BASE_URL },
    { name: "ElevenLabs", role: e.MISTRAL_API_KEY ? "Voix naturelle de l'assistant" : "Voix naturelle de l'assistant et transcription de la voix", data: `Le texte des réponses lues à voix haute${e.MISTRAL_API_KEY ? "" : ", votre voix quand vous parlez à l'assistant ou pendant un appel écrit avec votre accord, les messages vocaux des clients"}`, place: "États-Unis", active: !!e.ELEVENLABS_API_KEY },
    { name: "Mistral AI", role: "Transcription de la voix", data: "Votre voix quand vous parlez à l'assistant ou pendant un appel écrit avec votre accord, les messages vocaux des clients, les noms de l'équipe et des chantiers", place: e.SPEECH_API_URL ? "Selon le serveur choisi" : "Europe (UE et AELE)", active: !!e.MISTRAL_API_KEY },
    { name: "Google (Gemini)", role: "Projections du projet fini", data: "La photo choisie, sans position GPS, et la description des travaux", place: "Tous pays où Google est présent", active: !!e.GEMINI_API_KEY },
    { name: "Telnyx", role: "Téléphone, agent vocal et SMS", data: "Numéros, paroles des appelants (ni enregistrées ni gardées par lui), SMS, documents fournis pour obtenir le numéro", place: "Hors Union européenne possible", active: !!e.TELNYX_API_KEY },
    { name: "Telnyx et Meta (WhatsApp)", role: "Messages WhatsApp", data: "Numéros et contenu des messages WhatsApp reçus et envoyés", place: "Hors Union européenne possible", active: !!e.TELNYX_API_KEY && !!e.META_APP_ID },
    { name: "Resend", role: "Envoi des emails", data: "Adresse et contenu des emails", place: "Hors Union européenne possible", active: e.EMAIL_PROVIDER === "resend" },
    { name: "Stripe", role: "Paiement de l'abonnement et des factures en ligne", data: "Coordonnées et paiement du patron ; email, montant et numéro de facture du client qui paie par carte", place: "Hors Union européenne possible", active: !!e.STRIPE_SECRET_KEY },
  ];
}
