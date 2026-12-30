import "server-only";
import { z } from "zod";
import { and, desc, eq, getTableColumns, inArray, isNull, sql } from "drizzle-orm";
import { withSystem } from "../db";
import { companies, documents, expertRequests, sites } from "../db/schema";
import { EXPERT_KINDS } from "@/lib/format";
import { assertSiteAccess, requirePerm, type Ctx } from "../permissions";
import { record } from "../events/record";
import { AppError, notFound } from "../lib/errors";
import { randomToken, sha256 } from "../lib/crypto";
import { storage } from "../lib/storage";
import { sendEmail } from "../integrations/email";
import { visibleDocumentScope } from "./documents";
import { mutate, parse, read, zId, zText } from "./_base";

/**
 * Dossier transmis à un bureau d'études, un géomètre… BTP IA ne fait aucun calcul de structure : il prépare et envoie le dossier.
 * Le destinataire n'a pas de compte : il ouvre un lien personnel, valable 30 jours, limité aux documents choisis et révocable.
 */
const DAYS = 30;
const input = z.object({
  siteId: zId,
  kind: z.enum(Object.keys(EXPERT_KINDS) as [string, ...string[]]),
  recipientName: zText(200),
  recipientEmail: z.string().trim().toLowerCase().pipe(z.email()),
  message: zText(5000),
  documentIds: z.array(zId).max(30).default([]),
});

function guard(ctx: Ctx, write = false) {
  if (ctx.role === "client" || ctx.role === "subcontractor") throw notFound("Dossier");
  requirePerm(ctx, write ? "sites.write" : "sites.read");
  requirePerm(ctx, "documents.read");
}

export async function listExpertRequests(ctx: Ctx, siteId: string) {
  guard(ctx);
  return read(ctx, async (tx) => {
    await assertSiteAccess(tx, ctx, "sites.read", siteId);
    const { tokenHash, ...cols } = getTableColumns(expertRequests);
    void tokenHash; // l'empreinte du lien ne sort jamais du serveur
    return tx.select(cols).from(expertRequests).where(eq(expertRequests.siteId, siteId)).orderBy(desc(expertRequests.createdAt)).limit(100);
  });
}

/** Crée le lien puis envoie l'email. Email impossible : le lien est rendu à la personne, qui le transmet elle-même. */
export async function sendToExpert(ctx: Ctx, raw: z.input<typeof input>) {
  guard(ctx, true);
  const d = parse(input, raw);
  const token = randomToken();
  const ids = [...new Set(d.documentIds)];
  const { row, siteName } = await mutate(ctx, async (tx) => {
    await assertSiteAccess(tx, ctx, "sites.write", d.siteId);
    await assertSiteAccess(tx, ctx, "documents.read", d.siteId);
    const [site] = await tx.select({ name: sites.name }).from(sites).where(and(eq(sites.id, d.siteId), isNull(sites.deletedAt)));
    if (!site) throw notFound("Chantier");
    const docs = ids.length ? await tx.select({ id: documents.id, kind: documents.kind }).from(documents).where(and(inArray(documents.id, ids), eq(documents.siteId, d.siteId), await visibleDocumentScope(tx, ctx))) : [];
    if (docs.length !== ids.length) throw new AppError("Un des documents n'appartient pas à ce chantier", "invalid");
    const [row] = await tx.insert(expertRequests).values({ ...d, documentIds: ids, companyId: ctx.companyId, tokenHash: sha256(token), expiresAt: new Date(Date.now() + DAYS * 86_400_000), createdBy: ctx.userId }).returning();
    await record(tx, ctx, { type: "expert.prepared", entityType: "site", entityId: d.siteId, payload: { kind: d.kind, recipient: d.recipientName, documents: ids.length } });
    return { row, siteName: site.name };
  });
  const url = `${(process.env.APP_URL || "http://localhost:3000").replace(/\/$/, "")}/dossier/${token}`;
  const r = await sendEmail({
    to: d.recipientEmail,
    subject: `${EXPERT_KINDS[d.kind]} : ${siteName} - ${ctx.companyName}`,
    text: [`Bonjour ${d.recipientName},`, "", d.message, "", `Le dossier est ici (lien personnel, valable ${DAYS} jours) :`, url, "", `Cordialement,\n${ctx.userName}\n${ctx.companyName}`].join("\n"),
    companyId: ctx.companyId,
  });
  if (r.sent) await mutate(ctx, async (tx) => {
    await tx.update(expertRequests).set({ status: "sent", sentAt: new Date(), updatedAt: new Date() }).where(eq(expertRequests.id, row.id));
    await record(tx, ctx, { type: "expert.sent", entityType: "site", entityId: d.siteId, payload: { kind: d.kind, recipient: d.recipientName } });
  });
  return { id: row.id, sent: r.sent, reason: r.sent ? null : r.reason, url: r.sent ? null : url };
}

export async function setExpertStatus(ctx: Ctx, id: string, status: "sent" | "answered" | "revoked") {
  guard(ctx, true);
  return mutate(ctx, async (tx) => {
    const [row] = await tx.select().from(expertRequests).where(eq(expertRequests.id, parse(zId, id))).for("update");
    if (!row) throw notFound("Dossier");
    await assertSiteAccess(tx, ctx, "sites.write", row.siteId);
    if (row.status === "revoked") throw new AppError("Ce lien a déjà été coupé", "conflict");
    await tx.update(expertRequests).set({ status, updatedAt: new Date(), ...(status === "sent" ? { sentAt: new Date() } : {}) }).where(eq(expertRequests.id, row.id));
    await record(tx, ctx, { type: `expert.${status}`, entityType: "site", entityId: row.siteId, payload: { kind: row.kind, recipient: row.recipientName } });
  });
}

/** Dossier ouvert par le destinataire, sans compte. null : lien inconnu, expiré ou coupé. */
export async function openExpertLink(token: string, documentId?: string) {
  if (!/^[\w-]{40,50}$/.test(token)) return null;
  return withSystem(async (tx) => {
    const [r] = await tx
      .select({ e: expertRequests, company: companies.name, siteName: sites.name, address: sites.address, postalCode: sites.postalCode, city: sites.city })
      .from(expertRequests)
      .innerJoin(companies, eq(companies.id, expertRequests.companyId))
      .innerJoin(sites, eq(sites.id, expertRequests.siteId))
      .where(and(eq(expertRequests.tokenHash, sha256(token)), sql`${expertRequests.expiresAt} > now()`, sql`${expertRequests.status} <> 'revoked'`, isNull(sites.deletedAt)));
    if (!r) return null;
    const ids = documentId ? r.e.documentIds.filter((x) => x === documentId) : r.e.documentIds;
    // Le chantier est revérifié : un document déplacé ou supprimé depuis n'est plus servi.
    const docs = ids.length ? await tx.select().from(documents).where(and(inArray(documents.id, ids), eq(documents.companyId, r.e.companyId), eq(documents.siteId, r.e.siteId), isNull(documents.deletedAt))) : [];
    if (!documentId && !r.e.openedAt) await tx.update(expertRequests).set({ openedAt: new Date() }).where(eq(expertRequests.id, r.e.id));
    return { request: r.e, company: r.company, siteName: r.siteName, place: [r.address, r.postalCode, r.city].filter(Boolean).join(" "), docs };
  });
}

export async function readExpertFile(token: string, documentId: string) {
  const r = await openExpertLink(token, documentId);
  const doc = r?.docs[0];
  return doc ? { doc, bytes: await storage().get(doc.storageKey) } : null;
}
