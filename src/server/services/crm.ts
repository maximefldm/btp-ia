import "server-only";
import { z } from "zod";
import { and, desc, eq, inArray, isNull, ne, or, sql } from "drizzle-orm";
import type { Tx } from "../db";
import { appointments, clientNotes, clients, inboxMessages, invoices, opportunities, payments, prospectTouches, prospects, quotes, users } from "../db/schema";
import { accessibleSiteIds, can, grantOf, requirePerm, siteFilter, type Ctx } from "../permissions";
import { record } from "../events/record";
import { forbidden, notFound } from "../lib/errors";
import { euros } from "@/lib/format";
import { NOTE_KINDS, STAGE_KEYS, STAGES, type Stage } from "@/lib/opportunities";
import { clientScope } from "./clients";
import { mutate, parse, parsePartial, read, today, zCents, zDate, zId, zOptText, zText } from "./_base";

async function assertClient(tx: Tx, ctx: Ctx, id: string) {
  const [c] = await tx.select().from(clients).where(and(eq(clients.id, id), isNull(clients.deletedAt), await clientScope(tx, ctx)));
  if (!c) throw notFound("Client");
  return c;
}

// ---------- Historique des échanges ----------

export type TimelineItem = { id: string; at: Date; kind: string; title: string; detail?: string | null; href?: string; author?: string | null; noteId?: string };

/** Tous les échanges avec un client, du plus récent au plus ancien. Chaque source suit son propre droit. */
export async function clientTimeline(ctx: Ctx, clientId: string, limit = 80): Promise<TimelineItem[]> {
  requirePerm(ctx, "clients.read");
  return read(ctx, async (tx) => {
    await assertClient(tx, ctx, clientId);
    const seesQuotes = can(ctx, "quotes.read");
    const seesInvoices = can(ctx, "invoices.read");
    const quoteSites = seesQuotes ? siteFilter(quotes.siteId, await accessibleSiteIds(tx, ctx, "quotes.read")) : undefined;
    const invoiceSites = seesInvoices ? siteFilter(invoices.siteId, await accessibleSiteIds(tx, ctx, "invoices.read")) : undefined;
    const [notes, mails, rdv, qs, inv, pays, touches] = await Promise.all([
      tx.select({ n: clientNotes, author: users.name }).from(clientNotes).leftJoin(users, eq(users.id, clientNotes.createdBy)).where(eq(clientNotes.clientId, clientId)).orderBy(desc(clientNotes.happenedAt)).limit(limit),
      can(ctx, "inbox.read") ? tx.select().from(inboxMessages).where(eq(inboxMessages.clientId, clientId)).orderBy(desc(inboxMessages.receivedAt)).limit(limit) : [],
      can(ctx, "sites.read") ? tx.select().from(appointments).where(and(eq(appointments.clientId, clientId), or(isNull(appointments.siteId), siteFilter(appointments.siteId, await accessibleSiteIds(tx, ctx, "sites.read"))))).orderBy(desc(appointments.startsAt)).limit(limit) : [],
      seesQuotes ? tx.select().from(quotes).where(and(eq(quotes.clientId, clientId), isNull(quotes.deletedAt), quoteSites)).orderBy(desc(quotes.createdAt)).limit(limit) : [],
      seesInvoices ? tx.select().from(invoices).where(and(eq(invoices.clientId, clientId), ne(invoices.status, "draft"), invoiceSites)).orderBy(desc(invoices.issuedAt)).limit(limit) : [],
      seesInvoices ? tx.select({ p: payments, number: invoices.number, invoiceId: invoices.id }).from(payments).innerJoin(invoices, eq(invoices.id, payments.invoiceId)).where(and(eq(invoices.clientId, clientId), invoiceSites)).orderBy(desc(payments.paidOn)).limit(limit) : [],
      can(ctx, "prospects.read") ? tx.select({ t: prospectTouches }).from(prospectTouches).innerJoin(prospects, eq(prospects.id, prospectTouches.prospectId)).where(and(eq(prospects.clientId, clientId), eq(prospectTouches.status, "done"))).orderBy(desc(prospectTouches.createdAt)).limit(limit) : [],
    ]);
    const CHANNEL: Record<string, string> = { email: "Email", whatsapp: "WhatsApp", sms: "SMS", call: "Appel" };
    const out: TimelineItem[] = [
      ...notes.map(({ n, author }) => ({ id: `n${n.id}`, noteId: n.id, at: n.happenedAt, kind: n.kind, title: NOTE_KINDS[n.kind] ?? "Note", detail: n.body, author })),
      ...mails.map((m) => ({ id: `m${m.id}`, at: m.receivedAt, kind: m.channel === "call" ? "call" : "email", title: `${CHANNEL[m.channel] ?? m.channel} ${m.direction === "in" ? "reçu" : "envoyé"}`, detail: m.subject || m.body.slice(0, 180), href: `/inbox?m=${m.id}` })),
      ...rdv.map((a) => ({ id: `a${a.id}`, at: a.startsAt, kind: "meeting", title: "Rendez-vous", detail: [a.title, a.location].filter(Boolean).join(" · ") })),
      ...qs.flatMap((q) => {
        const base = { kind: "quote", href: `/quotes/${q.id}`, detail: `${q.title} · ${euros(q.totalHtCents)} HT` };
        const s: TimelineItem[] = [{ ...base, id: `q${q.id}`, at: q.createdAt, title: `Devis ${q.number} créé` }];
        if (q.sentAt) s.push({ ...base, id: `qs${q.id}`, at: q.sentAt, title: `Devis ${q.number} envoyé` });
        if (q.acceptedAt) s.push({ ...base, id: `qa${q.id}`, at: q.acceptedAt, title: `Devis ${q.number} accepté` });
        if (q.refusedAt) s.push({ ...base, id: `qr${q.id}`, at: q.refusedAt, title: `Devis ${q.number} refusé`, detail: q.refusalReason ?? base.detail });
        return s;
      }),
      ...inv.map((i) => ({ id: `i${i.id}`, at: i.issuedAt ?? i.createdAt, kind: "invoice", title: `${i.kind === "credit_note" ? "Avoir" : "Facture"} ${i.number}`, detail: `${i.title} · ${euros(i.totalTtcCents)} TTC`, href: `/invoices/${i.id}` })),
      ...pays.map(({ p, number, invoiceId }) => ({ id: `p${p.id}`, at: new Date(`${p.paidOn}T12:00:00Z`), kind: "payment", title: `Paiement reçu : ${euros(p.amountCents)}`, detail: [`Facture ${number}`, p.method].filter(Boolean).join(" · "), href: `/invoices/${invoiceId}` })),
      ...touches.map(({ t }) => ({ id: `t${t.id}`, at: t.createdAt, kind: "email", title: t.channel === "note" ? "Note de prospection" : t.direction === "in" ? "Réponse reçue (prospection)" : "Contact de prospection", detail: t.subject ?? t.body?.slice(0, 180) })),
    ];
    return out.sort((a, b) => b.at.getTime() - a.at.getTime()).slice(0, limit);
  });
}

export async function addClientNote(ctx: Ctx, input: unknown) {
  requirePerm(ctx, "clients.write");
  const d = parse(z.object({ clientId: zId, kind: z.enum(["note", "call", "visit", "meeting", "email"]).default("note"), body: zText(5000), date: zDate.nullish() }), input);
  return mutate(ctx, async (tx) => {
    await assertClient(tx, ctx, d.clientId);
    // Un échange d'un autre jour est placé à midi, pour rester ce jour-là quel que soit le fuseau.
    const happenedAt = d.date && d.date !== today() ? new Date(`${d.date}T12:00:00Z`) : new Date();
    const [n] = await tx.insert(clientNotes).values({ companyId: ctx.companyId, clientId: d.clientId, kind: d.kind, body: d.body, happenedAt, createdBy: ctx.userId }).returning();
    await tx.update(clients).set({ updatedAt: new Date() }).where(eq(clients.id, d.clientId));
    await record(tx, ctx, { type: "client.note_added", entityType: "client", entityId: d.clientId, payload: { noteId: n.id, kind: n.kind } });
    return n;
  });
}

export async function deleteClientNote(ctx: Ctx, id: string) {
  requirePerm(ctx, "clients.write");
  return mutate(ctx, async (tx) => {
    const [n] = await tx.select().from(clientNotes).where(eq(clientNotes.id, parse(zId, id)));
    if (!n) throw notFound("Note");
    await assertClient(tx, ctx, n.clientId);
    if (n.createdBy !== ctx.userId && ctx.role !== "owner" && ctx.role !== "admin") throw forbidden("Seul l'auteur ou un administrateur peut retirer cette note");
    await tx.delete(clientNotes).where(eq(clientNotes.id, n.id));
    await record(tx, ctx, { type: "client.note_deleted", entityType: "client", entityId: n.clientId, payload: { kind: n.kind } });
  });
}

// ---------- Opportunités ----------

const opportunityInput = z.object({
  clientId: zId,
  title: zText(200),
  stage: z.enum(STAGE_KEYS).default("qualify"),
  amountCents: zCents.min(0).nullish(),
  probability: z.number().int().min(0).max(100).nullish(),
  nextAction: zOptText(300),
  nextActionOn: zDate.nullish(),
  lostReason: zOptText(500),
});

/** Les affaires en cours sont une vue d'entreprise : un chef de chantier limité à ses chantiers n'y a pas accès. */
export const seesOpportunities = (ctx: Ctx) => grantOf(ctx, "clients.read")?.scope === "all" && can(ctx, "quotes.read");
const requireOpportunities = (ctx: Ctx, write = false) => {
  requirePerm(ctx, write ? "clients.write" : "clients.read");
  if (!seesOpportunities(ctx)) throw forbidden("Les opportunités demandent l'accès à tous les clients et aux devis");
};

export async function listOpportunities(ctx: Ctx, opts: { clientId?: string; openOnly?: boolean } = {}) {
  requireOpportunities(ctx);
  return read(ctx, async (tx) => {
    const rows = await tx
      .select({ o: opportunities, clientName: clients.name, quoteNumber: quotes.number, quoteHt: quotes.totalHtCents })
      .from(opportunities)
      .innerJoin(clients, eq(clients.id, opportunities.clientId))
      .leftJoin(quotes, and(eq(quotes.id, opportunities.quoteId), isNull(quotes.deletedAt)))
      .where(and(isNull(opportunities.deletedAt), isNull(clients.deletedAt), opts.clientId ? eq(opportunities.clientId, opts.clientId) : undefined, opts.openOnly ? sql`${opportunities.stage} not in ('won','lost')` : undefined))
      .orderBy(sql`${opportunities.nextActionOn} nulls last`, desc(opportunities.updatedAt))
      .limit(1000);
    const day = today();
    // Le montant du devis relié fait foi : il suit les modifications du devis.
    return rows.map(({ o, ...r }) => ({ ...o, stage: o.stage as Stage, clientName: r.clientName, quoteNumber: r.quoteNumber, amountCents: r.quoteHt || o.amountCents, late: !!o.nextActionOn && o.nextActionOn < day && !o.closedAt }));
  });
}

const closedAt = (stage: Stage) => (stage === "won" || stage === "lost" ? new Date() : null);

export async function saveOpportunity(ctx: Ctx, input: unknown, id?: string | null) {
  requireOpportunities(ctx, true);
  if (!id) {
    const d = parse(opportunityInput, input);
    return mutate(ctx, async (tx) => {
      await assertClient(tx, ctx, d.clientId);
      const [o] = await tx.insert(opportunities).values({ ...d, probability: d.probability ?? STAGES[d.stage].probability, closedAt: closedAt(d.stage), companyId: ctx.companyId, createdBy: ctx.userId }).returning();
      await record(tx, ctx, { type: "opportunity.created", entityType: "opportunity", entityId: o.id, payload: { title: o.title, clientId: o.clientId, stage: o.stage } });
      return o;
    });
  }
  const d = parsePartial(opportunityInput.omit({ clientId: true }), input);
  return mutate(ctx, async (tx) => {
    const [cur] = await tx.select().from(opportunities).where(and(eq(opportunities.id, parse(zId, id)), isNull(opportunities.deletedAt))).for("update");
    if (!cur) throw notFound("Opportunité");
    const moved = d.stage && d.stage !== cur.stage;
    const [o] = await tx
      .update(opportunities)
      // Changer d'étape sans toucher à la probabilité : celle de la nouvelle étape s'applique.
      .set({ ...d, probability: d.probability != null && d.probability !== cur.probability ? d.probability : moved ? STAGES[d.stage!].probability : cur.probability, ...(moved ? { closedAt: closedAt(d.stage!) } : {}) })
      .where(eq(opportunities.id, cur.id))
      .returning();
    await record(tx, ctx, { type: moved ? "opportunity.stage_changed" : "opportunity.updated", entityType: "opportunity", entityId: o.id, payload: { title: o.title, clientId: o.clientId, from: cur.stage, to: o.stage } });
    return o;
  });
}

export async function deleteOpportunity(ctx: Ctx, id: string) {
  requireOpportunities(ctx, true);
  return mutate(ctx, async (tx) => {
    const [o] = await tx.update(opportunities).set({ deletedAt: new Date() }).where(and(eq(opportunities.id, parse(zId, id)), isNull(opportunities.deletedAt))).returning();
    if (!o) throw notFound("Opportunité");
    await record(tx, ctx, { type: "opportunity.deleted", entityType: "opportunity", entityId: o.id, payload: { title: o.title, clientId: o.clientId } });
  });
}

/** Le devis préparé depuis une opportunité lui est relié : la suite avance toute seule. */
export async function linkOpportunityQuote(ctx: Ctx, opportunityId: string, quoteId: string) {
  requireOpportunities(ctx, true);
  return mutate(ctx, async (tx) => {
    const [q] = await tx.select({ clientId: quotes.clientId }).from(quotes).where(eq(quotes.id, quoteId));
    const [o] = await tx.update(opportunities).set({ quoteId, stage: "quote", probability: STAGES.quote.probability, closedAt: null }).where(and(eq(opportunities.id, parse(zId, opportunityId)), eq(opportunities.clientId, q?.clientId ?? quoteId), isNull(opportunities.deletedAt))).returning();
    if (o) await record(tx, ctx, { type: "opportunity.stage_changed", entityType: "opportunity", entityId: o.id, payload: { title: o.title, clientId: o.clientId, to: "quote", quoteId } });
  });
}

/** Un devis change de statut : l'opportunité reliée suit, et un prospect qui signe devient client. */
export async function followQuote(tx: Tx, ctx: Ctx, q: typeof quotes.$inferSelect) {
  if (q.status === "accepted") await tx.update(clients).set({ status: "client" }).where(and(eq(clients.id, q.clientId), eq(clients.status, "prospect")));
  const stage: Stage | null = q.status === "sent" ? "negotiation" : q.status === "accepted" ? "won" : q.status === "refused" ? "lost" : null;
  if (!stage) return;
  const group = q.variantGroupId ? await tx.select({ id: quotes.id, status: quotes.status }).from(quotes).where(and(eq(quotes.variantGroupId, q.variantGroupId), isNull(quotes.deletedAt))) : [{ id: q.id, status: q.status }];
  // Une variante refusée ne perd pas l'affaire tant qu'une autre est encore proposée.
  if (stage === "lost" && group.some((g) => g.id !== q.id && ["draft", "sent", "accepted"].includes(g.status))) return;
  const moved = await tx
    .update(opportunities)
    .set({ stage, probability: STAGES[stage].probability, closedAt: closedAt(stage), ...(stage === "won" ? { quoteId: q.id } : {}), ...(stage === "lost" ? { lostReason: q.refusalReason } : {}) })
    .where(and(inArray(opportunities.quoteId, group.map((g) => g.id)), isNull(opportunities.deletedAt), ne(opportunities.stage, stage)))
    .returning();
  for (const o of moved) await record(tx, ctx, { type: "opportunity.stage_changed", entityType: "opportunity", entityId: o.id, payload: { title: o.title, clientId: o.clientId, to: stage, quoteId: q.id } });
}
