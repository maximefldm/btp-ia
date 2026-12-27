import "server-only";
import { and, asc, desc, eq, gte, inArray, isNull, ne, or, sql } from "drizzle-orm";
import type { Tx } from "../db";
import {
  channels, clients, documents, expenses, inboxMessages, invoices, memberships, messages, priceItems, progressEstimates, purchaseOrderLines, purchaseOrders, quoteLines, quotes,
  siteDrawings, siteEvents, sites, stockItems, suppliers, takeoffs, taskAssignees, taskDependencies, tasks, timeEntries,
} from "../db/schema";
import { dateFr, euros } from "@/lib/format";
import { alike, bestMatch, quantitiesIn, words, type EstimateLine, type ExtraEstimate, type FindingDraft, type FindingEvidence } from "@/lib/findings";
import { computeItem, sameUnit } from "@/lib/takeoff";
import { drawingSummary } from "./drawings";
import { addDays } from "@/lib/workdays";
import { today } from "./_base";
import type { Permission } from "../permissions/catalog";

/** Droit exigé pour voir un point : ceux qui citent un devis, une facture ou une dépense ne sont montrés qu'aux personnes qui y ont accès. */
export const RULE_NEEDS: Record<string, Permission> = {
  takeoff_quantity: "quotes.read", takeoff_missing: "quotes.read", takeoff_error: "quotes.read", takeoff_old_plan: "quotes.read", takeoff_drawing: "quotes.read",
  quote_duplicate: "quotes.read", quote_unpriced: "quotes.read", quote_below_cost: "field.site.budget", quote_client: "quotes.read", no_quote: "quotes.read",
  order_over: "stock.read", order_missing: "stock.read", order_unfinished: "stock.read", order_paid: "expenses.read", order_late_for_task: "stock.read", order_after_end: "stock.read",
  invoice_over: "invoices.read", invoice_missing: "invoices.read", expense_duplicate: "expenses.read",
  extra_task: "quotes.read", extra_mail: "inbox.read",
};

const qty = (n: number, unit = "") => `${n.toLocaleString("fr-FR", { maximumFractionDigits: 2 })}${unit ? ` ${unit}` : ""}`;
const quoteRef = (q: { id: string; number: string }) => ({ label: `Devis ${q.number}`, href: `/quotes/${q.id}` });
const cut = (s: string, n = 260) => (s.length > n ? `${s.slice(0, n - 1).trimEnd()}…` : s);
const parisDay = (d: Date) => d.toLocaleDateString("sv-SE", { timeZone: "Europe/Paris" });

/** Tout ce que l'application sait d'un chantier, lu une seule fois pour l'ensemble des contrôles. */
export async function loadSiteFile(tx: Tx, siteId: string) {
  const [site] = await tx.select().from(sites).where(and(eq(sites.id, siteId), isNull(sites.deletedAt)));
  if (!site) return null;
  const qs = await tx.select().from(quotes).where(and(eq(quotes.siteId, siteId), isNull(quotes.deletedAt))).orderBy(asc(quotes.createdAt));
  const qIds = qs.map((q) => q.id);
  const lines = qIds.length ? await tx.select().from(quoteLines).where(inArray(quoteLines.quoteId, qIds)).orderBy(asc(quoteLines.position)) : [];
  const metres = await tx.select().from(takeoffs).where(and(isNull(takeoffs.deletedAt), qIds.length ? or(eq(takeoffs.siteId, siteId), inArray(takeoffs.quoteId, qIds)) : eq(takeoffs.siteId, siteId)));
  const orders = await tx.select({ po: purchaseOrders, supplier: suppliers.name }).from(purchaseOrders).innerJoin(suppliers, eq(suppliers.id, purchaseOrders.supplierId)).where(and(eq(purchaseOrders.siteId, siteId), ne(purchaseOrders.status, "cancelled")));
  const poIds = orders.map((o) => o.po.id);
  const orderLines = poIds.length ? await tx.select({ l: purchaseOrderLines, priceItemId: stockItems.priceItemId }).from(purchaseOrderLines).leftJoin(stockItems, eq(stockItems.id, purchaseOrderLines.stockItemId)).where(inArray(purchaseOrderLines.purchaseOrderId, poIds)) : [];
  const bills = await tx.select().from(invoices).where(and(qIds.length ? or(eq(invoices.siteId, siteId), inArray(invoices.quoteId, qIds)) : eq(invoices.siteId, siteId), sql`${invoices.status} not in ('draft','cancelled')`));
  const spent = await tx.select({ e: expenses, supplier: suppliers.name }).from(expenses).leftJoin(suppliers, eq(suppliers.id, expenses.supplierId)).where(eq(expenses.siteId, siteId));
  const works = await tx.select().from(tasks).where(and(eq(tasks.siteId, siteId), isNull(tasks.deletedAt), ne(tasks.status, "cancelled"))).orderBy(asc(tasks.startDate), asc(tasks.sortOrder));
  const tIds = works.map((t) => t.id);
  const deps = tIds.length ? await tx.select().from(taskDependencies).where(inArray(taskDependencies.taskId, tIds)) : [];
  const people = tIds.length ? await tx.select().from(taskAssignees).where(inArray(taskAssignees.taskId, tIds)) : [];
  const events = await tx.select().from(siteEvents).where(eq(siteEvents.siteId, siteId)).orderBy(desc(siteEvents.createdAt)).limit(200);
  // Les fichiers d'une conversation privée ne servent jamais à un contrôle.
  const docs = await tx.select({ id: documents.id, name: documents.name, kind: documents.kind, mimeType: documents.mimeType, sizeBytes: documents.sizeBytes, description: documents.description, textContent: documents.textContent, versionGroupId: documents.versionGroupId, versionNo: documents.versionNo, replacedAt: documents.replacedAt, createdAt: documents.createdAt }).from(documents).where(and(eq(documents.siteId, siteId), isNull(documents.deletedAt), ne(documents.visibility, "chat"))).orderBy(desc(documents.createdAt)).limit(300);
  const planned = await tx.select().from(siteDrawings).where(and(eq(siteDrawings.siteId, siteId), isNull(siteDrawings.deletedAt))).orderBy(desc(siteDrawings.updatedAt)).limit(12);
  const [clock] = await tx.select({ minutes: sql<number>`coalesce(sum(greatest(extract(epoch from (${timeEntries.endedAt} - ${timeEntries.startedAt})) / 60 - ${timeEntries.breakMinutes}, 0)), 0)::float`, first: sql<string | null>`min((${timeEntries.startedAt} at time zone 'Europe/Paris')::date)::text`, last: sql<string | null>`max((${timeEntries.startedAt} at time zone 'Europe/Paris')::date)::text` }).from(timeEntries).where(and(eq(timeEntries.siteId, siteId), ne(timeEntries.status, "rejected")));
  const [photo] = await tx.select().from(progressEstimates).where(eq(progressEstimates.siteId, siteId)).orderBy(desc(progressEstimates.createdAt)).limit(1);
  const talks = await tx
    .select({ id: messages.id, body: messages.body, createdAt: messages.createdAt, channelId: messages.channelId, channel: channels.kind, role: memberships.role })
    .from(messages).innerJoin(channels, eq(channels.id, messages.channelId)).leftJoin(memberships, eq(memberships.id, messages.authorMembershipId))
    // Une conversation à accès restreint n'alimente pas un contrôle que d'autres peuvent lire.
    .where(and(eq(channels.siteId, siteId), inArray(channels.kind, ["site", "client", "subcontractors"]), sql`${channels.audience} = '[]'::jsonb`, isNull(messages.deletedAt), eq(messages.authorKind, "user"), gte(messages.createdAt, new Date(Date.now() - 90 * 86_400_000)))).orderBy(desc(messages.createdAt)).limit(400);
  // Boîte de réception : rattachée au chantier seulement si le client n'en a qu'un en cours, sinon on ne saurait pas duquel il parle.
  const [{ n: open }] = site.clientId ? await tx.select({ n: sql<number>`count(*)::int` }).from(sites).where(and(eq(sites.clientId, site.clientId), isNull(sites.deletedAt), sql`${sites.status} in ('planned','in_progress','delayed','paused')`)) : [{ n: 0 }];
  const mails = site.clientId && open === 1 ? await tx.select({ id: inboxMessages.id, body: inboxMessages.body, subject: inboxMessages.subject, channel: inboxMessages.channel, from: inboxMessages.fromName, at: inboxMessages.receivedAt }).from(inboxMessages).where(and(eq(inboxMessages.clientId, site.clientId), gte(inboxMessages.receivedAt, new Date(Date.now() - 90 * 86_400_000)))).orderBy(desc(inboxMessages.receivedAt)).limit(100) : [];
  const [client] = site.clientId ? await tx.select({ id: clients.id, name: clients.name }).from(clients).where(eq(clients.id, site.clientId)) : [];
  return { site, client: client ?? null, quotes: qs, lines, takeoffs: metres, orders, orderLines, invoices: bills, expenses: spent, tasks: works, deps, people, events, docs, drawings: planned, clock, photo: photo ?? null, messages: talks, mails };
}
export type SiteFile = NonNullable<Awaited<ReturnType<typeof loadSiteFile>>>;

const isDone = (t: { status: string }) => t.status === "done" || t.status === "validated";

/** Contrôles écrits : ils comparent des données enregistrées. Le même dossier donne toujours le même résultat. */
export function checkIncoherences(f: SiteFile): FindingDraft[] {
  const out: FindingDraft[] = [];
  const { site } = f;
  const now = today();
  const add = (rule: string, id: string, d: Omit<FindingDraft, "kind" | "rule" | "key">) => out.push({ kind: "incoherence", rule, key: `${site.id}:${rule}:${id}`.slice(0, 200), ...d });
  const accepted = f.quotes.filter((q) => q.status === "accepted");
  const acceptedLines = f.lines.filter((l) => accepted.some((q) => q.id === l.quoteId));
  const siteLink = { label: `Chantier « ${site.name} »`, href: `/sites/${site.id}` };

  // ----- Métrés et devis -----
  for (const t of f.takeoffs) {
    const ref = { label: `Métré « ${t.name} »`, href: `/quotes/takeoffs/${t.id}` };
    const q = f.quotes.find((x) => x.id === t.quoteId);
    const mine = q ? f.lines.filter((l) => l.quoteId === q.id) : [];
    if (q && mine.length) {
      for (const i of t.items) {
        const section = mine.filter((l) => l.section === i.label);
        const r = computeItem(i);
        if (r.error) continue;
        const wanted = r.lines.filter((l) => !i.skip?.includes(l.key) && l.quantity > 0);
        if (wanted.length && !section.length) {
          add("takeoff_missing", `${t.id}:${i.id}`, { certainty: "suspicion", severity: 2, title: `« ${i.label} » est au métré, pas au devis`, explanation: `Le métré compte cet ouvrage (${wanted.map((l) => qty(l.quantity, l.unit)).join(", ")}). Aucune ligne du devis ${q.number} n'est rangée sous ce nom. Il a pu être renommé ou retiré volontairement.`, proposal: q.status === "accepted" ? "Vérifiez avec le devis signé. S'il manque vraiment, préparez un avenant avant de faire ces travaux." : "Ajoutez la ligne au devis ou retirez l'ouvrage du métré.", evidence: [{ ...ref, value: `${i.label} : ${wanted.map((l) => qty(l.quantity, l.unit)).join(", ")}` }, { ...quoteRef(q), value: "Aucune ligne correspondante" }] });
          continue;
        }
        for (const l of wanted) {
          const same = section.filter((x) => sameUnit(x.unit, l.unit));
          // Plusieurs quantités de même unité pour un ouvrage : on ne sait pas laquelle comparer.
          if (same.length !== 1 || wanted.filter((x) => sameUnit(x.unit, l.unit)).length !== 1) continue;
          const gap = same[0].quantity - l.quantity;
          if (Math.abs(gap) <= Math.max(l.quantity * 0.03, 0.05)) continue;
          add("takeoff_quantity", `${t.id}:${i.id}:${l.key}`, { certainty: "certain", severity: Math.abs(gap) > l.quantity * 0.15 ? 1 : 2, title: `« ${i.label} » : ${qty(l.quantity, l.unit)} au métré, ${qty(same[0].quantity, l.unit)} au devis`, explanation: `Écart de ${qty(Math.abs(gap), l.unit)} (${Math.round((Math.abs(gap) / l.quantity) * 100)} %). L'un des deux a changé après l'autre.${gap < 0 ? " Le devis compte moins que nécessaire." : ""}`, proposal: q.status === "accepted" ? "Vérifiez la bonne quantité sur le plan. Si le devis signé est trop court, préparez un avenant." : "Corrigez la quantité du devis ou refaites la reprise du métré.", evidence: [{ ...ref, value: `${i.label} : ${qty(l.quantity, l.unit)}` }, { ...quoteRef(q), value: `${same[0].label} : ${qty(same[0].quantity, same[0].unit)}` }] });
        }
      }
    }
    const twice = new Map<string, typeof t.items>();
    for (const i of t.items) {
      const sum = JSON.stringify([i.kind, i.label.trim().toLowerCase(), Object.entries(i.values).sort()]);
      twice.set(sum, [...(twice.get(sum) ?? []), i]);
      if (i.kind === "wall" && i.values.deduct > 0 && i.values.length * i.values.height > 0 && i.values.deduct > i.values.length * i.values.height * 0.7)
        add("takeoff_error", `${t.id}:deduct:${i.id}`, { certainty: "suspicion", severity: 2, title: `« ${i.label} » : presque tout le mur est déduit`, explanation: `Le mur fait ${qty(i.values.length * i.values.height, "m²")} et ${qty(i.values.deduct, "m²")} d'ouvertures sont retirés. C'est possible pour une baie vitrée, rare ailleurs.`, proposal: "Vérifiez les ouvertures à déduire sur le plan.", evidence: [{ ...ref, value: `Déduction : ${qty(i.values.deduct, "m²")}` }] });
    }
    for (const [sum, same] of twice) if (same.length > 1) add("takeoff_error", `${t.id}:double:${same[0].id}`, { certainty: "suspicion", severity: 2, title: `« ${same[0].label} » est compté ${same.length} fois`, explanation: `Le métré contient ${same.length} ouvrages avec le même nom et exactement les mêmes dimensions. Ce sont peut-être deux endroits identiques, ou un doublon.`, proposal: "Renommez-les selon la pièce, ou supprimez le doublon.", evidence: [{ ...ref, value: `${same.length} × ${same[0].label} (${sum.length ? computeItem(same[0]).lines.map((l) => qty(l.quantity, l.unit)).join(", ") : ""})` }] });
    const plan = f.docs.find((d) => d.id === t.planId);
    if (plan?.replacedAt) {
      const current = f.docs.find((d) => d.versionGroupId === plan.versionGroupId && !d.replacedAt);
      add("takeoff_old_plan", t.id, { certainty: "certain", severity: 1, title: "Le métré vient d'une ancienne version du plan", explanation: `« ${plan.name} » (version ${plan.versionNo}) a été remplacé le ${dateFr(plan.replacedAt)}. Les quantités du métré peuvent être fausses.`, proposal: "Comparez les deux versions, puis refaites le métré des parties modifiées.", evidence: [{ ...ref, value: `Lu sur la version ${plan.versionNo}` }, ...(current ? [{ label: current.name, href: `/documents/${current.id}`, value: `Version ${current.versionNo}, en vigueur` }] : [])] });
    }
  }

  // ----- Plans dessinés entre eux, et avec le métré -----
  const drawn = f.drawings.map((d) => ({ d, rooms: drawingSummary(d.data).rooms as { name: string; floor: number }[] })).filter((x) => x.rooms.length);
  for (const [a, x] of drawn.entries()) for (const y of drawn.slice(a + 1)) {
    const pairs = x.rooms.flatMap((r) => { const o = y.rooms.filter((k) => k.name.trim().toLowerCase() === r.name.trim().toLowerCase()); return o.length === 1 && x.rooms.filter((k) => k.name === r.name).length === 1 ? [{ r, o: o[0] }] : []; });
    const off = pairs.filter((p) => Math.abs(p.r.floor - p.o.floor) > Math.max(p.r.floor * 0.05, 0.3));
    // Trois pièces communes : c'est bien le même niveau dessiné deux fois.
    if (pairs.length >= 3 && off.length) add("drawing_vs_drawing", `${[x.d.id, y.d.id].sort().join(":").slice(0, 100)}`, { certainty: "suspicion", severity: 2, title: "Deux plans ne donnent pas les mêmes surfaces", explanation: `« ${x.d.name} » et « ${y.d.name} » ont ${pairs.length} pièces du même nom, mais ${off.length} n'${off.length > 1 ? "ont" : "a"} pas la même surface. L'un est peut-être une variante ou une ancienne version.`, proposal: "Décidez quel plan fait foi et supprimez ou renommez l'autre.", evidence: [x, y].map((k, n) => ({ label: `Plan « ${k.d.name} »`, href: `/sites/drawings/${k.d.id}`, value: off.slice(0, 4).map((p) => `${p.r.name} ${qty(n ? p.o.floor : p.r.floor, "m²")}`).join(", ") })) });
  }
  if (drawn.length === 1) {
    const surface = drawn[0].rooms.reduce((s, r) => s + r.floor, 0);
    for (const t of f.takeoffs) {
      const floors = t.items.filter((i) => i.kind === "floor" && (i.values.length ?? 0) * (i.values.width ?? 0) > 0);
      const total = floors.reduce((s, i) => s + i.values.length * i.values.width, 0);
      if (floors.length >= 2 && total > surface * 1.15) add("takeoff_drawing", t.id, { certainty: "suspicion", severity: 2, title: "Le métré compte plus de surface que le plan", explanation: `Les sols et plafonds du métré totalisent ${qty(total, "m²")}, le plan dessiné ${qty(surface, "m²")}. C'est normal si le métré compte les sols et les plafonds, sinon une pièce est en double.`, proposal: "Vérifiez les pièces du métré une par une.", evidence: [{ label: `Métré « ${t.name} »`, href: `/quotes/takeoffs/${t.id}`, value: qty(total, "m²") }, { label: `Plan « ${drawn[0].d.name} »`, href: `/sites/drawings/${drawn[0].d.id}`, value: qty(surface, "m²") }] });
    }
  }

  // ----- Le devis lui-même -----
  for (const q of f.quotes.filter((x) => ["draft", "sent", "accepted"].includes(x.status))) {
    const mine = f.lines.filter((l) => l.quoteId === q.id);
    const seen = new Map<string, typeof mine>();
    for (const l of mine) { const k = `${l.section ?? ""}|${l.label.trim().toLowerCase()}|${l.quantity}|${l.unit}`; seen.set(k, [...(seen.get(k) ?? []), l]); }
    for (const same of seen.values()) if (same.length > 1 && same[0].unitPriceCents) add("quote_duplicate", `${q.id}:${same[0].label.slice(0, 60)}`, { certainty: "suspicion", severity: 2, title: `Ligne en double dans le devis ${q.number}`, explanation: `« ${same[0].label} » apparaît ${same.length} fois avec la même quantité, dans la même partie. C'est peut-être voulu, ou un oubli de nettoyage.`, proposal: q.status === "accepted" ? "Vérifiez avant de facturer : le client paierait deux fois." : "Supprimez une ligne, ou précisez l'endroit concerné.", evidence: [{ ...quoteRef(q), value: `${same.length} × ${same[0].label}, ${qty(same[0].quantity, same[0].unit)}` }] });
    const free = mine.filter((l) => l.priceStatus === "missing" || (l.unitPriceCents === 0 && l.quantity > 0));
    if (free.length && q.status !== "draft") add("quote_unpriced", q.id, { certainty: "certain", severity: q.status === "accepted" ? 1 : 2, title: `${free.length} ligne${free.length > 1 ? "s" : ""} sans prix dans le devis ${q.number}`, explanation: `Ce devis est ${q.status === "accepted" ? "accepté" : "envoyé"} avec ${free.length > 1 ? "des travaux comptés" : "un ouvrage compté"} à zéro euro.`, proposal: "Si ce n'est pas un geste commercial, corrigez par un avenant ou un nouveau devis.", evidence: [{ ...quoteRef(q), value: cut(free.slice(0, 4).map((l) => l.label).join(", ")) }] });
    const loss = mine.filter((l) => l.unitCostCents != null && l.unitPriceCents > 0 && l.unitCostCents > l.unitPriceCents);
    if (loss.length) add("quote_below_cost", q.id, { certainty: "certain", severity: 2, title: `${loss.length} ligne${loss.length > 1 ? "s vendues" : " vendue"} moins cher qu'elle${loss.length > 1 ? "s ne coûtent" : " ne coûte"}`, explanation: `Dans le devis ${q.number}, le coût unitaire dépasse le prix de vente.`, proposal: "Vérifiez le prix d'achat et le prix de vente de ces lignes.", evidence: loss.slice(0, 4).map((l) => ({ ...quoteRef(q), value: `${l.label} : vendu ${euros(l.unitPriceCents)}, coûte ${euros(l.unitCostCents)}` })) });
    if (site.clientId && q.clientId !== site.clientId && !q.parentQuoteId) add("quote_client", q.id, { certainty: "certain", severity: 1, title: `Le devis ${q.number} n'est pas au nom du client du chantier`, explanation: `Le chantier est rattaché à ${f.client?.name ?? "un client"}, le devis à un autre client.`, proposal: "Corrigez le client du chantier ou rattachez le devis au bon chantier.", evidence: [quoteRef(q), siteLink] });
  }
  if (!accepted.length && ["in_progress", "delayed", "completed"].includes(site.status) && (f.expenses.length || f.clock.minutes > 0)) {
    const pending = f.quotes.find((q) => q.status === "sent" || q.status === "draft");
    add("no_quote", site.id, { certainty: "certain", severity: 1, title: "Des travaux avancent sans devis accepté", explanation: `Des heures ou des dépenses sont enregistrées sur ce chantier. ${pending ? `Le devis ${pending.number} est encore ${pending.status === "sent" ? "en attente de signature" : "en brouillon"}.` : "Aucun devis ne lui est rattaché."}`, proposal: pending ? "Faites signer le devis avant d'aller plus loin." : "Rattachez le devis signé à ce chantier, ou établissez-le.", evidence: [siteLink, ...(pending ? [{ ...quoteRef(pending), value: pending.status === "sent" ? "Envoyé, pas signé" : "Brouillon" }] : [])] });
  }

  // ----- Commandes : contre le devis, les livraisons et les factures fournisseur -----
  const groups = new Map<string, { quote: (typeof acceptedLines)[number]; sure: boolean; ordered: number; from: Set<string> }>();
  for (const { l, priceItemId } of f.orderLines) {
    const units = acceptedLines.filter((q) => q.quantity > 0 && sameUnit(q.unit, l.unit));
    const byItem = priceItemId ? units.find((q) => q.priceItemId === priceItemId) : undefined;
    const match = byItem ?? bestMatch(l.label, units, (q) => q.label, 0.75);
    if (!match) continue;
    const g = groups.get(match.id) ?? { quote: match, sure: true, ordered: 0, from: new Set<string>() };
    g.ordered += l.quantity;
    g.sure &&= !!byItem;
    g.from.add(l.purchaseOrderId);
    groups.set(match.id, g);
  }
  for (const g of groups.values()) {
    // Même article sur plusieurs lignes du devis : on compare les totaux.
    const total = acceptedLines.filter((l) => sameUnit(l.unit, g.quote.unit) && (l.id === g.quote.id || (l.priceItemId && l.priceItemId === g.quote.priceItemId))).reduce((s, l) => s + l.quantity, 0);
    const q = accepted.find((x) => x.id === g.quote.quoteId)!;
    const refs: FindingEvidence[] = [{ ...quoteRef(q), value: `${g.quote.label} : ${qty(total, g.quote.unit)}` }, ...[...g.from].slice(0, 3).map((id) => { const o = f.orders.find((x) => x.po.id === id)!; return { label: `Commande ${o.po.number}`, href: `/purchases/${id}`, value: f.orderLines.filter((x) => x.l.purchaseOrderId === id && alike(x.l.label, g.quote.label) > 0).map((x) => `${x.l.label} : ${qty(x.l.quantity, x.l.unit)}`).join(", ") }; })];
    const soft = g.sure ? "" : " Le rapprochement est fait d'après les intitulés : vérifiez qu'il s'agit du même article.";
    if (g.ordered > total * 1.15) add("order_over", g.quote.id, { certainty: g.sure ? "certain" : "suspicion", severity: g.ordered > total * 1.4 ? 1 : 2, title: `Commandé ${qty(g.ordered, g.quote.unit)} pour ${qty(total, g.quote.unit)} au devis`, explanation: `« ${g.quote.label} » : ${Math.round((g.ordered / total - 1) * 100)} % de plus que prévu, au-delà des pertes habituelles.${soft}`, proposal: "Vérifiez le métré et les pertes. Si le client a demandé plus, préparez un avenant ; sinon réduisez ou rendez le surplus.", evidence: refs });
    else if (g.ordered < total * 0.8 && site.progress >= 60) add("order_missing", g.quote.id, { certainty: "suspicion", severity: 3, title: `Commandé ${qty(g.ordered, g.quote.unit)} sur ${qty(total, g.quote.unit)} prévus`, explanation: `« ${g.quote.label} » : le chantier est à ${site.progress} % et il manque ${qty(total - g.ordered, g.quote.unit)} de commande. Le reste vient peut-être du stock.${soft}`, proposal: "Vérifiez le stock, et commandez le reste si besoin.", evidence: refs });
  }
  for (const { po, supplier } of f.orders) {
    const ref = { label: `Commande ${po.number}`, href: `/purchases/${po.id}` };
    const mine = f.orderLines.filter((x) => x.l.purchaseOrderId === po.id).map((x) => x.l);
    const short = mine.filter((l) => l.receivedQuantity < l.quantity - 0.001);
    if (po.status === "closed" && short.length) add("order_unfinished", po.id, { certainty: "certain", severity: 2, title: `Commande ${po.number} close sans tout recevoir`, explanation: `${supplier} n'a pas livré : ${cut(short.map((l) => `${l.label} (${qty(l.quantity - l.receivedQuantity, l.unit)})`).join(", "))}.`, proposal: "Vérifiez que ce matériel n'est plus nécessaire, sinon commandez-le ailleurs.", evidence: [{ ...ref, value: `${short.length} ligne(s) incomplète(s)` }] });
    const paid = f.expenses.filter((x) => x.e.purchaseOrderId === po.id);
    const sum = paid.reduce((s, x) => s + x.e.amountHtCents, 0);
    if (paid.length && po.totalHtCents > 0 && sum > po.totalHtCents * 1.03 + 100) add("order_paid", po.id, { certainty: "certain", severity: sum > po.totalHtCents * 1.5 ? 1 : 2, title: `Dépensé ${euros(sum)} pour une commande de ${euros(po.totalHtCents)}`, explanation: `Les dépenses rattachées à la commande ${po.number} dépassent son montant de ${euros(sum - po.totalHtCents)} HT.${paid.length > 1 ? ` Il y a ${paid.length} dépenses : l'une est peut-être la facture du fournisseur déjà comptée à la livraison.` : ""}`, proposal: "Comparez avec la facture du fournisseur et supprimez la dépense en double, ou demandez un avoir.", evidence: [{ ...ref, value: euros(po.totalHtCents) }, ...paid.slice(0, 4).map((x) => ({ label: `Dépense du ${dateFr(x.e.spentOn)}`, value: `${x.e.label} : ${euros(x.e.amountHtCents)}` }))] });
    if (!["delivered", "closed"].includes(po.status) && po.expectedDate) {
      if (site.endDate && po.expectedDate > site.endDate) add("order_after_end", po.id, { certainty: "certain", severity: 1, title: `Livraison prévue après la fin du chantier`, explanation: `La commande ${po.number} est attendue le ${dateFr(po.expectedDate)}, le chantier finit le ${dateFr(site.endDate)}.`, proposal: "Avancez la livraison, changez de fournisseur ou revoyez la date de fin.", evidence: [{ ...ref, value: `Livraison le ${dateFr(po.expectedDate)}` }, { ...siteLink, value: `Fin le ${dateFr(site.endDate)}` }] });
      else {
        const waiting = f.tasks.find((t) => !isDone(t) && t.startDate && t.startDate < po.expectedDate! && mine.some((l) => alike(l.label, t.title) >= 0.5));
        if (waiting) add("order_late_for_task", `${po.id}:${waiting.id}`, { certainty: "suspicion", severity: 2, title: `« ${waiting.title} » commence avant sa livraison`, explanation: `La tâche commence le ${dateFr(waiting.startDate)}, la commande ${po.number} qui semble la concerner arrive le ${dateFr(po.expectedDate)}.`, proposal: "Demandez une livraison plus tôt ou décalez la tâche.", evidence: [{ ...ref, value: cut(mine.map((l) => l.label).join(", "), 120) }, { label: `Tâche « ${waiting.title} »`, href: `/planning/tasks/${waiting.id}`, value: `Début le ${dateFr(waiting.startDate)}` }] });
      }
    }
  }

  // ----- Factures et dépenses -----
  const market = accepted.reduce((s, q) => s + q.totalHtCents, 0);
  const billed = f.invoices.reduce((s, i) => s + i.totalHtCents, 0);
  const billRefs = [...accepted.slice(0, 3).map((q) => ({ ...quoteRef(q), value: `${euros(q.totalHtCents)} HT` })), ...f.invoices.slice(0, 5).map((i) => ({ label: `${i.kind === "credit_note" ? "Avoir" : "Facture"} ${i.number}`, href: `/invoices/${i.id}`, value: `${euros(i.totalHtCents)} HT` }))];
  if (market > 0 && billed > market * 1.01 + 100) add("invoice_over", site.id, { certainty: "certain", severity: 1, title: `Facturé ${euros(billed - market)} HT de plus que le devis`, explanation: `Les devis et avenants acceptés font ${euros(market)} HT, les factures ${euros(billed)} HT.`, proposal: "Si le client a accepté des travaux en plus, faites signer un avenant. Sinon, établissez un avoir.", evidence: billRefs });
  if (site.status === "completed" && market > 0 && billed < market * 0.99 - 100 && (site.actualEndDate ?? site.endDate ?? now) < addDays(now, -14)) add("invoice_missing", site.id, { certainty: "certain", severity: 1, title: `Il reste ${euros(market - billed)} HT à facturer`, explanation: `Le chantier est terminé depuis plus de deux semaines et les factures ne couvrent pas les devis acceptés.`, proposal: "Établissez la facture finale.", evidence: billRefs });
  const seen = new Set<string>();
  for (const a of f.expenses) for (const b of f.expenses) {
    if (a.e.id >= b.e.id || seen.has(b.e.id) || a.e.amountHtCents < 2000 || a.e.amountHtCents !== b.e.amountHtCents || (a.e.supplierId ?? "") !== (b.e.supplierId ?? "")) continue;
    if (Math.abs(Date.parse(a.e.spentOn) - Date.parse(b.e.spentOn)) > 10 * 86_400_000 || (!a.e.supplierId && alike(a.e.label, b.e.label) < 0.6)) continue;
    seen.add(b.e.id);
    add("expense_duplicate", [a.e.id, b.e.id].sort().join(":"), { certainty: "suspicion", severity: 2, title: `Dépense de ${euros(a.e.amountHtCents)} peut-être saisie deux fois`, explanation: `Même montant${a.supplier ? `, même fournisseur (${a.supplier})` : ""}, à ${Math.round(Math.abs(Date.parse(a.e.spentOn) - Date.parse(b.e.spentOn)) / 86_400_000)} jour(s) d'écart.`, proposal: "Comparez avec les tickets ou les factures, et supprimez le doublon.", evidence: [a, b].map((x) => ({ label: `Dépense du ${dateFr(x.e.spentOn)}`, value: `${x.e.label} : ${euros(x.e.amountHtCents)}` })) });
  }

  // ----- Dates, tâches et avancement -----
  const past = f.tasks.filter((t) => !isDone(t) && t.dueDate && site.endDate && t.dueDate > site.endDate);
  if (past.length) add("task_after_end", site.id, { certainty: "certain", severity: 2, title: `${past.length > 1 ? `${past.length} tâches finissent` : "Une tâche finit"} après la fin du chantier`, explanation: `La fin du chantier est fixée au ${dateFr(site.endDate)}, la dernière tâche au ${dateFr(past.map((t) => t.dueDate!).sort().at(-1))}.`, proposal: "Resserrez le planning, ou prévenez le client d'une nouvelle date.", evidence: past.slice(0, 5).map((t) => ({ label: `Tâche « ${t.title} »`, href: `/planning/tasks/${t.id}`, value: `Fin le ${dateFr(t.dueDate)}` })) });
  for (const d of f.deps) {
    const t = f.tasks.find((x) => x.id === d.taskId), before = f.tasks.find((x) => x.id === d.dependsOnId);
    if (t && before && !isDone(before) && !isDone(t) && t.startDate && (before.dueDate ?? before.startDate) && t.startDate < (before.dueDate ?? before.startDate)!) add("task_order", `${t.id}:${before.id}`, { certainty: "certain", severity: 2, title: `« ${t.title} » commence trop tôt`, explanation: `Elle attend la fin de « ${before.title} », prévue le ${dateFr(before.dueDate ?? before.startDate)}, mais démarre le ${dateFr(t.startDate)}.`, proposal: "Recalculez le planning du chantier.", evidence: [t, before].map((x) => ({ label: `Tâche « ${x.title} »`, href: `/planning/tasks/${x.id}`, value: `${dateFr(x.startDate)} au ${dateFr(x.dueDate)}` })) });
  }
  const left = f.tasks.filter((t) => !isDone(t));
  if (site.status === "completed" && left.length) add("done_with_tasks", site.id, { certainty: "certain", severity: 2, title: `Chantier terminé avec ${left.length} tâche${left.length > 1 ? "s" : ""} ouverte${left.length > 1 ? "s" : ""}`, explanation: "Le chantier est marqué terminé, mais ces tâches ne le sont pas.", proposal: "Terminez ou annulez ces tâches, ou rouvrez le chantier.", evidence: left.slice(0, 5).map((t) => ({ label: `Tâche « ${t.title} »`, href: `/planning/tasks/${t.id}` })) });
  const blocks = f.events.filter((e) => e.kind === "blocker" && e.status === "open");
  if (site.status === "completed" && blocks.length) add("done_with_blocker", site.id, { certainty: "certain", severity: 2, title: "Chantier terminé avec un blocage encore ouvert", explanation: `Le journal signale toujours : ${cut(blocks.map((e) => e.title).join(", "))}.`, proposal: "Marquez le blocage résolu en notant la solution, ou rouvrez le chantier.", evidence: [siteLink] });
  if (site.status === "planned" && f.clock.minutes > 0) add("started_not_marked", site.id, { certainty: "certain", severity: 3, title: "Des heures sont pointées, le chantier n'est pas démarré", explanation: `Premier pointage le ${dateFr(f.clock.first)}, mais le chantier est encore « planifié ».`, proposal: "Passez le chantier « en cours », ou corrigez le chantier du pointage.", evidence: [siteLink] });
  const after = site.actualEndDate ?? (site.status === "completed" ? site.endDate : null);
  if (after && f.clock.last && f.clock.last > after) add("time_after_end", site.id, { certainty: "certain", severity: 2, title: "Des heures sont pointées après la fin du chantier", explanation: `Chantier fini le ${dateFr(after)}, dernier pointage le ${dateFr(f.clock.last)}.`, proposal: "Vérifiez le chantier choisi au pointage, ou la date de fin réelle.", evidence: [siteLink] });
  if (f.photo && f.photo.status !== "dismissed" && f.photo.createdAt.getTime() > Date.now() - 21 * 86_400_000 && site.progress - f.photo.percent >= 20) add("photo_vs_progress", f.photo.id, { certainty: "suspicion", severity: 2, title: `Les photos montrent ${f.photo.percent} %, le chantier affiche ${site.progress} %`, explanation: `D'après les photos analysées le ${dateFr(f.photo.createdAt)}, les travaux seraient moins avancés que déclaré. Les photos ne montrent peut-être pas tout. ${cut(f.photo.summary, 160)}`, proposal: "Faites le point sur place avant de facturer l'avancement.", evidence: [{ ...siteLink, value: `Avancement déclaré : ${site.progress} %` }, { label: "Photos du chantier", href: `/sites/${site.id}`, value: `Estimation : ${f.photo.percent} %` }] });
  return out;
}

// ---------- Travaux supplémentaires ----------

/** Quelqu'un demande ou signale quelque chose en plus. */
const EXTRA = /(en plus|en suppl[ée]ment|suppl[ée]mentaire|rajout|ajouter|ajoutez|tant qu['’ ]?(?:on|vous) y|hors devis|pas (?:au|dans le|sur le) devis|pas pr[ée]vu|peut[- ]on (?:aussi|[ée]galement)|pourriez[- ]vous (?:aussi|[ée]galement)|(?:voudr|aimer|souhait)\S* (?:aussi|[ée]galement|que vous|rajout|ajout|changer|modifier|remplacer|refaire))/i;
const CHANGE = /(finalement|au lieu d|à la place|chang(?:er|ez) (?:le|la|les|l['’])|modifi(?:er|ez)|remplacer)/i;
/** Un changement de date ou d'heure n'est pas un travail en plus. */
const WHEN = /(lundi|mardi|mercredi|jeudi|vendredi|samedi|dimanche|demain|rendez[- ]vous|\brdv\b|\d ?h\b|horaire|la date|décaler|decaler|reporter)/i;
const ABOUT_CLIENT = /(client|cliente|propri[ée]taire|m\. |mme |madame|monsieur|architecte|ma[iî]tre d['’]ouvrage)/i;

export type PriceRef = Pick<typeof priceItems.$inferSelect, "id" | "label" | "unit" | "salePriceCents" | "purchasePriceCents" | "estimatedMinutes">;

/** Coût et temps d'après la base de prix de l'entreprise. Quantité absente du texte : laissée à zéro, jamais inventée. */
export function estimateExtra(text: string, prices: PriceRef[], quoted: SiteFile["lines"] = []): ExtraEstimate | null {
  const found = quantitiesIn(text);
  const near = prices.map((p) => ({ p, s: alike(p.label, text) })).filter((x) => x.s >= 0.5).sort((a, b) => b.s - a.s || words(b.p.label).length - words(a.p.label).length)[0]?.p;
  const past = near ? null : quoted.map((l) => ({ l, s: alike(l.label, text) })).filter((x) => x.s >= 0.5 && x.l.unitPriceCents > 0).sort((a, b) => b.s - a.s)[0]?.l;
  if (!near && !past) return null;
  const unit = (near ?? past)!.unit;
  const label = (near ?? past)!.label;
  const q = found.find((x) => (x.unit === "u" ? ["u", "forfait", "ens"].includes(unit) && (!x.what || alike(x.what, `${label} ${text}`) > 0) : sameUnit(x.unit, unit)));
  const quantity = q?.quantity ?? (unit === "forfait" ? 1 : 0);
  const line: EstimateLine = { label, unit, quantity, unitPriceCents: near?.salePriceCents ?? past!.unitPriceCents, unitCostCents: (near ? near.purchasePriceCents : past!.unitCostCents) ?? null, priceItemId: near?.id ?? past!.priceItemId, minutes: near?.estimatedMinutes ?? null };
  const hours = line.minutes && quantity ? Math.round((line.minutes * quantity) / 6) / 10 : null;
  return { lines: [line], hours, basis: `Prix ${near ? "de votre base de prix" : "du devis de ce chantier"} pour « ${label} »${quantity ? `, quantité ${q ? "lue dans la demande" : "supposée"}` : ". La quantité n'est pas dite : à préciser"}.` };
}

/** Travaux qui semblent sortir du devis : toujours une suspicion, à confirmer avant tout avenant. */
export function checkExtraWork(f: SiteFile, prices: PriceRef[]): FindingDraft[] {
  const { site } = f;
  if (["archived", "draft"].includes(site.status)) return [];
  const out: FindingDraft[] = [];
  const accepted = f.quotes.filter((q) => q.status === "accepted");
  const signed = f.lines.filter((l) => accepted.some((q) => q.id === l.quoteId));
  const later = f.quotes.filter((q) => q.parentQuoteId && !["refused", "expired"].includes(q.status));
  const quoteText = accepted.map((q) => q.number).join(", ");
  const consider = (o: { rule: string; id: string; text: string; at: Date; title: string; origin: FindingEvidence; severity?: 2 | 3 }) => {
    // Un avenant plus récent en parle déjà : c'est traité.
    if (later.some((q) => q.createdAt > o.at && [q.title, ...f.lines.filter((l) => l.quoteId === q.id).map((l) => l.label)].some((t) => alike(t, o.text) >= 0.5))) return;
    const close = signed.map((l) => ({ l, s: alike(l.label, o.text) })).filter((x) => x.s >= 0.5).sort((a, b) => b.s - a.s)[0]?.l;
    const estimate = estimateExtra(o.text, prices, signed);
    out.push({
      kind: "extra_work", rule: o.rule, key: `${site.id}:${o.rule}:${o.id}`, certainty: "suspicion", severity: o.severity ?? 2,
      title: cut(o.title, 160),
      explanation: !accepted.length
        ? "Aucun devis accepté n'est rattaché à ce chantier : impossible de dire si c'est prévu. À vérifier avant de faire les travaux."
        : close
          ? `Le devis ${quoteText} contient une ligne proche (« ${close.label} », ${qty(close.quantity, close.unit)}). La demande peut dépasser cette quantité ou changer la prestation.`
          : `Aucune ligne du devis ${quoteText}${later.length ? " ni des avenants" : ""} ne ressemble à cette demande.`,
      proposal: "Confirmez avec le client, chiffrez, puis faites signer un avenant avant de commencer.",
      evidence: [o.origin, ...(close ? [{ ...quoteRef(accepted.find((q) => q.id === close.quoteId)!), value: `${close.label} : ${qty(close.quantity, close.unit)}` }] : [])],
      estimate,
    });
  };

  const linked = new Set(f.events.map((e) => e.source?.id).filter(Boolean));
  for (const e of f.events) {
    const text = `${e.title}. ${e.body ?? ""}`;
    if (e.kind === "change_request" ? e.status !== "open" : !["report", "note"].includes(e.kind) || !EXTRA.test(text)) continue;
    consider({ rule: e.kind === "change_request" ? "extra_request" : "extra_report", id: e.id, text, at: e.createdAt, title: e.title, origin: { label: `${e.kind === "change_request" ? "Demande du client" : "Compte rendu"} du ${dateFr(e.createdAt)}`, href: `/sites/${site.id}`, value: cut(e.body || e.title) } });
  }
  for (const m of f.messages) {
    if (linked.has(m.id) || m.body.length < 12) continue;
    const fromClient = m.role === "client";
    const strong = EXTRA.test(m.body), change = CHANGE.test(m.body);
    if (!(strong || (change && fromClient)) || (WHEN.test(m.body) && !strong)) continue;
    if (!fromClient && !ABOUT_CLIENT.test(m.body) && !/(hors devis|pas (?:au|dans le|sur le) devis|suppl[ée]mentaire)/i.test(m.body)) continue;
    consider({ rule: "extra_message", id: m.id, text: m.body, at: m.createdAt, title: `${fromClient ? "Demande du client" : "Signalé par l'équipe"} : ${cut(m.body, 90)}`, origin: { label: `Message du ${dateFr(m.createdAt)}`, href: `/messages/${m.channelId}#${m.id}`, value: cut(m.body) } });
  }
  for (const m of f.mails) {
    const text = `${m.subject ?? ""} ${m.body}`;
    const strong = EXTRA.test(text);
    if (!strong && (!CHANGE.test(text) || WHEN.test(text))) continue;
    consider({ rule: "extra_mail", id: m.id, text, at: m.at, title: `Demande du client : ${m.subject || cut(m.body, 90)}`, origin: { label: `${{ email: "Email", whatsapp: "WhatsApp", sms: "SMS", call: "Appel" }[m.channel] ?? "Message"} du ${dateFr(m.at)}`, href: `/inbox?m=${m.id}`, value: cut(m.body) } });
  }
  for (const d of f.docs) if (d.kind === "photo" && d.description && EXTRA.test(d.description)) consider({ rule: "extra_photo", id: d.id, text: d.description, at: d.createdAt, title: `Photo : ${cut(d.description, 90)}`, origin: { label: `Photo « ${d.name} »`, href: `/documents/${d.id}`, value: cut(d.description) } });

  if (accepted.length) {
    const signedAt = accepted.map((q) => q.acceptedAt ?? q.createdAt).sort((a, b) => a.getTime() - b.getTime())[0];
    // Tâche ajoutée après la signature et dont le nom ne correspond à rien dans le devis.
    const scope = [...signed.flatMap((l) => [l.label, l.section ?? ""]), ...accepted.map((q) => q.title)].filter(Boolean);
    const repairs = /(reprise|r[ée]paration|nettoyage|r[ée]union|visite|r[ée]ception|installation (?:de|du) chantier|repli|s[ée]curit[ée]|livraison|commande|relev[ée]|protection)/i;
    // Seulement si l'entreprise nomme ses tâches comme son devis, et une fois les travaux lancés : sinon tout le planning ressortirait.
    const named = f.tasks.some((t) => scope.some((s) => alike(s, t.title) >= 0.5));
    const began = site.actualStartDate ?? site.startDate;
    if (named && began && !["completed", "archived", "cancelled"].includes(site.status)) for (const t of f.tasks) if (t.createdAt > new Date(`${began}T00:00:00Z`) && t.createdAt.getTime() > signedAt.getTime() + 86_400_000 && !t.parentId && !repairs.test(t.title) && words(t.title).length && !scope.some((s) => alike(s, t.title) >= 0.5)) consider({ rule: "extra_task", id: t.id, text: `${t.title}. ${t.description ?? ""}`, at: t.createdAt, title: `Tâche hors devis : ${t.title}`, severity: 3, origin: { label: `Tâche « ${t.title} »`, href: `/planning/tasks/${t.id}`, value: `Ajoutée le ${dateFr(t.createdAt)}, après la signature du ${dateFr(signedAt)}` } });
    // Plan remplacé après la signature : le devis repose sur l'ancien.
    for (const d of f.docs) if (d.kind === "plan" && !d.replacedAt && d.versionNo > 1 && d.createdAt > signedAt && !later.some((q) => q.createdAt > d.createdAt))
      out.push({ kind: "extra_work", rule: "extra_plan", key: `${site.id}:extra_plan:${d.id}`, certainty: "suspicion", severity: 2, title: `Plan modifié après la signature : ${d.name}`, explanation: `La version ${d.versionNo} date du ${dateFr(d.createdAt)}, le devis ${quoteText} a été accepté le ${dateFr(signedAt)}. Les travaux ajoutés par le nouveau plan ne sont pas chiffrés.`, proposal: "Comparez les deux versions, puis chiffrez les différences dans un avenant.", evidence: [{ label: d.name, href: `/documents/${d.id}`, value: `Version ${d.versionNo}, ${parisDay(d.createdAt).split("-").reverse().join("/")}` }, ...accepted.slice(0, 2).map((q) => ({ ...quoteRef(q), value: `Accepté le ${dateFr(q.acceptedAt)}` }))], estimate: null });
  }
  return out;
}

export const priceRefs = (tx: Tx, companyId: string) =>
  tx.select({ id: priceItems.id, label: priceItems.label, unit: priceItems.unit, salePriceCents: priceItems.salePriceCents, purchasePriceCents: priceItems.purchasePriceCents, estimatedMinutes: priceItems.estimatedMinutes }).from(priceItems).where(and(eq(priceItems.companyId, companyId), eq(priceItems.active, 1))).limit(2000);
