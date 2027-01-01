import "server-only";
import { createHash } from "node:crypto";
import { z } from "zod";
import { and, asc, desc, eq, inArray, isNull, ne, or, sql } from "drizzle-orm";
import { PDFDocument } from "pdf-lib";
import sharp from "sharp";
import type { Tx } from "../db";
import { withSystem } from "../db";
import { auditLogs, channels, clients, companies, disputeItems, disputes, documents, inboxMessages, invoiceReminders, invoices, memberships, messages, payments, purchaseOrders, quotes, siteDefects, siteEvents, sites, suppliers, tasks, timeEntries, users } from "../db/schema";
import { accessibleSiteIds, assertSiteAccess, can, type Ctx } from "../permissions";
import { record } from "../events/record";
import { AppError, notFound } from "../lib/errors";
import { storage } from "../lib/storage";
import { renderReportPdf } from "../pdf/report-pdf";
import { words } from "@/lib/findings";
import { EVIDENCE_KINDS, EVIDENCE_LIMIT, NATURES, type EvidenceKind } from "@/lib/evidence";
import { DEFECT_STATUS, HISTORY_LABEL, actionLabel, dateFr, euros } from "@/lib/format";
import { uploadDocument, type FileInput } from "./documents";
import { mutate, nextNumber, parse, read, today, zDate, zId, zOptText, zText } from "./_base";

/**
 * Un dossier rapproche devis, factures et échanges : il est réservé à ceux qui voient déjà tout cela.
 * Les messages reçus gardent leur propre droit.
 */
export const canDispute = (ctx: Ctx) => !["client", "subcontractor", "worker"].includes(ctx.role) && (["sites.write", "documents.read", "quotes.read", "invoices.read"] as const).every((p) => can(ctx, p));
function guard(ctx: Ctx) {
  if (!canDispute(ctx)) throw notFound("Dossier");
}
const NEED = { mail: "inbox.read", time: "time.read", delivery: "stock.read", message: "messaging.read" } as const;
const sees = (ctx: Ctx, kind: EvidenceKind) => !(kind in NEED) || can(ctx, NEED[kind as keyof typeof NEED]);

export interface Candidate { kind: EvidenceKind; entityType: string; entityId: string; at: Date; title: string; excerpt: string | null; author: string | null; href: string | null }
const hashOf = (c: Pick<Candidate, "entityType" | "entityId" | "at" | "title" | "excerpt" | "author">, file?: string | null) => createHash("sha256").update(JSON.stringify([c.entityType, c.entityId, c.at.toISOString(), c.title, c.excerpt, c.author, file ?? null])).digest("hex");
/** Date complète, année comprise : le dossier se relit des années plus tard. */
const stamp = (d: Date) => `${dateFr(d)} ${d.toLocaleTimeString("fr-FR", { timeZone: "Europe/Paris", hour: "2-digit", minute: "2-digit" })}`;
const noon = (d: string) => new Date(`${d}T12:00:00Z`);

/** Tout ce qui est enregistré et daté sur le chantier ou le client. Lecture seule. */
async function gather(tx: Tx, ctx: Ctx, d: { siteId: string | null; clientId: string | null }): Promise<Candidate[]> {
  const out: Candidate[] = [];
  const names = new Map((await tx.select({ id: users.id, name: users.name }).from(memberships).innerJoin(users, eq(users.id, memberships.userId)).where(eq(memberships.companyId, ctx.companyId))).map((u) => [u.id, u.name]));
  const who = (id: string | null | undefined) => (id ? names.get(id) ?? "Compte supprimé" : null);
  const add = (c: Candidate) => { if (sees(ctx, c.kind)) out.push(c); };
  const own = <T extends { siteId: unknown; clientId: unknown }>(t: T) => or(d.siteId ? eq(t.siteId as never, d.siteId) : undefined, !d.siteId && d.clientId ? eq(t.clientId as never, d.clientId) : undefined);

  const qs = await tx.select().from(quotes).where(and(own(quotes), isNull(quotes.deletedAt)));
  for (const q of qs) {
    const base = { kind: "quote" as const, entityId: q.id, href: `/quotes/${q.id}` };
    const what = `${q.parentQuoteId ? "Avenant" : "Devis"} ${q.number}`;
    if (q.sentAt) add({ ...base, entityType: "quote_sent", at: q.sentAt, title: `${what} envoyé`, excerpt: `${q.title}, ${euros(q.totalTtcCents)} TTC`, author: who(q.createdBy) });
    if (q.acceptedAt) add({ ...base, kind: "validation", entityType: "quote_accepted", at: q.acceptedAt, title: `${what} accepté`, excerpt: `${q.title}, ${euros(q.totalTtcCents)} TTC`, author: q.signedByName ?? "Client" });
    if (q.refusedAt) add({ ...base, entityType: "quote_refused", at: q.refusedAt, title: `${what} refusé`, excerpt: q.refusalReason, author: "Client" });
  }
  const inv = await tx.select().from(invoices).where(and(own(invoices), sql`${invoices.status} <> 'draft'`));
  for (const i of inv) if (i.issuedAt ?? i.issueDate) add({ kind: "invoice", entityType: "invoice", entityId: i.id, at: i.issuedAt ?? noon(i.issueDate!), title: `${i.kind === "credit_note" ? "Avoir" : "Facture"} ${i.number} émis${i.kind === "credit_note" ? "" : "e"}`, excerpt: `${i.title}, ${euros(i.totalTtcCents)} TTC${i.dueDate ? `, échéance ${dateFr(i.dueDate)}` : ""}`, author: who(i.createdBy), href: `/invoices/${i.id}` });
  const iIds = inv.map((i) => i.id);
  if (iIds.length) {
    const num = (id: string) => inv.find((i) => i.id === id)!.number;
    for (const p of await tx.select().from(payments).where(inArray(payments.invoiceId, iIds))) add({ kind: "payment", entityType: "payment", entityId: p.id, at: noon(p.paidOn), title: `Paiement reçu sur la facture ${num(p.invoiceId)}`, excerpt: [euros(p.amountCents), p.method, p.reference].filter(Boolean).join(", "), author: who(p.createdBy), href: `/invoices/${p.invoiceId}` });
    for (const r of await tx.select().from(invoiceReminders).where(inArray(invoiceReminders.invoiceId, iIds))) add({ kind: "reminder", entityType: "reminder", entityId: r.id, at: noon(r.sentOn), title: `${r.level === 3 ? "Mise en demeure" : "Relance"} pour la facture ${num(r.invoiceId)}`, excerpt: [{ email: "par email", registered: "en recommandé", hand: "remise en main propre" }[r.channel], r.trackingNumber && `suivi ${r.trackingNumber}`, r.deadlineOn && `délai jusqu'au ${dateFr(r.deadlineOn)}`].filter(Boolean).join(", "), author: who(r.createdBy), href: `/invoices/${r.invoiceId}` });
  }
  const reach = await accessibleSiteIds(tx, ctx, "documents.read");
  const docScope = d.siteId ? eq(documents.siteId, d.siteId) : and(eq(documents.clientId, d.clientId!), reach === null ? undefined : inArray(documents.siteId, reach.length ? reach : [d.clientId!]));
  for (const x of await tx.select().from(documents).where(and(docScope, isNull(documents.deletedAt), isNull(documents.annotatedFromId), ne(documents.visibility, "chat"))).orderBy(desc(documents.createdAt)).limit(800))
    add({ kind: x.kind === "photo" ? "photo" : x.kind === "report" ? "report" : x.kind === "contract" ? "contract" : "document", entityType: "document", entityId: x.id, at: x.createdAt, title: `${x.kind === "photo" ? "Photo reçue" : x.versionNo > 1 ? `Version ${x.versionNo} déposée` : "Document déposé"} : ${x.name}`, excerpt: [x.takenAt && `Prise le ${stamp(x.takenAt)} d'après l'appareil`, x.description, x.textContent?.slice(0, 1500)].filter(Boolean).join(". ") || null, author: who(x.uploadedBy), href: `/documents/${x.id}` });

  if (d.siteId) {
    const s = d.siteId;
    for (const e of await tx.select().from(siteEvents).where(eq(siteEvents.siteId, s))) add({ kind: e.kind === "report" ? "report" : "event", entityType: "site_event", entityId: e.id, at: e.createdAt, title: `${{ incident: "Incident", blocker: "Blocage", change_request: "Demande du client", report: "Compte rendu" }[e.kind] ?? "Note"} : ${e.title}`, excerpt: [e.body, e.resolvedAt && `Résolu le ${dateFr(e.resolvedAt)}`].filter(Boolean).join(". ") || null, author: who(e.createdBy), href: `/sites/${s}` });
    for (const f of await tx.select().from(siteDefects).where(and(eq(siteDefects.siteId, s), sql`${siteDefects.status} in ('open','fixed','verified')`))) {
      add({ kind: "defect", entityType: "defect", entityId: f.id, at: f.createdAt, title: `Réserve notée : ${f.title}`, excerpt: [f.location, f.description, DEFECT_STATUS[f.status]?.label].filter(Boolean).join(". "), author: who(f.createdBy), href: `/sites/${s}/quality#defaut-${f.id}` });
      if (f.verifiedAt) add({ kind: "validation", entityType: "defect_verified", entityId: f.id, at: f.verifiedAt, title: `Réserve levée : ${f.title}`, excerpt: f.location, author: who(f.verifiedBy), href: `/sites/${s}/quality#defaut-${f.id}` });
    }
    for (const t of await tx.select().from(tasks).where(and(eq(tasks.siteId, s), isNull(tasks.deletedAt), sql`${tasks.completedAt} is not null`))) {
      add({ kind: "task", entityType: "task_done", entityId: t.id, at: t.completedAt!, title: `Travaux terminés : ${t.title}`, excerpt: t.dueDate ? `Prévu pour le ${dateFr(t.dueDate)}` : null, author: null, href: `/planning/tasks/${t.id}` });
      if (t.validatedAt) add({ kind: "validation", entityType: "task_validated", entityId: t.id, at: t.validatedAt, title: `Travaux validés : ${t.title}`, excerpt: null, author: who(t.validatedBy), href: `/planning/tasks/${t.id}` });
    }
    for (const { o, supplier } of await tx.select({ o: purchaseOrders, supplier: suppliers.name }).from(purchaseOrders).innerJoin(suppliers, eq(suppliers.id, purchaseOrders.supplierId)).where(and(eq(purchaseOrders.siteId, s), sql`${purchaseOrders.deliveredAt} is not null`))) add({ kind: "delivery", entityType: "delivery", entityId: o.id, at: o.deliveredAt!, title: `Livraison ${o.number} reçue`, excerpt: [supplier, o.expectedDate && `prévue le ${dateFr(o.expectedDate)}`].filter(Boolean).join(", "), author: null, href: `/purchases/${o.id}` });
    // Présence : le nombre de personnes et d'heures par jour, sans nom. Un dossier peut être transmis à un tiers.
    const days = await tx.execute(sql`select min(id::text) as id, (started_at at time zone 'Europe/Paris')::date::text as day, count(distinct worker_id)::int as people, sum(greatest(extract(epoch from (coalesce(ended_at, started_at) - started_at)) / 3600 - break_minutes / 60.0, 0))::float as hours, min(started_at) as at from ${timeEntries} where site_id = ${s} and status <> 'rejected' group by 2`);
    for (const r of days.rows as { id: string; day: string; people: number; hours: number; at: string | Date }[]) add({ kind: "time", entityType: "time_day", entityId: r.id, at: new Date(r.at), title: `Équipe présente le ${dateFr(r.day)}`, excerpt: `${r.people} personne${r.people > 1 ? "s" : ""}, ${r.hours.toLocaleString("fr-FR", { maximumFractionDigits: 1 })} h pointées`, author: null, href: null });
    // Canaux de chantier ouverts à toute l'équipe : jamais une conversation privée ou restreinte.
    for (const m of await tx.select({ m: messages, name: users.name, kind: channels.kind }).from(messages).innerJoin(channels, eq(channels.id, messages.channelId)).leftJoin(memberships, eq(memberships.id, messages.authorMembershipId)).leftJoin(users, eq(users.id, memberships.userId)).where(and(eq(channels.siteId, s), inArray(channels.kind, ["site", "client", "subcontractors"]), sql`${channels.audience} = '[]'::jsonb`, isNull(messages.deletedAt), eq(messages.authorKind, "user"))).orderBy(desc(messages.createdAt)).limit(800))
      add({ kind: "message", entityType: "message", entityId: m.m.id, at: m.m.createdAt, title: `Message de ${m.name ?? "l'équipe"}${m.kind === "client" ? " (échanges avec le client)" : ""}`, excerpt: m.m.body || (m.m.attachments.length ? `Pièce jointe : ${m.m.attachments.map((a) => a.name).join(", ")}` : null), author: m.name, href: `/messages/${m.m.channelId}#${m.m.id}` });
  }
  if (d.clientId && can(ctx, "inbox.read")) for (const m of await tx.select().from(inboxMessages).where(eq(inboxMessages.clientId, d.clientId)).orderBy(desc(inboxMessages.receivedAt)).limit(400)) add({ kind: "mail", entityType: "inbox", entityId: m.id, at: m.receivedAt, title: `${{ email: "Email", whatsapp: "WhatsApp", sms: "SMS", call: "Appel" }[m.channel] ?? "Message"} ${m.direction === "out" ? "envoyé" : "reçu"}${m.subject ? ` : ${m.subject}` : ""}`, excerpt: m.body.slice(0, 4000) || null, author: m.direction === "out" ? who(m.createdBy) : m.fromName ?? m.fromAddr, href: "/inbox" });
  // Qui a changé quoi : dates, prix, statut. Le journal ne peut pas être modifié dans l'application.
  const ids = [...(d.siteId ? [d.siteId] : []), ...qs.map((q) => q.id), ...iIds];
  if (ids.length) for (const l of await tx.select().from(auditLogs).where(and(eq(auditLogs.companyId, ctx.companyId), inArray(auditLogs.entityId, ids), sql`(${auditLogs.action} like '%updated' or ${auditLogs.action} like '%changed' or ${auditLogs.action} like '%rescheduled' or ${auditLogs.action} like '%replanned' or ${auditLogs.action} like '%extended')`)).orderBy(desc(auditLogs.createdAt)).limit(300)) {
    const q = qs.find((x) => x.id === l.entityId), i = inv.find((x) => x.id === l.entityId);
    add({ kind: "change", entityType: "audit", entityId: l.id, at: l.createdAt, title: `${q ? `Devis ${q.number}` : i ? `Facture ${i.number ?? ""}` : "Chantier"} : ${(HISTORY_LABEL[l.action] ?? actionLabel(l.action)).toLowerCase()}`, excerpt: changed(l.data), author: l.actor === "user" ? who(l.userId) : l.actor === "ai" ? "Assistant IA" : "Automatique", href: q ? `/quotes/${q.id}` : i ? `/invoices/${i.id}` : `/sites/${l.entityId}` });
  }
  return out.sort((a, b) => a.at.getTime() - b.at.getTime());
}
function changed(data: Record<string, unknown> | null) {
  const from = data?.from as Record<string, unknown> | undefined, to = data?.to as Record<string, unknown> | undefined;
  if (!from || !to || typeof from !== "object" || typeof to !== "object") return null;
  const label: Record<string, string> = { startDate: "début", endDate: "fin", status: "statut", name: "nom", title: "titre", budgetCents: "budget", progress: "avancement", address: "adresse", totalTtcCents: "total TTC" };
  const show = (k: string, v: unknown) => (v == null || v === "" ? "vide" : k.endsWith("Cents") ? euros(Number(v)) : /^\d{4}-\d{2}-\d{2}$/.test(String(v)) ? dateFr(String(v)) : String(v).slice(0, 120));
  return Object.keys(to).filter((k) => label[k] && JSON.stringify(from[k]) !== JSON.stringify(to[k])).map((k) => `${label[k]} : ${show(k, from[k])} puis ${show(k, to[k])}`).join(" ; ") || null;
}

async function load(tx: Tx, ctx: Ctx, id: string) {
  const [d] = await tx.select({ d: disputes, siteName: sites.name, clientName: clients.name }).from(disputes).leftJoin(sites, eq(sites.id, disputes.siteId)).leftJoin(clients, eq(clients.id, disputes.clientId)).where(eq(disputes.id, parse(zId, id)));
  if (!d) throw notFound("Dossier");
  if (d.d.siteId) await assertSiteAccess(tx, ctx, "sites.write", d.d.siteId);
  else if ((await accessibleSiteIds(tx, ctx, "sites.write")) !== null) throw notFound("Dossier");
  return d;
}

export const disputeInput = z.object({ title: zText(200), siteId: zId.nullish(), clientId: zId.nullish(), subject: zOptText(4000), fromDate: zDate.nullish(), toDate: zDate.nullish() });
export async function createDispute(ctx: Ctx, input: z.input<typeof disputeInput>) {
  guard(ctx);
  const d = parse(disputeInput, input);
  if (d.fromDate && d.toDate && d.fromDate > d.toDate) throw new AppError("La date de fin est avant le début", "invalid");
  return mutate(ctx, async (tx) => {
    let clientId = d.clientId ?? null;
    if (d.siteId) {
      await assertSiteAccess(tx, ctx, "sites.write", d.siteId);
      const [s] = await tx.select({ clientId: sites.clientId }).from(sites).where(eq(sites.id, d.siteId));
      clientId = s?.clientId ?? clientId;
    } else if (!clientId) throw new AppError("Choisissez un chantier ou un client", "invalid");
    else {
      if ((await accessibleSiteIds(tx, ctx, "sites.write")) !== null) throw notFound("Client");
      if (!(await tx.select({ id: clients.id }).from(clients).where(eq(clients.id, clientId))).length) throw notFound("Client");
    }
    const [row] = await tx.insert(disputes).values({ ...d, siteId: d.siteId ?? null, clientId, companyId: ctx.companyId, number: await nextNumber(tx, ctx.companyId, "dispute", "LIT"), createdBy: ctx.userId }).returning();
    await record(tx, ctx, { type: "dispute.opened", entityType: "dispute", entityId: row.id, payload: { number: row.number, title: row.title, siteId: row.siteId } });
    return row;
  });
}

export async function listDisputes(ctx: Ctx, siteId?: string) {
  guard(ctx);
  return read(ctx, async (tx) => {
    const ids = await accessibleSiteIds(tx, ctx, "sites.write");
    return tx.select({ id: disputes.id, number: disputes.number, title: disputes.title, status: disputes.status, createdAt: disputes.createdAt, siteName: sites.name, clientName: clients.name, items: sql<number>`(select count(*) from dispute_items i where i.dispute_id = ${disputes.id})::int` }).from(disputes).leftJoin(sites, eq(sites.id, disputes.siteId)).leftJoin(clients, eq(clients.id, disputes.clientId)).where(and(ids === null ? undefined : inArray(disputes.siteId, ids.length ? ids : ["00000000-0000-0000-0000-000000000000"]), siteId ? eq(disputes.siteId, siteId) : undefined)).orderBy(asc(sql`${disputes.status} = 'closed'`), desc(disputes.createdAt)).limit(200);
  });
}

/** Pièces que l'on peut déposer depuis le dossier. Le nom donné au fichier fait reconnaître la pièce ensuite. */
const PIECES = {
  quote: { title: "Devis signé", kind: "contract" },
  reception: { title: "Procès-verbal de réception", kind: "contract" },
  photos: { title: "Photos datées", kind: "photo" },
  amendment: { title: "Avenant signé", kind: "contract" },
  notice: { title: "Mise en demeure", kind: "contract" },
  report: { title: "Compte rendu", kind: "report" },
  start: { title: "Ordre de service", kind: "contract" },
} as const;
export type PieceKey = keyof typeof PIECES;
export interface MissingPiece { key: PieceKey; title: string; detail: string; /** Page où la préparer dans BTP IA. */ prepare?: { href: string; label: string } }

/** Pièces habituelles absentes : règles écrites sur ce qui est enregistré. Le document peut exister sur papier. */
function missingPieces(list: Candidate[], d: { siteId: string | null; clientId: string | null }): MissingPiece[] {
  const has = (f: (c: Candidate) => boolean) => list.some(f);
  const name = (r: RegExp) => has((c) => ["document", "contract", "report"].includes(c.kind) && r.test(c.title.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "")));
  const out: MissingPiece[] = [];
  const s = d.siteId;
  const newQuote = `/quotes/new?${new URLSearchParams({ ...(s && { siteId: s }), ...(d.clientId && { clientId: d.clientId }) })}`;
  if (!has((c) => c.entityType === "quote_accepted") && !name(/devis signe/)) {
    const sent = list.findLast((c) => c.entityType === "quote_sent");
    out.push({ key: "quote", title: "Devis signé", detail: "Aucun devis accepté : sans lui, ce qui a été convenu est difficile à montrer.", prepare: sent?.href ? { href: sent.href, label: "Faire signer le devis" } : { href: newQuote, label: "Préparer un devis" } });
  }
  if (s && !name(/reception|proces[ -]verbal|\bpv\b/)) out.push({ key: "reception", title: "Procès-verbal de réception", detail: "Il fixe la fin des travaux, les réserves et le départ des garanties.", prepare: { href: `/sites/${s}/cloture`, label: "Préparer la réception" } });
  if (s && !has((c) => c.kind === "photo")) out.push({ key: "photos", title: "Photos datées", detail: "Aucune photo du chantier.", prepare: { href: `/sites/${s}/photos`, label: "Prendre des photos" } });
  if (has((c) => c.entityType === "site_event" && c.title.startsWith("Demande du client")) && !has((c) => c.entityType === "quote_accepted" && c.title.startsWith("Avenant")) && !name(/avenant signe/)) out.push({ key: "amendment", title: "Avenant signé", detail: "Le client a demandé un changement, aucun avenant n'est signé.", prepare: { href: list.findLast((c) => c.entityType === "quote_accepted")?.href ?? newQuote, label: "Préparer l'avenant" } });
  if (has((c) => c.kind === "invoice") && !has((c) => c.kind === "payment") && !has((c) => c.title.startsWith("Mise en demeure")) && !name(/mise en demeure/)) out.push({ key: "notice", title: "Mise en demeure", detail: "Facture sans paiement ni mise en demeure enregistrée.", prepare: { href: `${list.findLast((c) => c.kind === "invoice")!.href}/notice`, label: "Préparer la lettre" } });
  if (s && !has((c) => c.kind === "report")) out.push({ key: "report", title: "Comptes rendus", detail: "Aucun compte rendu de visite ou de réunion.", prepare: { href: `/sites/${s}`, label: "Écrire un compte rendu" } });
  if (s && !name(/ouverture de chantier|ordre de service|\bdoc\b/)) out.push({ key: "start", title: "Date de début écrite", detail: "Ni ordre de service, ni déclaration d'ouverture de chantier." });
  return out;
}

/** Dépose une pièce manquante : rangée dans les documents du chantier ou du client, puis versée au dossier. */
export async function addDisputePiece(ctx: Ctx, input: { disputeId: string; piece: string; files: FileInput[] }) {
  guard(ctx);
  const p = parse(z.object({ disputeId: zId, piece: z.enum(Object.keys(PIECES) as [PieceKey, ...PieceKey[]]) }), input);
  if (!input.files.length) throw new AppError("Choisissez un fichier", "invalid");
  const { d } = await read(ctx, (tx) => load(tx, ctx, p.disputeId));
  if (d.status !== "open") throw new AppError("Ce dossier est clos : rouvrez-le", "conflict");
  const { title, kind } = PIECES[p.piece];
  const refs: string[] = [];
  for (const f of input.files) {
    const ext = /\.[a-z0-9]{2,5}$/i.exec(f.name)?.[0].toLowerCase() ?? "";
    const doc = await uploadDocument(ctx, { siteId: d.siteId, clientId: d.clientId, kind }, { name: kind === "photo" ? f.name : `${title}${ext}`, bytes: f.bytes });
    refs.push(`document:${doc.id}`);
  }
  await addDisputeItems(ctx, { disputeId: d.id, refs });
  return title;
}

export interface DisputeFilter { q?: string; kind?: string; all?: boolean }
export async function getDispute(ctx: Ctx, id: string, f: DisputeFilter = {}) {
  guard(ctx);
  return mutate(ctx, async (tx) => {
    const { d, siteName, clientName } = await load(tx, ctx, id);
    const items = (await tx.select({ i: disputeItems, addedByName: users.name }).from(disputeItems).leftJoin(users, eq(users.id, disputeItems.addedBy)).where(eq(disputeItems.disputeId, d.id)).orderBy(asc(disputeItems.at), asc(disputeItems.addedAt))).filter((x) => sees(ctx, x.i.kind));
    const all = await gather(tx, ctx, d);
    const inPeriod = all.filter((c) => { const day = c.at.toLocaleDateString("sv-SE", { timeZone: "Europe/Paris" }); return (!d.fromDate || day >= d.fromDate) && (!d.toDate || day <= d.toDate); });
    const taken = new Set(items.map((x) => `${x.i.entityType}:${x.i.entityId}`));
    // Sans mot saisi, les mots de l'objet du litige classent les échanges les plus proches en tête.
    const asked = words(f.q ?? "");
    const theme = words(`${d.title} ${d.subject ?? ""}`);
    const score = (c: Candidate, list: string[]) => { const w = new Set(words(`${c.title} ${c.excerpt ?? ""}`)); return list.filter((x) => w.has(x) || [...w].some((y) => x.length > 4 && y.startsWith(x))).length; };
    const free = inPeriod.filter((c) => !taken.has(`${c.entityType}:${c.entityId}`) && (!f.kind || c.kind === f.kind)).map((c) => ({ c, hit: asked.length ? score(c, asked) : 0, close: score(c, theme) })).filter((x) => !asked.length || x.hit > 0);
    const current = new Map(all.map((c) => [`${c.entityType}:${c.entityId}`, c]));
    // Un accès au dossier est noté, une fois par heure et par personne.
    const [seen] = await tx.select({ id: auditLogs.id }).from(auditLogs).where(and(eq(auditLogs.companyId, ctx.companyId), eq(auditLogs.entityId, d.id), eq(auditLogs.action, "dispute.viewed"), eq(auditLogs.userId, ctx.userId), sql`${auditLogs.createdAt} > now() - interval '1 hour'`)).limit(1);
    if (!seen) await record(tx, ctx, { type: "dispute.viewed", entityType: "dispute", entityId: d.id });
    const log = await tx.select({ id: auditLogs.id, action: auditLogs.action, at: auditLogs.createdAt, who: users.name }).from(auditLogs).leftJoin(users, eq(users.id, auditLogs.userId)).where(and(eq(auditLogs.companyId, ctx.companyId), eq(auditLogs.entityId, d.id))).orderBy(desc(auditLogs.createdAt)).limit(60);
    return {
      dispute: d, siteName, clientName,
      items: items.map(({ i, addedByName }) => {
        const now = current.get(`${i.entityType}:${i.entityId}`);
        // Le contenu versé est figé. Si l'original a bougé depuis, on le dit : la copie reste celle du jour.
        const state = !i.entityId ? ("note" as const) : !now ? ("gone" as const) : [now.title, now.excerpt, now.author, now.at.toISOString()].join("|") === [i.title, i.excerpt, i.author, i.at.toISOString()].join("|") ? ("same" as const) : ("changed" as const);
        return { ...i, addedByName, state };
      }),
      candidates: free.sort((a, b) => b.hit - a.hit || (asked.length ? 0 : b.close - a.close) || a.c.at.getTime() - b.c.at.getTime()).slice(0, f.all ? 600 : 40).map((x) => ({ ...x.c, close: x.hit + x.close > 0 })),
      total: free.length,
      missing: missingPieces(all, d),
      log,
    };
  });
}
export type DisputeView = Awaited<ReturnType<typeof getDispute>>;

/** Verse des éléments au dossier : copie figée, avec une empreinte du contenu et du fichier. */
export async function addDisputeItems(ctx: Ctx, input: { disputeId: string; refs: string[] }) {
  guard(ctx);
  const p = parse(z.object({ disputeId: zId, refs: z.array(z.string().regex(/^[a-z_]+:[0-9a-f-]{36}$/)).min(1, "Cochez au moins un élément").max(600) }), input);
  return mutate(ctx, async (tx) => {
    const { d } = await load(tx, ctx, p.disputeId);
    if (d.status !== "open") throw new AppError("Ce dossier est clos : rouvrez-le", "conflict");
    const wanted = new Set(p.refs);
    const list = (await gather(tx, ctx, d)).filter((c) => wanted.has(`${c.entityType}:${c.entityId}`));
    if (list.length !== wanted.size) throw new AppError("Un des éléments a disparu : actualisez la page", "conflict");
    const files = list.filter((c) => c.entityType === "document").map((c) => c.entityId);
    // Empreinte du fichier relevée à sa réception, dans le journal que personne ne peut modifier.
    const prints = new Map(files.length ? (await tx.select({ id: auditLogs.entityId, sha: sql<string | null>`${auditLogs.data}->>'sha256'` }).from(auditLogs).where(and(eq(auditLogs.companyId, ctx.companyId), eq(auditLogs.action, "document.added"), inArray(auditLogs.entityId, files)))).map((r) => [r.id, r.sha]) : []);
    const rows = await tx.insert(disputeItems).values(list.map((c) => ({ companyId: ctx.companyId, disputeId: d.id, kind: c.kind, nature: "fact" as const, at: c.at, title: c.title.slice(0, 500), excerpt: c.excerpt, author: c.author, entityType: c.entityType, entityId: c.entityId, href: c.href, hash: hashOf(c, prints.get(c.entityId)), addedBy: ctx.userId }))).onConflictDoNothing().returning({ id: disputeItems.id });
    await record(tx, ctx, { type: "dispute.items_added", entityType: "dispute", entityId: d.id, payload: { count: rows.length } });
    return rows.length;
  });
}

/** Remarque ou témoignage écrit par une personne : toujours rangé en interprétation, jamais en fait enregistré. */
export async function addDisputeNote(ctx: Ctx, input: { disputeId: string; on: string; title: string; text?: string | null }) {
  guard(ctx);
  const p = parse(z.object({ disputeId: zId, on: zDate, title: zText(300), text: zOptText(5000) }), input);
  return mutate(ctx, async (tx) => {
    const { d } = await load(tx, ctx, p.disputeId);
    if (d.status !== "open") throw new AppError("Ce dossier est clos : rouvrez-le", "conflict");
    const c = { entityType: "note", entityId: "", at: noon(p.on), title: p.title, excerpt: p.text, author: ctx.userName };
    await tx.insert(disputeItems).values({ companyId: ctx.companyId, disputeId: d.id, kind: "comment", nature: "interpretation", at: c.at, title: c.title, excerpt: c.excerpt, author: c.author, hash: hashOf(c), addedBy: ctx.userId });
    await record(tx, ctx, { type: "dispute.note_added", entityType: "dispute", entityId: d.id, payload: { title: p.title } });
  });
}

export async function removeDisputeItem(ctx: Ctx, id: string) {
  guard(ctx);
  return mutate(ctx, async (tx) => {
    const [i] = await tx.select().from(disputeItems).where(eq(disputeItems.id, parse(zId, id)));
    if (!i) throw notFound("Élément");
    const { d } = await load(tx, ctx, i.disputeId);
    if (d.status !== "open") throw new AppError("Ce dossier est clos : rouvrez-le", "conflict");
    await tx.delete(disputeItems).where(eq(disputeItems.id, i.id));
    // Le retrait reste écrit, avec l'empreinte de ce qui a été retiré.
    await record(tx, ctx, { type: "dispute.item_removed", entityType: "dispute", entityId: d.id, payload: { title: i.title, hash: i.hash } });
  });
}

export async function setDisputeStatus(ctx: Ctx, input: { id: string; status: "open" | "closed"; outcome?: string | null }) {
  guard(ctx);
  const p = parse(z.object({ id: zId, status: z.enum(["open", "closed"]), outcome: zOptText(3000) }), input);
  return mutate(ctx, async (tx) => {
    const { d } = await load(tx, ctx, p.id);
    await tx.update(disputes).set({ status: p.status, outcome: p.outcome ?? d.outcome }).where(eq(disputes.id, d.id));
    await record(tx, ctx, { type: `dispute.${p.status === "closed" ? "closed" : "reopened"}`, entityType: "dispute", entityId: d.id });
  });
}

export async function saveDisputeSummary(ctx: Ctx, input: { id: string; summary: string; by: "ai" | "user" }) {
  guard(ctx);
  const p = parse(z.object({ id: zId, summary: zText(12_000), by: z.enum(["ai", "user"]) }), input);
  return mutate(ctx, async (tx) => {
    const { d } = await load(tx, ctx, p.id);
    await tx.update(disputes).set({ summary: p.summary, summaryAt: new Date(), summaryBy: p.by }).where(eq(disputes.id, d.id));
    await record(tx, p.by === "ai" ? { ...ctx, actor: "ai", agent: "sites" } : ctx, { type: "dispute.summarized", entityType: "dispute", entityId: d.id, payload: { by: p.by } });
  });
}

const ANNEX_MAX = 20;
/** Dossier chronologique en PDF : faits enregistrés, interprétations à part, pièces manquantes, empreintes et annexes. */
export async function disputePdf(ctx: Ctx, id: string) {
  const v = await getDispute(ctx, id);
  const { dispute: d } = v;
  const [company] = await withSystem((tx) => tx.select().from(companies).where(eq(companies.id, ctx.companyId)));
  const docIds = v.items.filter((i) => i.entityType === "document").map((i) => i.entityId!);
  const docs = docIds.length ? await read(ctx, (tx) => tx.select().from(documents).where(and(inArray(documents.id, docIds), isNull(documents.deletedAt)))) : [];
  const photos = [];
  for (const i of v.items.filter((x) => x.kind === "photo").slice(0, 40)) {
    const doc = docs.find((x) => x.id === i.entityId);
    if (!doc || !/^image\/(jpeg|png|webp)$/.test(doc.mimeType)) continue;
    try {
      const jpeg = await sharp(await storage().get(doc.previewKey ?? doc.storageKey)).rotate().resize({ width: 1100, height: 1100, fit: "inside", withoutEnlargement: true }).flatten({ background: "#fff" }).jpeg({ quality: 76 }).toBuffer();
      photos.push({ jpeg: new Uint8Array(jpeg), caption: [`Reçue le ${stamp(doc.createdAt)}`, doc.takenAt && `prise le ${stamp(doc.takenAt)}`, doc.name].filter(Boolean).join(" · ") });
    } catch (e) {
      console.error("[litige] photo illisible", e);
    }
  }
  const row = (i: (typeof v.items)[number], n: number) => ({ text: `${n + 1}. ${["quote", "invoice", "payment", "reminder"].includes(i.kind) || /^(payment|reminder)$/.test(i.entityType ?? "") ? dateFr(i.at) : stamp(i.at)} · ${i.title}`, note: [i.excerpt?.slice(0, 1200), i.author && `Auteur : ${i.author}`, i.state === "changed" ? "L'original a changé depuis : cette ligne garde la version versée au dossier." : i.state === "gone" ? "L'original n'est plus dans l'application." : null, `Empreinte ${i.hash.slice(0, 16)}`].filter(Boolean).join(" | "), tag: EVIDENCE_KINDS[i.kind] });
  const facts = v.items.filter((i) => i.nature === "fact"), notes = v.items.filter((i) => i.nature !== "fact");
  const bytes = await renderReportPdf({
    company: { name: company.legalName || company.name, address: company.address, phone: company.phone, email: company.email },
    kind: `Dossier chronologique ${d.number}`, title: d.title, period: `Établi le ${dateFr(today())}`, progress: null, notice: EVIDENCE_LIMIT,
    facts: ([["Chantier", v.siteName], ["Client", v.clientName], ["Période", d.fromDate || d.toDate ? `${dateFr(d.fromDate) || "début"} au ${dateFr(d.toDate) || "aujourd'hui"}` : null], ["Objet", d.subject]] as [string, string | null][]).filter((x): x is [string, string] => !!x[1]),
    sections: [
      ...(d.summary ? [{ title: d.summaryBy === "ai" ? "Résumé préparé par l'IA, à relire" : "Résumé", rows: d.summary.split("\n").filter((l) => l.trim()).map((text) => ({ text })) }] : []),
      { title: "Faits enregistrés, dans l'ordre", empty: "Aucun élément versé.", rows: facts.map(row) },
      { title: `${NATURES.interpretation.label}s et témoignages`, rows: notes.map(row) },
      { title: "Pièces à rechercher", rows: v.missing.map((m) => ({ text: m.title, note: m.detail })) },
    ],
    photos,
  });
  // Annexes PDF du dossier, à la suite. Un fichier protégé ou abîmé est laissé de côté : il reste cité dans la chronologie.
  const out = await PDFDocument.load(bytes);
  let size = 0;
  for (const doc of docs.filter((x) => x.mimeType === "application/pdf").slice(0, ANNEX_MAX)) {
    if ((size += doc.sizeBytes) > 40_000_000) break;
    try {
      const src = await PDFDocument.load(await storage().get(doc.storageKey));
      for (const p of await out.copyPages(src, src.getPageIndices())) out.addPage(p);
    } catch (e) {
      console.error("[litige] annexe ignorée", doc.id, e instanceof Error ? e.message : e);
    }
  }
  await mutate(ctx, (tx) => record(tx, ctx, { type: "dispute.exported", entityType: "dispute", entityId: d.id, payload: { items: v.items.length } }));
  return { bytes: await out.save(), filename: `Dossier ${d.number}.pdf` };
}
