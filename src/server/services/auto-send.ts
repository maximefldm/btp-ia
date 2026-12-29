import "server-only";
import { z } from "zod";
import { and, asc, desc, eq, gt, gte, inArray, isNotNull, isNull, lt, lte, sql } from "drizzle-orm";
import { withSystem, type Tx } from "../db";
import { appointments, autoMessages, clients, companies, documents, memberships, purchaseOrderLines, purchaseOrders, sites, suppliers, tasks, workerCertifications, workers } from "../db/schema";
import { assertSiteAccess, loadCtx, requirePerm, type Ctx } from "../permissions";
import { record } from "../events/record";
import { notify } from "../events/processor";
import { emailReady, sendEmail, type EmailResult } from "../integrations/email";
import { getConnection } from "../integrations/connections";
import { sendSms } from "../integrations/twilio";
import { eachCompany } from "../jobs/each-company";
import { takeDaily } from "../lib/limits";
import { companyOpen } from "../lib/trial";
import { AppError, forbidden, notFound } from "../lib/errors";
import { AUTO_SEND_LABEL, autoSendOf, type AutoSend, type AutoSendKind } from "@/lib/auto-send";
import { dateFr, qtyFr } from "@/lib/format";
import { addDays, isWorkday } from "@/lib/workdays";
import { parisParts } from "./appointments";
import { assertCanReply } from "./contacts";
import { siteReportPdf } from "./site-report";
import { mutate, parse, read, today, zId } from "./_base";

/**
 * Messages envoyés sans validation à un client, un fournisseur ou un sous-traitant.
 * Accord donné une fois par le patron ou un administrateur, éteint par défaut, retirable d'un geste.
 * Textes écrits d'avance et remplis avec les données enregistrées : aucune IA, donc rien d'inventé.
 */

export const canSetAutoSend = (ctx: Ctx) => ctx.role === "owner" || ctx.role === "admin";
export const leaders = async (tx: Tx, companyId: string) => (await tx.select({ u: memberships.userId }).from(memberships).where(and(eq(memberships.companyId, companyId), inArray(memberships.role, ["owner", "admin"]), eq(memberships.status, "active")))).map((l) => l.u);

const input = z.object({
  order: z.object({ on: z.boolean(), capCents: z.number().int().min(1000, "10 € au moins").max(1_000_000, "10 000 € au plus"), monthCents: z.number().int().min(1000).max(10_000_000, "100 000 € au plus") }).refine((o) => o.monthCents >= o.capCents, "Le plafond du mois doit être au moins égal à celui d'une commande"),
  weekly: z.object({ on: z.boolean(), day: z.number().int().min(1).max(5), hour: z.number().int().min(8).max(19) }),
  appointment: z.object({ on: z.boolean(), hours: z.union([z.literal(24), z.literal(48)]), sms: z.boolean() }),
  supplier: z.object({ on: z.boolean() }),
  documents: z.object({ on: z.boolean() }),
});

export async function saveAutoSend(ctx: Ctx, raw: AutoSend) {
  if (!canSetAutoSend(ctx)) throw forbidden("Réservé au patron et aux administrateurs");
  const autoSend = parse(input, raw);
  await mutate(ctx, async (tx) => {
    await tx.update(companies).set({ settings: sql`${companies.settings} || ${JSON.stringify({ autoSend })}::jsonb` }).where(eq(companies.id, ctx.companyId));
    // Trace de l'accord : qui, quand, et jusqu'à quel montant.
    await record(tx, ctx, { type: "company.auto_send_updated", entityType: "company", entityId: ctx.companyId, payload: { ...autoSend } });
  });
}

export async function listAutoMessages(ctx: Ctx, limit = 30) {
  if (!canSetAutoSend(ctx)) return [];
  return read(ctx, (tx) => tx.select().from(autoMessages).orderBy(desc(autoMessages.createdAt)).limit(limit));
}
/** Relances déjà parties pour une commande. */
export async function orderReminders(ctx: Ctx, orderId: string) {
  requirePerm(ctx, "stock.read");
  return read(ctx, (tx) => tx.select({ id: autoMessages.id, createdAt: autoMessages.createdAt, status: autoMessages.status, error: autoMessages.error }).from(autoMessages).where(and(eq(autoMessages.entityId, orderId), eq(autoMessages.kind, "supplier"))).orderBy(asc(autoMessages.createdAt)));
}

interface Message { kind: AutoSendKind; key: string; entityType: string; entityId: string; to: string; subject: string; text: string; link: string; sms?: boolean; attachment?: () => Promise<{ filename: string; bytes: Uint8Array }> }

/** Envoie une fois, jamais deux : la clé est prise avant l'envoi. Un échec est dit au patron, avec le texte gardé dans l'historique. */
async function sendOnce(ctx: Ctx, m: Message): Promise<"sent" | "failed" | "already"> {
  const [row] = await read(ctx, (tx) =>
    tx.insert(autoMessages).values({ companyId: ctx.companyId, kind: m.kind, key: m.key, channel: m.sms ? "sms" : "email", entityType: m.entityType, entityId: m.entityId, recipient: m.to, subject: m.subject, body: m.text }).onConflictDoNothing().returning({ id: autoMessages.id }),
  );
  if (!row) return "already";
  let r: EmailResult;
  try {
    r = m.sms ? await textTo(ctx, m.to, m.text) : await sendEmail({ to: m.to, subject: m.subject, text: m.text, companyId: ctx.companyId, replyTo: (await companyOf(ctx)).email ?? undefined, attachment: await m.attachment?.() });
  } catch (e) {
    console.error("[auto-send]", m.kind, e);
    r = { sent: false, reason: e instanceof AppError ? e.message : "Erreur technique pendant l'envoi" };
  }
  await mutate(ctx, async (tx) => {
    await tx.update(autoMessages).set(r.sent ? { status: "sent" } : { status: "failed", error: r.reason.slice(0, 500) }).where(eq(autoMessages.id, row.id));
    if (!r.sent) await notify(tx, ctx.companyId, await leaders(tx, ctx.companyId), { type: "automation", title: `Non parti : ${m.subject}`, body: `${AUTO_SEND_LABEL[m.kind]} pour ${m.to}. ${r.reason}`, link: m.link });
  });
  return r.sent ? "sent" : "failed";
}

async function textTo(ctx: Ctx, to: string, text: string): Promise<EmailResult> {
  const conn = await getConnection(ctx.companyId, "twilio");
  if (conn?.status !== "connected" || !conn.externalId) return { sent: false, reason: "Aucun numéro relié" };
  if (!(await takeDaily("sms", ctx.companyId))) return { sent: false, reason: "Plafond de SMS du jour atteint" };
  return { sent: true, provider: "twilio", ...(await sendSms(conn.externalId, to, text)) };
}

const companyOf = async (ctx: Ctx) => (await read(ctx, (tx) => tx.select({ email: companies.email, phone: companies.phone }).from(companies).where(eq(companies.id, ctx.companyId))))[0];
const hello = (c: { contactName: string | null; name: string; kind?: string }) => `Bonjour${c.contactName ? ` ${c.contactName}` : c.kind === "individual" ? ` ${c.name}` : ""},`;
const sign = (ctx: Ctx) => ["", "Cordialement,", ctx.userName, ctx.companyName];
const bullets = (l: string[], max: number) => [...l.slice(0, max).map((x) => `- ${x}`), ...(l.length > max ? [`- et ${l.length - max} de plus`] : [])];
const long = { weekday: "long", day: "numeric", month: "long" } as const;

// ---------- Point hebdomadaire au client ----------

/** Texte du point d'un chantier. `news` : false quand rien n'a bougé, et alors rien ne part tout seul. */
async function weekly(ctx: Ctx, siteId: string) {
  return read(ctx, async (tx) => {
    const [r] = await tx.select({ s: sites, c: clients }).from(sites).innerJoin(clients, eq(clients.id, sites.clientId)).where(and(eq(sites.id, siteId), isNull(sites.deletedAt), isNull(clients.deletedAt)));
    if (!r) return null;
    const [last] = await tx.select({ at: autoMessages.createdAt }).from(autoMessages).where(and(eq(autoMessages.entityId, siteId), eq(autoMessages.kind, "weekly"), eq(autoMessages.status, "sent"))).orderBy(desc(autoMessages.createdAt)).limit(1);
    const week = new Date(Date.now() - 7 * 86_400_000);
    // Reprend au dernier envoi, sans remonter à plus de deux semaines.
    const since = last ? new Date(Math.max(last.at.getTime(), week.getTime() - 7 * 86_400_000)) : week;
    const day = today();
    const live = and(eq(tasks.siteId, siteId), isNull(tasks.deletedAt));
    const done = await tx.select({ t: tasks.title }).from(tasks).where(and(live, inArray(tasks.status, ["done", "validated"]), gte(tasks.completedAt, since))).orderBy(asc(tasks.completedAt)).limit(60);
    const next = await tx.select({ t: tasks.title, on: tasks.startDate }).from(tasks).where(and(live, inArray(tasks.status, ["todo", "in_progress"]), sql`(${tasks.status} = 'in_progress' or ${tasks.startDate} between ${day}::date and ${addDays(day, 7)}::date)`)).orderBy(sql`${tasks.startDate} nulls last`).limit(60);
    const [photos] = await tx.select({ n: sql<number>`count(*)::int` }).from(documents).where(and(eq(documents.siteId, siteId), eq(documents.kind, "photo"), eq(documents.visibility, "client"), isNull(documents.deletedAt), isNull(documents.replacedAt), gte(documents.createdAt, since)));
    const { s, c } = r;
    const text = [
      hello(c), "",
      `Voici le point de la semaine sur « ${s.name} ».`, "",
      `Avancement : ${s.progress} %.`,
      ...(done.length ? ["", "Ce qui a été fait :", ...bullets(done.map((t) => t.t), 10)] : []),
      ...(next.length ? ["", "Ce qui vient :", ...bullets(next.map((t) => `${t.t}${t.on && t.on > day ? `, à partir du ${dateFr(t.on, long)}` : ""}`), 8)] : []),
      ...(s.endDate && s.endDate >= day ? ["", `Fin prévue le ${dateFr(s.endDate)}.`] : []),
      "", `Le rapport joint reprend ces travaux${photos.n ? ` et ${photos.n > 1 ? "les photos" : "la photo"} de la semaine` : ""}.`,
      ...(c.portalMembershipId && process.env.APP_URL ? [`Votre espace client : ${process.env.APP_URL.replace(/\/$/, "")}/portal`] : []),
      "", "Une question ? Répondez simplement à ce message.",
      ...sign(ctx),
    ].join("\n");
    const from = parisParts(since).day;
    return { site: s, email: c.email, news: done.length + photos.n > 0, last: last?.at ?? null, subject: `Votre chantier « ${s.name} » : le point du ${dateFr(day)}`, text, pdf: () => siteReportPdf(ctx, { id: siteId, from, to: day, forClient: true }) };
  });
}

const sendWeekly = (ctx: Ctx, w: NonNullable<Awaited<ReturnType<typeof weekly>>>, key: string) =>
  sendOnce(ctx, { kind: "weekly", key, entityType: "site", entityId: w.site.id, to: w.email!, subject: w.subject, text: w.text, link: `/sites/${w.site.id}`, attachment: w.pdf });

/** Ce que le client recevrait aujourd'hui, montré sur la fiche du chantier. */
export async function clientUpdate(ctx: Ctx, siteId: string) {
  requirePerm(ctx, "sites.write");
  await read(ctx, (tx) => assertSiteAccess(tx, ctx, "sites.write", parse(zId, siteId)));
  const w = await weekly(ctx, siteId);
  return w && { email: w.email, text: w.text, last: w.last, news: w.news, on: w.site.clientUpdates, company: autoSendOf(ctx.settings).weekly };
}
export async function sendClientUpdate(ctx: Ctx, siteId: string) {
  requirePerm(ctx, "sites.write");
  await read(ctx, (tx) => assertSiteAccess(tx, ctx, "sites.write", parse(zId, siteId)));
  const w = await weekly(ctx, siteId);
  if (!w) throw notFound("Client du chantier");
  if (!w.email) throw new AppError("Ce client n'a pas d'adresse email", "invalid");
  // Clé à la minute : un double appui n'envoie qu'une fois.
  const r = await sendWeekly(ctx, w, `weekly:${siteId}:manual:${new Date().toISOString().slice(0, 16)}`);
  if (r === "failed") throw new AppError("Le message n'est pas parti. La raison est dans vos notifications.", "invalid");
}
export async function setClientUpdates(ctx: Ctx, siteId: string, on: boolean) {
  requirePerm(ctx, "sites.write");
  await mutate(ctx, async (tx) => {
    await assertSiteAccess(tx, ctx, "sites.write", parse(zId, siteId));
    await tx.update(sites).set({ clientUpdates: on }).where(eq(sites.id, siteId));
    await record(tx, ctx, { type: "site.client_updates_changed", entityType: "site", entityId: siteId, payload: { on } });
  });
}

async function weeklyRound(ctx: Ctx, day: string) {
  const list = await read(ctx, (tx) => tx.select({ id: sites.id }).from(sites).innerJoin(clients, eq(clients.id, sites.clientId)).where(and(isNull(sites.deletedAt), isNull(clients.deletedAt), inArray(sites.status, ["in_progress", "delayed"]), eq(sites.clientUpdates, true), isNotNull(clients.email), sql`not exists (select 1 from auto_messages m where m.entity_id = ${sites.id} and m.kind = 'weekly' and m.created_at > now() - interval '3 days')`)).limit(200));
  for (const { id } of list) {
    const w = await weekly(ctx, id);
    if (w?.news) await sendWeekly(ctx, w, `weekly:${id}:${day}`);
  }
}

// ---------- Rappel de rendez-vous ----------

async function appointmentRound(ctx: Ctx, o: AutoSend["appointment"]) {
  const now = Date.now();
  const rows = await read(ctx, (tx) =>
    tx.select({ a: appointments, c: clients, s: { address: sites.address, postalCode: sites.postalCode, city: sites.city } }).from(appointments).innerJoin(clients, eq(clients.id, appointments.clientId)).leftJoin(sites, eq(sites.id, appointments.siteId))
      // À moins de deux heures, un rappel n'aide plus personne.
      .where(and(eq(appointments.remindClient, true), isNull(appointments.remindedAt), isNull(clients.deletedAt), gt(appointments.startsAt, new Date(now + 2 * 3_600_000)), lte(appointments.startsAt, new Date(now + o.hours * 3_600_000)))).limit(200),
  );
  if (!rows.length) return;
  const phone = (await companyOf(ctx)).phone;
  for (const { a, c, s } of rows) {
    const [from, to] = [parisParts(a.startsAt), parisParts(a.endsAt)];
    const when = `${dateFr(from.day, long)} à ${from.time.replace(":", " h ")}`;
    const where = a.location || [s?.address, [s?.postalCode, s?.city].filter(Boolean).join(" ")].filter(Boolean).join(", ");
    const base = { kind: "appointment" as const, entityType: "appointment", entityId: a.id, subject: `Rappel : rendez-vous ${when}`, link: `/planning/calendar?week=${from.day}` };
    const key = `appointment:${a.id}:${a.startsAt.toISOString()}`;
    const text = [hello(c), "", `Nous vous rappelons notre rendez-vous du ${when} (fin prévue à ${to.time.replace(":", " h ")}).`, `Objet : ${a.title}`, ...(where ? [`Lieu : ${where}`] : []), "", `Un empêchement ? Répondez à ce message${phone ? ` ou appelez le ${phone}` : ""}, nous trouverons une autre date.`, ...sign(ctx)].join("\n");
    const sent = c.email ? await sendOnce(ctx, { ...base, key, to: c.email, text }) : "failed";
    // SMS : seulement si le client a donné son accord, jamais deviné.
    const texted = o.sms && c.phone && (await smsAllowed(ctx, c.phone)) ? await sendOnce(ctx, { ...base, key: `${key}:sms`, sms: true, to: c.phone, text: `${ctx.companyName} : rappel de notre rendez-vous du ${when}${where ? `, ${where}` : ""}. Un empêchement ? Répondez ici. STOP pour ne plus recevoir de SMS.` }) : "failed";
    if (sent !== "failed" || texted !== "failed") await read(ctx, (tx) => tx.update(appointments).set({ remindedAt: new Date() }).where(and(eq(appointments.id, a.id), eq(appointments.startsAt, a.startsAt))));
  }
}
async function smsAllowed(ctx: Ctx, phone: string) {
  if ((await getConnection(ctx.companyId, "twilio"))?.status !== "connected") return false;
  const at = new Date();
  return assertCanReply(ctx.companyId, { channel: "sms", fromAddr: phone, direction: "out", receivedAt: at, createdAt: at }).then(() => true, () => false);
}

// ---------- Fournisseur en retard ----------

/** Deux relances au plus par date annoncée, à trois jours d'écart, puis c'est au patron d'appeler. */
async function supplierRound(ctx: Ctx, day: string) {
  const rows = await read(ctx, (tx) =>
    tx.select({ po: purchaseOrders, sup: suppliers, site: sites.name }).from(purchaseOrders).innerJoin(suppliers, eq(suppliers.id, purchaseOrders.supplierId)).leftJoin(sites, eq(sites.id, purchaseOrders.siteId))
      // Une commande oubliée depuis plus d'un mois n'est pas relancée à l'aveugle.
      .where(and(inArray(purchaseOrders.status, ["ordered", "partially_delivered"]), isNotNull(suppliers.email), lt(purchaseOrders.expectedDate, day), gte(purchaseOrders.expectedDate, addDays(day, -30)))).limit(200),
  );
  for (const { po, sup, site } of rows) {
    const prefix = `supplier:${po.id}:${po.expectedDate}:`;
    const before = await read(ctx, (tx) => tx.select({ at: autoMessages.createdAt }).from(autoMessages).where(and(eq(autoMessages.entityId, po.id), sql`starts_with(${autoMessages.key}, ${prefix})`)).orderBy(desc(autoMessages.createdAt)));
    if (before.length >= 2 || (before[0] && Date.now() - before[0].at.getTime() < 3 * 86_400_000)) continue;
    const lines = (await read(ctx, (tx) => tx.select().from(purchaseOrderLines).where(eq(purchaseOrderLines.purchaseOrderId, po.id)))).filter((l) => l.receivedQuantity < l.quantity);
    if (!lines.length) continue;
    const second = before.length === 1;
    const text = [
      hello({ contactName: sup.contactName, name: sup.name }), "",
      second ? `La commande ${po.number}, attendue le ${dateFr(po.expectedDate)}, n'est toujours pas livrée malgré notre message du ${dateFr(before[0].at)}.` : `La commande ${po.number}${site ? `, pour le chantier « ${site} »,` : ""} était attendue le ${dateFr(po.expectedDate)}. Sauf erreur de notre part, nous n'avons pas reçu :`,
      ...(second ? ["", "Il manque toujours :"] : []),
      ...bullets(lines.map((l) => `${qtyFr(l.quantity - l.receivedQuantity)} ${l.unit} ${l.label}`), 20), "",
      second ? "Merci de nous confirmer aujourd'hui une date de livraison ferme, ou de nous dire si vous ne pouvez pas livrer." : "Pouvez-vous nous indiquer la nouvelle date de livraison ?",
      "Si la livraison est déjà faite, dites-le nous et nous corrigerons.",
      ...sign(ctx),
    ].join("\n");
    const r = await sendOnce(ctx, { kind: "supplier", key: `${prefix}${before.length + 1}`, entityType: "purchase_order", entityId: po.id, to: sup.email!, subject: `${second ? "Relance : commande" : "Commande"} ${po.number} en attente de livraison`, text, link: `/purchases/${po.id}` });
    if (r === "sent" && second) await mutate(ctx, async (tx) => notify(tx, ctx.companyId, await leaders(tx, ctx.companyId), { type: "automation", title: `${sup.name} : deuxième relance envoyée`, body: `Commande ${po.number}, attendue le ${dateFr(po.expectedDate)}. Sans réponse, appelez${sup.phone ? ` le ${sup.phone}` : ""} : l'application ne relancera plus pour cette date.`, link: `/purchases/${po.id}`, priority: 1 }));
  }
}

// ---------- Attestations des sous-traitants ----------

/** Demandée 30 jours avant la fin, puis une seule fois après. Une pièce du même nom, plus récente, arrête tout. */
async function documentRound(ctx: Ctx, day: string) {
  const rows = await read(ctx, (tx) =>
    tx.select({ d: workerCertifications, w: workers }).from(workerCertifications).innerJoin(workers, eq(workers.id, workerCertifications.workerId))
      .where(and(eq(workers.kind, "subcontractor"), eq(workers.active, true), isNull(workers.deletedAt), isNotNull(workers.email), gte(workerCertifications.expiresOn, addDays(day, -60)), lte(workerCertifications.expiresOn, addDays(day, 30)),
        sql`not exists (select 1 from worker_certifications n where n.worker_id = ${workerCertifications.workerId} and lower(n.name) = lower(${workerCertifications.name}) and (n.expires_on is null or n.expires_on > ${workerCertifications.expiresOn}))`)).limit(200),
  );
  for (const { d, w } of rows) {
    const over = d.expiresOn! < day;
    const text = [
      `Bonjour ${w.firstName},`, "",
      `${over ? "Le document suivant est arrivé à échéance" : "Le document suivant arrive à échéance"} le ${dateFr(d.expiresOn)} : ${d.name}${w.companyName ? ` (${w.companyName})` : ""}.`,
      `Merci de nous envoyer le nouveau en réponse à ce message, ${over ? "avant toute nouvelle intervention sur nos chantiers" : "avant cette date"}.`,
      ...sign(ctx),
    ].join("\n");
    await sendOnce(ctx, { kind: "documents", key: `documents:${d.id}:${d.expiresOn}:${over ? "expired" : "soon"}`, entityType: "worker", entityId: w.id, to: w.email!, subject: `${d.name} : merci de nous envoyer le document à jour`, text, link: `/team/${w.id}` });
  }
}

// ---------- Tournée ----------

export async function autoSendCompany(companyId: string, now = new Date()) {
  const [owner] = await withSystem((tx) => tx.select({ userId: memberships.userId }).from(memberships).where(and(eq(memberships.companyId, companyId), eq(memberships.role, "owner"), eq(memberships.status, "active"))).orderBy(asc(memberships.createdAt)).limit(1));
  if (!owner) return;
  const ctx: Ctx = { ...(await loadCtx(owner.userId, companyId)), actor: "system", agent: "automation" };
  const o = autoSendOf(ctx.settings);
  const { day, time } = parisParts(now);
  const hour = Number(time.slice(0, 2));
  if (hour < 8 || hour >= 20 || !(await emailReady(companyId))) return;
  const step = (name: string, run: () => Promise<void>) => run().catch((e) => console.error(`[auto-send:${name}]`, companyId, e));
  if (o.appointment.on) await step("appointment", () => appointmentRound(ctx, o.appointment));
  if (o.weekly.on && new Date(`${day}T12:00:00Z`).getUTCDay() === o.weekly.day && hour >= o.weekly.hour) await step("weekly", () => weeklyRound(ctx, day));
  if (!isWorkday(day) || hour >= 18) return;
  if (o.supplier.on) await step("supplier", () => supplierRound(ctx, day));
  if (o.documents.on) await step("documents", () => documentRound(ctx, day));
}

export async function runAutoSend() {
  const on = (k: Exclude<AutoSendKind, "order">) => sql`${companies.settings}->'autoSend'->${sql.raw(`'${k}'`)}->>'on' = 'true'`;
  const list = await withSystem((tx) => tx.select({ id: companies.id }).from(companies).where(and(companyOpen(), sql`(${on("weekly")} or ${on("appointment")} or ${on("supplier")} or ${on("documents")})`)));
  await eachCompany("auto-send", list, (c) => autoSendCompany(c.id));
}
