import "server-only";
import { z } from "zod";
import { and, eq, gt, inArray, isNull, ne, or, sql } from "drizzle-orm";
import { aiPendingActions, clients, companies, documents, folders, purchaseOrderLines, purchaseOrders, quotes, siteDefects, sites, stockItems, suppliers, takeoffs, taskAssignees, tasks, workers } from "../db/schema";
import { accessibleSiteIds, assertSiteAccess, can, requirePerm, siteFilter, type Ctx } from "../permissions";
import { record } from "../events/record";
import { AppError, notFound } from "../lib/errors";
import { emailReady } from "../integrations/email";
import { notify } from "../events/processor";
import { autoSendOf } from "@/lib/auto-send";
import { dateFr, euros, periodFr } from "@/lib/format";
import { addDays, nextWorkday } from "@/lib/workdays";
import { alike, words } from "@/lib/findings";
import { mutate, parse, read, today, zId } from "./_base";
import { autoFolder, moneyScope } from "./documents";
import { leaders } from "./auto-send";
import { createPurchaseOrder, sendPurchaseOrder } from "./stock";
import { availability, impactOfAbsence } from "./workers";

/**
 * Lectures et préparations utilisées par les automatisations (et par l'assistant) après un imprévu.
 * Chacune rend un « summary » écrit pour être lu tel quel dans une notification.
 */
const names = (l: string[], max = 4) => l.slice(0, max).join(", ") + (l.length > max ? ` et ${l.length - max} autre${l.length - max > 1 ? "s" : ""}` : "");

/** Livraison en retard : tâches qui attendent ce matériel, équipes, et ce qu'on peut faire. */
export async function deliveryImpact(ctx: Ctx, orderId: string) {
  requirePerm(ctx, "stock.read");
  return read(ctx, async (tx) => {
    const [o] = await tx.select({ po: purchaseOrders, supplier: suppliers.name, phone: suppliers.phone }).from(purchaseOrders).innerJoin(suppliers, eq(suppliers.id, purchaseOrders.supplierId)).where(eq(purchaseOrders.id, parse(zId, orderId)));
    if (!o) throw notFound("Commande");
    if (o.po.siteId) await assertSiteAccess(tx, ctx, "stock.read", o.po.siteId);
    const lines = await tx.select().from(purchaseOrderLines).where(eq(purchaseOrderLines.purchaseOrderId, o.po.id));
    const waiting = lines.filter((l) => l.receivedQuantity < l.quantity);
    const open = o.po.siteId ? await tx.select().from(tasks).where(and(eq(tasks.siteId, o.po.siteId), isNull(tasks.deletedAt), sql`${tasks.status} in ('todo','in_progress','blocked')`)) : [];
    // Lien par les mots de l'intitulé : une piste, pas une certitude.
    const hit = open.filter((t) => waiting.some((l) => alike(l.label, `${t.title} ${t.description ?? ""}`) >= 0.5) && (t.dueDate ?? "9") >= today());
    const free = open.filter((t) => !hit.includes(t) && t.status === "todo" && !t.startDate);
    const team = hit.length ? await tx.selectDistinct({ f: workers.firstName, l: workers.lastName }).from(taskAssignees).innerJoin(workers, eq(workers.id, taskAssignees.workerId)).where(inArray(taskAssignees.taskId, hit.map((t) => t.id))) : [];
    const what = names(waiting.map((l) => l.label), 3);
    const summary = [
      `${o.supplier} n'a pas livré ${what || "la commande"}, prévu le ${dateFr(o.po.expectedDate)}.`,
      hit.length ? `Tâches qui semblent l'attendre : ${names(hit.map((t) => t.title))}${team.length ? ` (${names(team.map((w) => `${w.f} ${w.l}`.trim()))})` : ""}.` : o.po.siteId ? "Aucune tâche ne semble l'attendre." : "Commande pour le stock.",
      hit.length ? `À faire : relancer le fournisseur${o.phone ? ` au ${o.phone}` : ""}, puis recalculer le planning${free.length ? `. En attendant, possible d'avancer : ${names(free.map((t) => t.title), 2)}` : ""}.` : "",
    ].filter(Boolean).join(" ");
    return { orderId: o.po.id, number: o.po.number, siteId: o.po.siteId, tasks: hit.map((t) => ({ id: t.id, title: t.title, startDate: t.startDate, dueDate: t.dueDate })), people: team.map((w) => `${w.f} ${w.l}`.trim()), count: hit.length, summary };
  });
}

/** Absence : tâches et chantiers touchés, et qui pourrait remplacer. */
export async function absenceReplacements(ctx: Ctx, i: { workerId: string; startDate: string; endDate: string }) {
  requirePerm(ctx, "team.read");
  const { w, impact } = await read(ctx, async (tx) => {
    const [w] = await tx.select().from(workers).where(eq(workers.id, i.workerId));
    if (!w) throw notFound("Salarié");
    return { w, impact: await impactOfAbsence(tx, i.workerId, i.startDate, i.endDate) };
  });
  const free = (await availability(ctx, i.startDate, i.endDate)).filter((x) => x.workerId !== i.workerId && x.status === "available" && x.kind === w.kind);
  // Même métier d'abord, puis compétences communes.
  const rank = (x: (typeof free)[number]) => (w.trade && x.trade && alike(w.trade, x.trade) >= 0.5 ? 2 : 0) + x.skills.filter((s) => w.skills.includes(s)).length;
  const best = free.map((x) => ({ workerId: x.workerId, name: x.name, trade: x.trade, sameTrade: rank(x) > 0, score: rank(x) })).sort((a, b) => b.score - a.score).slice(0, 5);
  const name = `${w.firstName} ${w.lastName}`.trim();
  const fit = best.filter((b) => b.sameTrade);
  const summary = [
    `${name} est absent ${periodFr(i.startDate, i.endDate)}.`,
    impact.tasks.length ? `Tâches touchées : ${names(impact.tasks.map((t) => t.title))}.` : impact.sites.length ? `Chantiers touchés : ${names(impact.sites.map((s) => s.name))}.` : "Aucune tâche ni chantier touché.",
    impact.tasks.length || impact.sites.length ? (fit.length ? `Disponibles, même métier : ${names(fit.map((b) => b.name))}.` : best.length ? `Personne du même métier n'est libre. Disponibles : ${names(best.map((b) => b.name))}.` : "Personne n'est libre sur ces dates : pensez à un sous-traitant ou décalez la tâche.") : "",
  ].filter(Boolean).join(" ");
  return { tasks: impact.tasks, sites: impact.sites, replacements: best, count: impact.tasks.length + impact.sites.length, summary };
}

/** Plan remplacé : tout ce qui s'appuyait sur l'ancienne version. */
export async function planChangeImpact(ctx: Ctx, documentId: string) {
  requirePerm(ctx, "documents.read");
  return read(ctx, async (tx) => {
    const [d] = await tx.select().from(documents).where(and(eq(documents.id, parse(zId, documentId)), isNull(documents.deletedAt), await moneyScope(tx, ctx)));
    if (!d) throw notFound("Document");
    if (d.siteId) await assertSiteAccess(tx, ctx, "documents.read", d.siteId);
    if (d.kind !== "plan" || !d.versionGroupId) return { isPlan: false, count: 0, items: [], summary: `« ${d.name} » a une nouvelle version.` };
    const older = (await tx.select({ id: documents.id }).from(documents).where(and(eq(documents.versionGroupId, d.versionGroupId), ne(documents.id, d.id)))).map((x) => x.id);
    const items: { type: string; label: string; href: string }[] = [];
    if (older.length && can(ctx, "quotes.read")) for (const t of await tx.select({ id: takeoffs.id, name: takeoffs.name }).from(takeoffs).where(and(inArray(takeoffs.planId, older), isNull(takeoffs.deletedAt)))) items.push({ type: "Métré", label: t.name, href: `/quotes/takeoffs/${t.id}` });
    if (d.siteId) {
      if (can(ctx, "quotes.read")) for (const q of await tx.select({ id: quotes.id, number: quotes.number }).from(quotes).where(and(eq(quotes.siteId, d.siteId), eq(quotes.status, "accepted"), isNull(quotes.deletedAt)))) items.push({ type: "Devis signé", label: q.number, href: `/quotes/${q.id}` });
      if (can(ctx, "stock.read")) for (const o of await tx.select({ id: purchaseOrders.id, number: purchaseOrders.number }).from(purchaseOrders).where(and(eq(purchaseOrders.siteId, d.siteId), inArray(purchaseOrders.status, ["requested", "approved", "ordered", "partially_delivered"])))) items.push({ type: "Commande en cours", label: o.number, href: `/purchases/${o.id}` });
      if (older.length) for (const f of await tx.select({ id: siteDefects.id, title: siteDefects.title }).from(siteDefects).where(and(inArray(siteDefects.planId, older), inArray(siteDefects.status, ["open", "fixed"])))) items.push({ type: "Défaut placé sur l'ancien plan", label: f.title, href: `/sites/${d.siteId}/quality#defaut-${f.id}` });
      const [next] = await tx.select({ n: sql<number>`count(*)::int` }).from(tasks).where(and(eq(tasks.siteId, d.siteId), isNull(tasks.deletedAt), eq(tasks.status, "todo")));
      if (next.n) items.push({ type: "Tâches pas commencées", label: String(next.n), href: `/sites/${d.siteId}` });
    }
    return { isPlan: true, siteId: d.siteId, count: items.length, items, summary: `« ${d.name} » passe en version ${d.versionNo}. ${items.length ? `À revoir : ${names(items.map((i) => `${i.type.toLowerCase()} ${i.label}`), 6)}.` : "Rien d'autre ne s'appuyait dessus."} Comparez les deux versions avant de continuer.` };
  });
}

/** Stock bas : faut-il commander, combien, et chez qui ? Rien si une commande est déjà en route ou attend un accord. */
export async function restockNeed(ctx: Ctx, stockItemId: string) {
  requirePerm(ctx, "stock.read");
  return read(ctx, async (tx) => {
    const [s] = await tx.select().from(stockItems).where(and(eq(stockItems.id, parse(zId, stockItemId)), isNull(stockItems.deletedAt)));
    if (!s) throw notFound("Article");
    const min = s.minQuantity ?? 0;
    const [last] = await tx.select({ supplierId: purchaseOrders.supplierId, price: purchaseOrderLines.unitPriceCents }).from(purchaseOrderLines).innerJoin(purchaseOrders, eq(purchaseOrders.id, purchaseOrderLines.purchaseOrderId)).where(and(eq(purchaseOrderLines.stockItemId, s.id), ne(purchaseOrders.status, "cancelled"))).orderBy(sql`${purchaseOrders.createdAt} desc`).limit(1);
    const [coming] = await tx.select({ q: sql<number>`coalesce(sum(${purchaseOrderLines.quantity} - ${purchaseOrderLines.receivedQuantity}), 0)::float` }).from(purchaseOrderLines).innerJoin(purchaseOrders, eq(purchaseOrders.id, purchaseOrderLines.purchaseOrderId)).where(and(eq(purchaseOrderLines.stockItemId, s.id), inArray(purchaseOrders.status, ["requested", "approved", "ordered", "partially_delivered"])));
    const [asked] = await tx.select({ id: aiPendingActions.id }).from(aiPendingActions).where(and(eq(aiPendingActions.status, "pending"), eq(aiPendingActions.tool, "prepare_restock"), sql`${aiPendingActions.input}->>'stockItemId' = ${s.id}`, gt(aiPendingActions.createdAt, new Date(Date.now() - 30 * 86_400_000)))).limit(1);
    const supplierId = s.supplierId ?? last?.supplierId ?? null;
    const quantity = Math.max(Math.ceil(min * 2 - s.quantity), 1); // remonte à deux fois le seuil
    const low = min > 0 && s.quantity <= min;
    const needed = low && !asked && coming.q <= 0 && !!supplierId;
    const why = !low ? "le stock est suffisant" : coming.q > 0 ? `${coming.q} ${s.unit} déjà en commande` : asked ? "une commande attend déjà votre accord" : !supplierId ? "aucun fournisseur connu pour cet article" : null;
    return { needed, stockItemId: s.id, supplierId, quantity, unitPriceCents: s.unitCostCents ?? last?.price ?? 0, summary: needed ? `${s.name} : il reste ${s.quantity} ${s.unit} pour un seuil de ${min}. Commande proposée : ${quantity} ${s.unit}.` : `${s.name} : pas de commande préparée, ${why}.` };
  });
}
export async function prepareRestock(ctx: Ctx, stockItemId: string) {
  const n = await restockNeed(ctx, stockItemId).then(async (r) => ({ ...r, name: (await read(ctx, (tx) => tx.select({ n: stockItems.name, u: stockItems.unit }).from(stockItems).where(eq(stockItems.id, r.stockItemId))))[0] }));
  if (!n.supplierId || !n.needed) throw new AppError(n.summary, "conflict");
  const po = await createPurchaseOrder(ctx, { supplierId: n.supplierId, notes: "Préparée automatiquement : stock sous le seuil", lines: [{ stockItemId: n.stockItemId, label: n.name.n, unit: n.name.u, quantity: n.quantity, unitPriceCents: n.unitPriceCents }] });
  return { id: po.id, number: po.number, url: `/purchases/${po.id}`, summary: n.summary };
}

/**
 * Stock bas : commande envoyée seule au fournisseur, si le patron l'a activé et sous ses plafonds. Au moindre doute, rien ne part
 * et la commande suit le chemin habituel, à valider. Les autres articles bas du même fournisseur partent avec, tant que le plafond tient.
 */
export async function autoOrder(ctx: Ctx, stockItemId: string) {
  const human = (why: string) => ({ ordered: false, summary: `Pas d'envoi automatique : ${why.replace(/\.$/, "")}.` });
  const { on, capCents, monthCents } = autoSendOf(ctx.settings).order;
  if (!on) return human("il n'est pas activé");
  if (!can(ctx, "purchasing.order") || !can(ctx, "purchasing.approve")) return human("la personne représentée ne peut pas commander");
  if (!(await emailReady(ctx.companyId))) return human("aucune boîte mail n'est reliée");
  const first = await restockNeed(ctx, stockItemId);
  if (!first.needed) return human(first.summary);
  if (!first.unitPriceCents) return human("le prix de cet article n'est pas connu");
  const { supplier, others } = await read(ctx, async (tx) => ({
    supplier: (await tx.select().from(suppliers).where(and(eq(suppliers.id, first.supplierId!), isNull(suppliers.deletedAt))))[0],
    others: await tx.select({ id: stockItems.id }).from(stockItems).where(and(isNull(stockItems.deletedAt), eq(stockItems.supplierId, first.supplierId!), ne(stockItems.id, first.stockItemId), sql`${stockItems.minQuantity} > 0 and ${stockItems.quantity} < ${stockItems.minQuantity}`)).orderBy(stockItems.name).limit(20),
  }));
  if (!supplier?.email) return human("ce fournisseur n'a pas d'adresse email");
  const costOf = (l: { quantity: number; unitPriceCents: number }[]) => l.reduce((s, x) => s + Math.round(x.quantity * x.unitPriceCents), 0);
  const freight = (total: number) => (supplier.freeShippingCents != null && total >= supplier.freeShippingCents ? 0 : (supplier.transportCents ?? 0));
  const lines = [first];
  if (costOf(lines) + freight(costOf(lines)) > capCents) return human(`le montant dépasse votre plafond de ${euros(capCents)} HT`);
  for (const o of others) {
    const n = await restockNeed(ctx, o.id);
    const next = [...lines, n];
    if (n.needed && n.unitPriceCents && costOf(next) + freight(costOf(next)) <= capCents) lines.push(n);
  }
  if (costOf(lines) < (supplier.minOrderCents ?? 0)) return human(`${supplier.name} demande au moins ${euros(supplier.minOrderCents)} HT par commande`);
  const items = new Map((await read(ctx, (tx) => tx.select({ id: stockItems.id, name: stockItems.name, unit: stockItems.unit }).from(stockItems).where(inArray(stockItems.id, lines.map((l) => l.stockItemId))))).map((x) => [x.id, x]));
  const expectedDate = supplier.deliveryDays != null ? nextWorkday(addDays(today(), supplier.deliveryDays)) : null;
  let po: Awaited<ReturnType<typeof createPurchaseOrder>>;
  try {
    po = await createPurchaseOrder(ctx, { supplierId: supplier.id, expectedDate, lines: lines.map((l) => ({ stockItemId: l.stockItemId, label: items.get(l.stockItemId)!.name, unit: items.get(l.stockItemId)!.unit, quantity: l.quantity, unitPriceCents: l.unitPriceCents })) }, async (tx, total) => {
      // Verrou sur l'entreprise : deux commandes simultanées ne passent pas ensemble sous le plafond.
      const [c] = await tx.select({ settings: companies.settings }).from(companies).where(eq(companies.id, ctx.companyId)).for("update");
      if (!autoSendOf(c.settings).order.on) throw new AppError("il vient d'être arrêté", "conflict");
      const twice = await tx.select({ id: purchaseOrderLines.id }).from(purchaseOrderLines).innerJoin(purchaseOrders, eq(purchaseOrders.id, purchaseOrderLines.purchaseOrderId)).where(and(inArray(purchaseOrderLines.stockItemId, lines.map((l) => l.stockItemId)), inArray(purchaseOrders.status, ["requested", "approved", "ordered", "partially_delivered"]), sql`${purchaseOrderLines.receivedQuantity} < ${purchaseOrderLines.quantity}`)).limit(1);
      if (twice.length) throw new AppError("une commande est déjà en route", "conflict");
      const paris = (unit: "day" | "month") => sql`date_trunc(${sql.raw(`'${unit}'`)}, now() at time zone 'Europe/Paris') at time zone 'Europe/Paris'`;
      const [sum] = await tx
        .select({ day: sql<number>`coalesce(sum(${purchaseOrders.totalHtCents}) filter (where ${purchaseOrders.supplierId} = ${supplier.id} and ${purchaseOrders.createdAt} >= ${paris("day")}), 0)::int`, month: sql<number>`coalesce(sum(${purchaseOrders.totalHtCents}), 0)::int` })
        .from(purchaseOrders)
        .where(and(eq(purchaseOrders.automatic, true), ne(purchaseOrders.status, "cancelled"), sql`${purchaseOrders.createdAt} >= ${paris("month")}`));
      const cost = total + freight(total);
      if (sum.day + cost > capCents) throw new AppError(`avec les commandes du jour chez ${supplier.name}, votre plafond de ${euros(capCents)} HT serait dépassé`, "conflict");
      if (sum.month + cost > monthCents) throw new AppError(`votre plafond de ${euros(monthCents)} HT par mois serait dépassé`, "conflict");
    });
  } catch (e) {
    if (e instanceof AppError) return human(e.message);
    throw e;
  }
  const what = `${names(lines.map((l) => `${l.quantity} ${items.get(l.stockItemId)!.unit} ${items.get(l.stockItemId)!.name}`), 3)}, environ ${euros(po.totalHtCents)} HT`;
  let failed: string | null = null;
  try {
    await sendPurchaseOrder(ctx, po.id);
  } catch (e) {
    failed = e instanceof AppError ? e.message : "l'envoi a échoué";
  }
  await mutate(ctx, async (tx) =>
    notify(tx, ctx.companyId, await leaders(tx, ctx.companyId), failed
      ? { type: "automation", title: `Commande ${po.number} prête, mais l'email n'est pas parti`, body: `${what}. ${failed}`, link: `/purchases/${po.id}`, priority: 1 }
      : { type: "automation", title: `Commande ${po.number} envoyée à ${supplier.name}`, body: `${what}. Envoyée seule, sous votre plafond.`, link: `/purchases/${po.id}` }),
  );
  return { ordered: true, sent: !failed, orderId: po.id, number: po.number, summary: failed ? `Commande ${po.number} créée, email non parti : ${failed}` : `Commande ${po.number} envoyée à ${supplier.name} : ${what}` };
}

/** Document sans chantier : reconnu seulement si un seul chantier en cours correspond à son nom. */
export async function documentMatch(ctx: Ctx, documentId: string) {
  requirePerm(ctx, "documents.read");
  return read(ctx, async (tx) => {
    const ids = await accessibleSiteIds(tx, ctx, "documents.read");
    const [d] = await tx.select().from(documents).where(and(eq(documents.id, parse(zId, documentId)), isNull(documents.deletedAt), await moneyScope(tx, ctx), ne(documents.visibility, "chat"), ids === null ? undefined : or(isNull(documents.siteId), siteFilter(documents.siteId, ids))));
    const none = (summary: string) => ({ matched: false, documentId, siteId: null, folderId: null, siteName: null, summary });
    if (!d) return none("Document introuvable ou privé.");
    if (d.siteId) return none(`« ${d.name} » est déjà classé.`);
    const live = await tx.select({ id: sites.id, name: sites.name, reference: sites.reference, city: sites.city, client: clients.name, clientId: sites.clientId }).from(sites).leftJoin(clients, eq(clients.id, sites.clientId)).where(and(isNull(sites.deletedAt), siteFilter(sites.id, ids), sql`${sites.status} not in ('archived','completed','cancelled')`)).limit(500);
    const text = words(`${d.name} ${d.description ?? ""}`);
    const all = (s: string | null, min: number) => { const w = words(s ?? ""); return w.length >= min && w.every((x) => text.includes(x)); };
    const flat = `${d.name} ${d.description ?? ""}`.toLowerCase();
    const strong = live.filter((s) => flat.includes(s.reference.toLowerCase()) || all(s.name, 2));
    const byClient = live.filter((s) => (d.clientId && s.clientId === d.clientId) || all(s.client, 1));
    const found = strong.length === 1 ? strong[0] : !strong.length && byClient.length === 1 ? byClient[0] : null;
    if (!found) return none(strong.length + byClient.length > 1 ? `« ${d.name} » peut correspondre à plusieurs chantiers : à classer à la main.` : `« ${d.name} » : aucun chantier reconnu dans son nom.`);
    const wanted = autoFolder(d.kind, d.mimeType, d.name);
    const [f] = wanted ? await tx.select({ id: folders.id }).from(folders).where(and(eq(folders.siteId, found.id), eq(folders.name, wanted))).limit(1) : [];
    return { matched: true, documentId: d.id, siteId: found.id, folderId: f?.id ?? null, siteName: found.name, summary: `« ${d.name} » correspond au chantier « ${found.name} »${f ? `, dossier ${wanted}` : ""}.` };
  });
}
export const fileDocumentInput = z.object({ documentId: zId, siteId: zId.nullable(), folderId: zId.nullish() });
export async function fileDocument(ctx: Ctx, input: z.input<typeof fileDocumentInput>) {
  requirePerm(ctx, "documents.write");
  const d = parse(fileDocumentInput, input);
  return mutate(ctx, async (tx) => {
    const [doc] = await tx.select().from(documents).where(and(eq(documents.id, d.documentId), isNull(documents.deletedAt), ne(documents.visibility, "chat"), await moneyScope(tx, ctx))).for("update");
    if (!doc) throw notFound("Document");
    if (doc.siteId) await assertSiteAccess(tx, ctx, "documents.write", doc.siteId);
    if (d.siteId) await assertSiteAccess(tx, ctx, "documents.write", d.siteId);
    else if ((await accessibleSiteIds(tx, ctx, "documents.write")) !== null) throw new AppError("Seule une personne qui gère tous les documents peut retirer un document d'un chantier", "forbidden");
    if (d.folderId) {
      const [f] = await tx.select({ siteId: folders.siteId }).from(folders).where(eq(folders.id, d.folderId));
      if (!f || f.siteId !== d.siteId) throw new AppError("Dossier invalide pour ce chantier", "invalid");
    }
    // Changer de chantier ne doit jamais montrer un document à de nouvelles personnes extérieures.
    await tx.update(documents).set({ siteId: d.siteId, folderId: d.folderId ?? null, ...(d.siteId !== doc.siteId ? { visibility: "internal" } : {}) }).where(eq(documents.id, doc.id));
    await record(tx, ctx, { type: "document.filed", entityType: "document", entityId: doc.id, payload: { name: doc.name, siteId: d.siteId, previousSiteId: doc.siteId } });
    return { documentId: doc.id, siteId: d.siteId, previous: { siteId: doc.siteId, folderId: doc.folderId }, summary: `« ${doc.name} » classé` };
  });
}
