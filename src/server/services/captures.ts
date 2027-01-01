import "server-only";
import { z } from "zod";
import { and, asc, desc, eq, inArray, isNull, lt, ne, or } from "drizzle-orm";
import type { Tx } from "../db";
import { aiPendingActions, documents, siteCaptures, siteZones, sites, users } from "../db/schema";
import { accessibleSiteIds, assertSiteAccess, can, requirePerm, siteFilter, type Ctx } from "../permissions";
import { record } from "../events/record";
import { AppError, notFound } from "../lib/errors";
import { renderReportPdf } from "../pdf/report-pdf";
import { CAPTURE_LIMITS, POINT_TYPES, type CaptureAction, type CapturePoint } from "@/lib/capture";
import { dateFr, dateTimeFr } from "@/lib/format";
import { mutate, parse, read, zId, zOptText, zText } from "./_base";
import { uploadDocument, visibleDocumentScope } from "./documents";
import { findZone } from "./twin";

/**
 * « Montrer et dire » : photos, vidéo, voix, documents et texte réunis dans une fiche, gardée même sans IA.
 * Le son n'est jamais enregistré : seul le texte transcrit reste. Chacun voit ses fiches, un responsable voit celles de ses chantiers.
 */
const MAX_TEXT = 200_000;
export const canCapture = (ctx: Ctx) => ctx.role !== "client" && ctx.role !== "subcontractor" && can(ctx, "sites.read") && can(ctx, "documents.write");
function guard(ctx: Ctx) {
  if (ctx.role === "client" || ctx.role === "subcontractor") throw notFound("Fiche");
  requirePerm(ctx, "sites.read");
  requirePerm(ctx, "documents.write");
}
async function scope(tx: Tx, ctx: Ctx) {
  const mine = and(eq(siteCaptures.createdBy, ctx.userId), siteFilter(siteCaptures.siteId, await accessibleSiteIds(tx, ctx, "sites.read")));
  if (!can(ctx, "sites.write")) return mine;
  const ids = await accessibleSiteIds(tx, ctx, "sites.write");
  // null : toute l'entreprise. Dans un « ou », un filtre absent laisserait seulement ses propres fiches.
  return ids === null ? undefined : or(mine, siteFilter(siteCaptures.siteId, ids));
}
async function find(tx: Tx, ctx: Ctx, id: string, own = false) {
  const [c] = await tx.select().from(siteCaptures).where(and(eq(siteCaptures.id, parse(zId, id)), own ? eq(siteCaptures.createdBy, ctx.userId) : undefined, await scope(tx, ctx))).for("update");
  if (!c) throw notFound("Fiche");
  return c;
}

const captureInput = z.object({ id: zId, siteId: zId, zoneId: zId.nullish(), kind: z.enum(["field", "meeting"]).default("field"), text: zOptText(20_000), expected: z.number().int().min(0).max(CAPTURE_LIMITS.files).default(0), consent: z.boolean().default(false) });
/** L'identifiant vient du téléphone : ses photos et enregistrements, envoyés ensuite, savent où aller. */
export async function saveCapture(ctx: Ctx, input: z.input<typeof captureInput>) {
  guard(ctx);
  const d = parse(captureInput, input);
  if (d.kind === "meeting" && !d.consent) throw new AppError("Prévenez d'abord les participants que la réunion est enregistrée", "invalid");
  return mutate(ctx, async (tx) => {
    await assertSiteAccess(tx, ctx, "documents.write", d.siteId);
    // Une zone supprimée pendant que le téléphone était hors réseau ne fait pas perdre la fiche.
    const zoneId = d.zoneId ? await findZone(tx, d.zoneId, d.siteId).then((x) => x.id, () => null) : null;
    const [row] = await tx.insert(siteCaptures).values({ ...d, zoneId, companyId: ctx.companyId, createdBy: ctx.userId }).onConflictDoNothing().returning();
    if (!row) return find(tx, ctx, d.id, true);
    await record(tx, ctx, { type: "capture.created", entityType: "capture", entityId: row.id, payload: { siteId: row.siteId, kind: row.kind, ...(row.kind === "meeting" ? { consent: true } : {}) } });
    return row;
  });
}
/** Texte ajouté à la suite : voix transcrite, ou notes écrites pendant une réunion. */
export async function addCaptureText(ctx: Ctx, id: string, text: string) {
  guard(ctx);
  const t = parse(zText(20_000), text);
  return mutate(ctx, async (tx) => {
    const c = await find(tx, ctx, id, true);
    await tx.update(siteCaptures).set({ text: [c.text, t].filter(Boolean).join("\n").slice(0, MAX_TEXT) }).where(eq(siteCaptures.id, c.id));
  });
}
export async function attachToCapture(ctx: Ctx, id: string, documentId: string) {
  guard(ctx);
  return mutate(ctx, async (tx) => {
    const c = await find(tx, ctx, id, true);
    const [doc] = await tx.select({ siteId: documents.siteId }).from(documents).where(eq(documents.id, parse(zId, documentId)));
    if (doc?.siteId !== c.siteId) throw notFound("Document");
    if (c.documentIds.length >= CAPTURE_LIMITS.files) throw new AppError(`${CAPTURE_LIMITS.files} fichiers au plus par fiche`, "limit");
    await tx.update(siteCaptures).set({ documentIds: [...new Set([...c.documentIds, documentId])] }).where(eq(siteCaptures.id, c.id));
  });
}
/** Correction du texte transcrit, avant ou après l'analyse. */
export async function editCaptureText(ctx: Ctx, input: { id: string; text: string | null }) {
  guard(ctx);
  const d = parse(z.object({ id: zId, text: zOptText(MAX_TEXT) }), input);
  return mutate(ctx, async (tx) => {
    const c = await find(tx, ctx, d.id);
    if (c.status === "running") throw new AppError("Analyse en cours : attendez un instant", "conflict");
    await tx.update(siteCaptures).set({ text: d.text }).where(eq(siteCaptures.id, c.id));
    await record(tx, ctx, { type: "capture.updated", entityType: "capture", entityId: c.id, payload: { siteId: c.siteId } });
  });
}
/** Efface la fiche, son texte et les actions qu'elle attendait. Les photos et documents restent dans le chantier. */
export async function deleteCapture(ctx: Ctx, id: string) {
  guard(ctx);
  return mutate(ctx, async (tx) => {
    const c = await find(tx, ctx, id);
    const waiting = c.actions.flatMap((a) => a.pendingActionId ?? []);
    if (waiting.length) await tx.update(aiPendingActions).set({ status: "rejected", decidedAt: new Date() }).where(and(inArray(aiPendingActions.id, waiting), eq(aiPendingActions.status, "pending")));
    await tx.delete(siteCaptures).where(eq(siteCaptures.id, c.id));
    await record(tx, ctx, { type: "capture.deleted", entityType: "capture", entityId: c.id, payload: { siteId: c.siteId, kind: c.kind } });
    return c.siteId;
  });
}

const fields = { c: siteCaptures, siteName: sites.name, zoneName: siteZones.name, author: users.name };
const joined = (tx: Tx) => tx.select(fields).from(siteCaptures).innerJoin(sites, eq(sites.id, siteCaptures.siteId)).leftJoin(siteZones, and(eq(siteZones.id, siteCaptures.zoneId), isNull(siteZones.deletedAt))).leftJoin(users, eq(users.id, siteCaptures.createdBy));

export async function listCaptures(ctx: Ctx, siteId?: string | null) {
  guard(ctx);
  return read(ctx, async (tx) => (await joined(tx).where(and(await scope(tx, ctx), siteId ? eq(siteCaptures.siteId, parse(zId, siteId)) : undefined)).orderBy(desc(siteCaptures.createdAt)).limit(60)).map(({ c, ...r }) => ({ ...r, id: c.id, kind: c.kind, status: c.status, createdAt: c.createdAt, title: (c.summary ?? c.text ?? "").slice(0, 160) || null, files: c.documentIds.length, waiting: c.actions.filter((a) => a.status === "pending_approval").length })));
}
export async function getCapture(ctx: Ctx, id: string) {
  guard(ctx);
  return read(ctx, async (tx) => {
    const [r] = await joined(tx).where(and(eq(siteCaptures.id, parse(zId, id)), await scope(tx, ctx)));
    if (!r) throw notFound("Fiche");
    const { c } = r;
    const files = c.documentIds.length ? await tx.select({ id: documents.id, name: documents.name, kind: documents.kind, mimeType: documents.mimeType, sizeBytes: documents.sizeBytes, description: documents.description }).from(documents).where(and(inArray(documents.id, c.documentIds), await visibleDocumentScope(tx, ctx))).orderBy(asc(documents.createdAt)) : [];
    // Une action peut avoir été décidée ailleurs (assistant, notifications) : son état réel fait foi. Seule la personne à qui elle est destinée la valide.
    const ids = c.actions.flatMap((a) => a.pendingActionId ?? []);
    const decided = new Map((ids.length ? await tx.select({ id: aiPendingActions.id, status: aiPendingActions.status, userId: aiPendingActions.userId, result: aiPendingActions.result }).from(aiPendingActions).where(inArray(aiPendingActions.id, ids)) : []).map((a) => [a.id, a]));
    const actions = c.actions.map((a) => {
      const p = a.pendingActionId ? decided.get(a.pendingActionId) : null;
      if (!p) return a;
      return { ...a, status: p.status === "pending" ? "pending_approval" : p.status === "failed" ? "error" : p.status === "approved" ? "executed" : p.status, pendingActionId: p.status === "pending" && p.userId === ctx.userId ? a.pendingActionId : undefined, ...(p.status === "failed" ? { error: String((p.result as { error?: string } | null)?.error ?? "") } : {}) };
    });
    return { ...c, siteName: r.siteName, zoneName: r.zoneName, author: r.author, own: c.createdBy === ctx.userId, files, actions };
  });
}
export type CaptureView = Awaited<ReturnType<typeof getCapture>>;

/** Une seule analyse à la fois. Un arrêt du serveur ne bloque pas la fiche plus de dix minutes. */
export async function claimCapture(ctx: Ctx, id: string) {
  guard(ctx);
  requirePerm(ctx, "ai.use");
  return mutate(ctx, async (tx) => {
    const c = await find(tx, ctx, id, true);
    if (!c.text?.trim() && !c.documentIds.length) throw new AppError("Ajoutez une photo, un document ou quelques mots", "invalid");
    const [row] = await tx.update(siteCaptures).set({ status: "running", startedAt: new Date(), error: null }).where(and(eq(siteCaptures.id, c.id), or(ne(siteCaptures.status, "running"), lt(siteCaptures.startedAt, new Date(Date.now() - 10 * 60_000))))).returning();
    if (!row) throw new AppError("Analyse déjà en cours", "conflict");
    // Une nouvelle analyse remplace la précédente : ses actions encore en attente ne doivent pas rester à valider.
    const old = c.actions.flatMap((a) => a.pendingActionId ?? []);
    if (old.length) await tx.update(aiPendingActions).set({ status: "rejected", decidedAt: new Date() }).where(and(inArray(aiPendingActions.id, old), eq(aiPendingActions.status, "pending")));
    return row;
  });
}
export async function finishCapture(ctx: Ctx, id: string, r: { summary: string; points: CapturePoint[]; actions: CaptureAction[]; unsure: string | null; model: string | null } | { error: string }) {
  return mutate(ctx, async (tx) => {
    const ok = !("error" in r);
    const [c] = await tx.update(siteCaptures).set(ok ? { ...r, status: "done", error: null } : { status: "failed", error: r.error }).where(eq(siteCaptures.id, id)).returning();
    await record(tx, { ...ctx, actor: "ai" }, { type: ok ? "capture.understood" : "capture.failed", entityType: "capture", entityId: id, payload: ok ? { siteId: c.siteId, points: r.points.length, actions: r.actions.map((a) => a.tool), documents: c.documentIds, model: r.model } : { siteId: c?.siteId, error: r.error } });
  });
}

/** Compte rendu en PDF, rangé dans les documents du chantier. */
export async function fileCaptureReport(ctx: Ctx, id: string) {
  const c = await getCapture(ctx, id);
  if (c.status !== "done" || !c.summary) throw new AppError("Faites d'abord analyser cette fiche", "invalid");
  if (c.reportId) throw new AppError("Le compte rendu est déjà dans les documents", "conflict");
  const sections = (Object.keys(POINT_TYPES) as (keyof typeof POINT_TYPES)[]).map((k) => ({ title: { problem: "Problèmes", progress: "Avancement", decision: "Décisions", todo: "À faire", question: "Questions ouvertes", observation: "Constats" }[k], rows: c.points.filter((p) => p.type === k).map((p) => ({ text: p.text, note: p.quote ? `« ${p.quote} »` : undefined })) })).filter((s) => s.rows.length);
  const bytes = await renderReportPdf({
    company: { name: ctx.companyName, address: null, phone: null, email: null },
    kind: c.kind === "meeting" ? "Compte rendu de réunion" : "Compte rendu de visite", title: c.siteName, period: dateTimeFr(c.createdAt), progress: null, photos: [],
    notice: "Préparé par l'IA à partir de ce qui a été dit et montré. À relire avant de le transmettre.",
    facts: [["Rédigé pour", c.author ?? ""], ...(c.zoneName ? [["Zone", c.zoneName] as [string, string]] : []), ...(c.kind === "meeting" ? [["Enregistrement", "Participants prévenus, son non conservé"] as [string, string]] : [])],
    sections: [{ title: "Résumé", rows: [{ text: c.summary }] }, ...sections, ...(c.unsure ? [{ title: "À vérifier", rows: [{ text: c.unsure }] }] : [])],
  });
  const doc = await uploadDocument(ctx, { siteId: c.siteId, kind: "report", description: c.summary.slice(0, 500) }, { name: `${c.kind === "meeting" ? "Compte rendu de réunion" : "Compte rendu"} ${dateFr(c.createdAt).replaceAll("/", "-")}.pdf`, bytes });
  await mutate(ctx, async (tx) => {
    await tx.update(siteCaptures).set({ reportId: doc.id }).where(eq(siteCaptures.id, c.id));
    await record(tx, ctx, { type: "capture.reported", entityType: "capture", entityId: c.id, payload: { siteId: c.siteId, documentId: doc.id } });
  });
  return doc;
}
