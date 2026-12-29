/** Entreprise de démonstration « Durand Rénovation » : uniquement des données inventées. Sert à la démo et aux comptes des testeurs. */
import "server-only";
import { and, eq, isNull } from "drizzle-orm";
import { db, withSystem, withTenant } from "../db";
import { priceItems, clients, companies, inboxMessages, invoices, memberships, messages, plans, purchaseOrders, quotes, sites, suppliers, subscriptions, tasks, timeEntries, workers, connectDevices, connectReadings, stockItems } from "../db/schema";
import { signup } from "../services/accounts";
import { loadCtx } from "../permissions";
import { createClient } from "../services/clients";
import { saveTakeoff } from "../services/takeoffs";
import { saveLesson } from "../services/memory-bank";
import { addSiteEvent, createSite, assignWorkers } from "../services/sites";
import { createWorker, createAbsence } from "../services/workers";
import { createTask, setTaskStatus } from "../services/tasks";
import { upsertPriceItem, createQuote, createInvoice, recordPayment, setQuoteStatus } from "../services/billing";
import { nextNumber } from "../services/_base";
import { createExpense } from "../services/finance";
import { upsertSupplier, upsertStockItem, createPurchaseOrder } from "../services/stock";
import { addSupplierOffer } from "../services/supplier-prices";
import { compareForNeed } from "../services/sourcing";
import { declareSurplus, recordWaste } from "../services/materials";
import { saveEquipment, saveHandover } from "../services/handover";
import { addDisputeItems, addDisputeNote, createDispute, getDispute } from "../services/disputes";
import { createDefect, saveZone } from "../services/quality";
import { declareProgress, saveMaterial, zoneChoices, zonesFromDrawing } from "../services/twin";
import { addBuildingEvent, passportForSite, saveBuilding, saveBuildingEquipment } from "../services/passport";
import { saveDrawing } from "../services/drawings";
import { EXAMPLE_HOUSE } from "@/lib/drawing";
import { refurnish } from "@/lib/furniture";
import { recordTime } from "../services/time";
import { ensureSiteChannel, postMessage } from "../services/messaging";

const d = (offset: number) => new Date(Date.now() + offset * 86400000).toISOString().slice(0, 10);

/** Crée l'entreprise, son patron et ses données de base. Les compléments viennent de completeDemo. */
export async function createDemo({ email, password, plan }: { email: string; password: string; plan: string }) {
  const { user, company } = await signup({ name: "Marc Durand", email, password, companyName: "Durand Rénovation" }, { unlimited: true });
  const ctx = await loadCtx(user.id, company.id);
  const [pro] = await db.select({ id: plans.id }).from(plans).where(eq(plans.code, plan));
  if (pro) {
    await db.update(companies).set({ planId: pro.id }).where(eq(companies.id, company.id));
    await withSystem((tx) => tx.insert(subscriptions).values({ companyId: company.id, planId: pro.id, status: "trialing", currentPeriodEnd: new Date(Date.now() + 30 * 86400000) }));
  }

  const paul = await createWorker(ctx, { firstName: "Paul", lastName: "Martin", jobTitle: "Carreleur", trade: "carrelage", skills: ["carrelage", "faïence"], hourlyCostCents: 3200 });
  const karim = await createWorker(ctx, { firstName: "Karim", lastName: "Benali", jobTitle: "Plombier", trade: "plomberie", skills: ["plomberie", "sanitaire"], hourlyCostCents: 3400 });
  const lucas = await createWorker(ctx, { firstName: "Lucas", lastName: "Petit", jobTitle: "Maçon", trade: "maçonnerie", skills: ["maçonnerie", "placo"], hourlyCostCents: 3000 });
  await createWorker(ctx, { kind: "subcontractor", firstName: "Sophie", lastName: "Leroy", companyName: "Leroy Électricité", trade: "électricité", skills: ["électricité"] });

  const prices = [
    { kind: "labor", label: "Main-d'œuvre carreleur", unit: "h", salePriceCents: 5500, purchasePriceCents: 3200, category: "Carrelage" },
    { kind: "material", label: "Carrelage grès cérame 60x60", unit: "m²", salePriceCents: 4500, purchasePriceCents: 2400, category: "Carrelage" },
    { kind: "work", label: "Pose de faïence murale", unit: "m²", salePriceCents: 6000, purchasePriceCents: 2500, category: "Carrelage", estimatedMinutes: 60 },
    { kind: "work", label: "Dépose sanitaires existants", unit: "forfait", salePriceCents: 35000, purchasePriceCents: 12000, category: "Plomberie", vatRate: 10 },
    { kind: "work", label: "Fourniture et pose receveur de douche extra-plat", unit: "u", salePriceCents: 89000, purchasePriceCents: 42000, category: "Plomberie", vatRate: 10 },
    { kind: "work", label: "Création cloison placo hydrofuge", unit: "m²", salePriceCents: 5800, purchasePriceCents: 2200, category: "Plâtrerie", vatRate: 10 },
  ] as const;
  for (const p of prices) await upsertPriceItem(ctx, { ...p });

  const bernard = await createClient(ctx, { name: "Jean Bernard", email: "jean.bernard@example.com", phone: "06 12 34 56 78", address: "24 rue des Acacias", city: "Boulogne-Billancourt", postalCode: "92100" });
  const dupont = await createClient(ctx, { kind: "company", name: "SCI Les Tilleuls", contactName: "Claire Dupont", email: "contact@tilleuls.example", city: "Issy-les-Moulineaux" });

  const s1 = await createSite(ctx, { clientId: dupont.id, name: "Réfection hall d'entrée", workType: "Rénovation", status: "in_progress", address: "8 avenue Victor Cresson", city: "Issy-les-Moulineaux", postalCode: "92130", startDate: d(-10), endDate: d(12), budgetCents: 1800000 });
  await assignWorkers(ctx, s1.id, { workerIds: [paul.id, lucas.id], role: "ouvrier" });
  await createTask(ctx, { siteId: s1.id, title: "Dépose ancien carrelage", startDate: d(-10), dueDate: d(-6), assigneeIds: [lucas.id], estimatedHours: 16 });
  await createTask(ctx, { siteId: s1.id, title: "Pose carrelage hall", startDate: d(-2), dueDate: d(5), assigneeIds: [paul.id], estimatedHours: 40, priority: 1 });
  await createTask(ctx, { siteId: s1.id, title: "Joints et nettoyage", startDate: d(6), dueDate: d(8), assigneeIds: [paul.id], estimatedHours: 8 });
  await createExpense(ctx, { siteId: s1.id, label: "Carrelage 60x60 (45 m²)", amountHtCents: 108000, vatCents: 21600, category: "material" });

  const s2 = await createSite(ctx, { clientId: bernard.id, name: "Rénovation salle de bains Bernard", workType: "Salle de bains", status: "planned", address: "24 rue des Acacias", city: "Boulogne-Billancourt", postalCode: "92100", startDate: d(5), endDate: d(20) });
  await assignWorkers(ctx, s2.id, { workerIds: [karim.id], role: "plombier" });
  await createTask(ctx, { siteId: s2.id, title: "Dépose sanitaires", startDate: d(5), dueDate: d(6), assigneeIds: [karim.id] });

  await createQuote(ctx, {
    clientId: bernard.id,
    siteId: s2.id,
    title: "Rénovation complète salle de bains",
    lines: [
      { label: "Dépose sanitaires existants", unit: "forfait", quantity: 1, unitPriceCents: 35000, unitCostCents: 12000, vatRate: 10 },
      { label: "Fourniture et pose receveur de douche extra-plat", unit: "u", quantity: 1, unitPriceCents: 89000, unitCostCents: 42000, vatRate: 10 },
      { label: "Pose de faïence murale", unit: "m²", quantity: 18, unitPriceCents: 6000, unitCostCents: 2500, vatRate: 10 },
    ],
  });
  await createAbsence(ctx, { workerId: paul.id, type: "leave", startDate: d(1), endDate: d(1), reason: "Rendez-vous personnel" });
  // Stock, achats, pointage, messagerie
  const pointP = await upsertSupplier(ctx, { name: "Point P Lyon 7", email: "agence@example.com", deliveryDays: 2, preferred: true });
  const colle = await upsertStockItem(ctx, { name: "Colle carrelage C2 (sac 25 kg)", unit: "sac", minQuantity: 10, unitCostCents: 1890, supplierId: pointP.id, location: "Dépôt, allée A", quantity: 6 });
  await upsertStockItem(ctx, { kind: "equipment", name: "Carrelette électrique 900 mm", unitCostCents: 0 });
  await createPurchaseOrder(ctx, { supplierId: pointP.id, siteId: s2.id, expectedDate: d(3), lines: [{ stockItemId: colle.id, label: "Colle carrelage C2 25 kg", unit: "sac", quantity: 20, unitPriceCents: 1890 }] });
  await recordTime(ctx, { workerId: paul.id, siteId: s1.id, date: d(-1), start: "08:00", end: "17:00", breakMinutes: 60, note: "Préparation des murs" });
  await recordTime(ctx, { workerId: karim.id, siteId: s1.id, date: d(-1), start: "07:30", end: "16:30", breakMinutes: 60 });
  const team = await ensureSiteChannel(ctx, s1.id, "site");
  await postMessage(ctx, { channelId: team.id, body: "Livraison du placo prévue demain 8 h, quelqu'un sur place pour réceptionner ?" });

  return user.id;
}

/** Compléments idempotents, aussi ajoutés à une démo existante. Seule l'activité est indispensable. */
/** Identité et mentions fictives (numéros à zéro : aucune vraie société), sans quoi aucune facture ne peut être émise. */
export async function fillDemoLegal(companyId: string) {
  await withSystem(async (tx) => {
    const [c] = await tx.select().from(companies).where(eq(companies.id, companyId));
    if (!c || c.siret) return;
    await tx.update(companies).set({
      siret: "00000000000000", vatNumber: "FR00000000000", address: c.address ?? "1 rue de l'Exemple, 92100 Boulogne-Billancourt",
      settings: { ...c.settings, legal: { legalForm: "SARL", capital: "10 000 €", rcs: "RCS fictif", insurer: "Assureur fictif", insurancePolicy: "000000", insuranceCoverage: "France métropolitaine", mediator: "Médiateur fictif, 1 rue de l'Exemple, 75000 Paris", wasteSite: "Déchetterie fictive, 2 rue de l'Exemple, 92100 Boulogne-Billancourt", wasteMethod: "triés sur place, emportés par nos soins", ...c.settings.legal } },
    }).where(eq(companies.id, companyId));
    await tx.update(clients).set({ address: "3 place de l'Exemple" }).where(and(eq(clients.companyId, companyId), eq(clients.name, "SCI Les Tilleuls"), isNull(clients.address)));
  });
}

export async function completeDemo(userId: string) {
  const [owner] = await db.select({ id: memberships.companyId }).from(memberships).where(and(eq(memberships.userId, userId), eq(memberships.role, "owner")));
  if (owner) await fillDemoLegal(owner.id);
  await seedDemoActivity(userId);
  await seedDemoHistory(userId).catch((e) => console.error("Historique de démonstration incomplet :", e)); // jamais bloquant pour une mise en ligne
  await seedDemoConnect(userId);
  await seedDemoFollowup(userId).catch((e) => console.error("Suivi de démonstration incomplet :", e));
  await seedDemoTwin(userId).catch((e) => console.error("Jumeau de démonstration incomplet :", e));
}

/**
 * Activité de démonstration (idempotente, aussi ajoutée à une démo existante) : six mois de factures,
 * paiements et dépenses pour les graphiques, et quelques messages dans la boîte de réception.
 */
async function seedDemoActivity(userId: string) {
  const [m] = await db.select().from(memberships).where(and(eq(memberships.userId, userId), eq(memberships.role, "owner")));
  if (!m) return;
  const ctx = await loadCtx(userId, m.companyId);
  const [already] = await withTenant(ctx.companyId, (tx) => tx.select({ id: inboxMessages.id }).from(inboxMessages).limit(1));
  if (already) return;
  const cl = await withTenant(ctx.companyId, (tx) => tx.select().from(clients).limit(5));
  const bernard = cl.find((c) => c.name === "Jean Bernard") ?? cl[0];
  const tilleuls = cl.find((c) => c.name !== bernard?.name) ?? bernard;
  if (!bernard) return;
  const ymd = (monthsAgo: number, day: number) => {
    const n = new Date();
    return new Date(Date.UTC(n.getFullYear(), n.getMonth() - monthsAgo, day)).toISOString().slice(0, 10);
  };
  const plan = [
    { ago: 5, ht: 1240000, paid: true },
    { ago: 4, ht: 1580000, paid: true },
    { ago: 3, ht: 1320000, paid: true },
    { ago: 2, ht: 1910000, paid: true },
    { ago: 1, ht: 2150000, paid: false },
    { ago: 0, ht: 1460000, paid: false },
  ];
  for (const [k, p] of plan.entries()) {
    const client = k % 2 ? tilleuls : bernard;
    const inv = await createInvoice(ctx, { clientId: client.id, siteId: null, title: `Travaux ${["carrelage", "plomberie", "peinture", "placo", "salle de bains", "hall"][k]}`, lines: [{ label: "Travaux selon devis", unit: "forfait", quantity: 1, unitPriceCents: p.ht, vatRate: 10 }] });
    // Émission datée dans le passé (démo) : faite sur le brouillon, en une fois, comme le ferait l'émission réelle.
    const issue = ymd(p.ago, p.ago === 0 ? 2 : 8);
    const due = ymd(p.ago, p.ago === 0 ? 30 : 28);
    await withTenant(ctx.companyId, async (tx) => {
      const number = await nextNumber(tx, ctx.companyId, "invoice", ctx.settings.invoicePrefix ?? "FA");
      await tx.update(invoices).set({ number, status: "issued", issueDate: issue, dueDate: due, issuedAt: new Date(`${issue}T09:00:00Z`) }).where(eq(invoices.id, inv.id));
    });
    if (p.paid) await recordPayment(ctx, inv.id, { amountCents: Math.round(p.ht * 1.1), paidOn: ymd(p.ago - 1 < 0 ? 0 : p.ago - 1, 5), method: "virement" });
    await createExpense(ctx, { siteId: null, label: `Matériaux et fournitures (${["janv", "févr", "mars", "avr", "mai", "juin"][k]})`, amountHtCents: Math.round(p.ht * (0.32 + (k % 3) * 0.06)), vatCents: Math.round(p.ht * 0.07), category: "material", spentOn: ymd(p.ago, 12) });
  }
  const now = Date.now();
  await withTenant(ctx.companyId, (tx) =>
    tx.insert(inboxMessages).values([
      { companyId: ctx.companyId, channel: "whatsapp", externalId: "demo-wa-1", threadKey: "wa:demo1", fromAddr: "+33612345678", fromName: "Jean Bernard", clientId: bernard.id, body: "Bonjour, est-ce que l'équipe peut passer jeudi plutôt que mercredi pour la salle de bains ? Merci", receivedAt: new Date(now - 25 * 60_000), meta: { demo: true } },
      { companyId: ctx.companyId, channel: "email", externalId: "demo-mail-1", threadKey: "demo-mail-1", fromAddr: "contact@tilleuls.example", fromName: "Claire Dupont", clientId: tilleuls.id, subject: "Hall d'entrée : choix des plinthes", body: "Bonjour Monsieur Durand,\n\nLe conseil syndical préfère des plinthes assorties au carrelage. Pouvez-vous nous envoyer un avenant au devis ?\n\nCordialement,\nClaire Dupont", receivedAt: new Date(now - 3 * 3600_000), meta: { demo: true } },
      { companyId: ctx.companyId, channel: "call", externalId: "demo-call-1", threadKey: "tel:+33698765432", fromAddr: "+33698765432", fromName: null, subject: "Appel entrant", body: "Bonjour, Mme Lefèvre, j'ai une fuite sous l'évier de ma cuisine à Boulogne, 12 rue Gallieni.\nC'est assez urgent, l'eau coule un peu.\nRappelez-moi ce soir après 18 h.", receivedAt: new Date(now - 50 * 60_000), meta: { demo: true, turns: [{ role: "agent", text: "Bonjour, vous êtes bien chez Durand Rénovation. Je prends votre message : votre nom et l'objet de votre appel ?" }, { role: "caller", text: "Bonjour, Mme Lefèvre, j'ai une fuite sous l'évier de ma cuisine à Boulogne, 12 rue Gallieni." }, { role: "agent", text: "Merci Madame Lefèvre. Est-ce urgent, et quand peut-on vous rappeler ?" }, { role: "caller", text: "C'est assez urgent, l'eau coule un peu." }, { role: "caller", text: "Rappelez-moi ce soir après 18 h." }, { role: "agent", text: "C'est noté, votre message est transmis. Au revoir." }] } },
      { companyId: ctx.companyId, channel: "sms", externalId: "demo-sms-1", threadKey: "tel:+33611223344", fromAddr: "+33611223344", fromName: null, body: "Livraison Point P décalée à 10h demain, merci de prévenir le chantier.", status: "read", receivedAt: new Date(now - 26 * 3600_000), meta: { demo: true } },
    ]),
  );
  console.log("Activité de démonstration ajoutée.");
}

/**
 * Chantiers déjà finis et chantier en cours avec des écarts (idempotent) : de quoi montrer la mémoire,
 * le simulateur avant signature, le prévu contre réel et le contrôle.
 */
async function seedDemoHistory(userId: string) {
  const [m] = await db.select().from(memberships).where(and(eq(memberships.userId, userId), eq(memberships.role, "owner")));
  if (!m) return;
  const ctx = await loadCtx(userId, m.companyId);
  const inTenant = <T,>(fn: Parameters<typeof withTenant<T>>[1]) => withTenant(ctx.companyId, fn);
  const [done] = await inTenant((tx) => tx.select({ id: sites.id }).from(sites).where(eq(sites.name, "Salle de bains Moreau")));
  if (done) return;
  const team = await inTenant((tx) => tx.select().from(workers).where(eq(workers.kind, "employee")));
  const [supplier] = await inTenant((tx) => tx.select().from(suppliers).limit(1));
  const [client] = await inTenant((tx) => tx.select().from(clients).limit(1));
  if (!team.length || !supplier || !client) return;
  const weekday = (offset: number) => ![0, 6].includes(new Date(`${d(offset)}T12:00:00Z`).getUTCDay());

  // [nom, métier, début, durée prévue et réelle en jours, heures prévues, vente, coût prévu, dépenses, livraison en retard]
  const past = [
    ["Salle de bains Moreau", "Salle de bains", -290, 14, 18, 95, 980000, 640000, 330000, true],
    ["Salle de bains Garnier", "Salle de bains", -230, 14, 15, 90, 890000, 590000, 285000, false],
    ["Salle de bains Lopez", "Salle de bains", -170, 16, 21, 100, 1080000, 700000, 395000, true],
    ["Cuisine Fontaine", "Cuisine", -120, 10, 11, 60, 760000, 520000, 310000, false],
    ["Salle de bains Petitjean", "Salle de bains", -75, 14, 16, 92, 940000, 610000, 318000, false],
  ] as const;
  for (const [name, workType, start, planned, real, hours, sale, cost, spent, late] of past) {
    const s = await createSite(ctx, { clientId: client.id, name, workType, status: "in_progress", startDate: d(start), endDate: d(start + planned) });
    const crew = team.filter((w) => w.hourlyCostCents).slice(0, 2);
    for (const [k, title] of ["Dépose", "Réseaux et supports", "Pose et finitions"].entries()) await createTask(ctx, { siteId: s.id, title, startDate: d(start + k * 4), dueDate: d(start + k * 4 + 4), estimatedHours: Math.round(hours / 3) });
    const q = await createQuote(ctx, { clientId: client.id, siteId: s.id, title: name, lines: [
      { label: "Dépose et évacuation", unit: "forfait", quantity: 1, unitPriceCents: Math.round(sale * 0.15), unitCostCents: Math.round(cost * 0.15), vatRate: 10 },
      { label: "Fournitures et pose", unit: "forfait", quantity: 1, unitPriceCents: Math.round(sale * 0.85), unitCostCents: Math.round(cost * 0.85), vatRate: 10 },
    ] });
    const po = await createPurchaseOrder(ctx, { supplierId: supplier.id, siteId: s.id, expectedDate: d(start + 3), lines: [{ label: "Fournitures", unit: "forfait", quantity: 1, unitPriceCents: Math.round(spent * 0.7) }] });
    await createExpense(ctx, { siteId: s.id, label: "Fournitures", amountHtCents: spent, vatCents: Math.round(spent * 0.2), category: "material", spentOn: d(start + 5) });
    const days = Array.from({ length: real + 1 }, (_, k) => start + k).filter(weekday);
    // Dates passées posées en une fois, comme l'historique d'une entreprise qui utilise l'app depuis un an.
    await inTenant(async (tx) => {
      await tx.update(quotes).set({ status: "accepted", issueDate: d(start - 20), acceptedAt: new Date(`${d(start - 10)}T10:00:00Z`) }).where(eq(quotes.id, q.id));
      await tx.update(tasks).set({ status: "done" }).where(eq(tasks.siteId, s.id));
      await tx.update(purchaseOrders).set({ status: "delivered", deliveredAt: new Date(`${d(start + (late ? 8 : 3))}T09:00:00Z`) }).where(eq(purchaseOrders.id, po.id));
      await tx.insert(timeEntries).values(days.flatMap((k) => crew.map((w) => ({ companyId: ctx.companyId, workerId: w.id, siteId: s.id, startedAt: new Date(`${d(k)}T07:00:00Z`), endedAt: new Date(`${d(k)}T11:30:00Z`), breakMinutes: 0, status: "validated", hourlyCostCents: w.hourlyCostCents }))));
      await tx.update(sites).set({ status: "completed", progress: 100, actualStartDate: d(start), actualEndDate: d(start + real) }).where(eq(sites.id, s.id));
    });
    const inv = await createInvoice(ctx, { clientId: client.id, siteId: s.id, quoteId: q.id, title: name, lines: [{ label: "Travaux selon devis", unit: "forfait", quantity: 1, unitPriceCents: sale, vatRate: 10 }] });
    const issue = d(start + real + 3);
    await inTenant(async (tx) => {
      const number = await nextNumber(tx, ctx.companyId, "invoice", ctx.settings.invoicePrefix ?? "FA");
      await tx.update(invoices).set({ number, status: "issued", issueDate: issue, dueDate: d(start + real + 33), issuedAt: new Date(`${issue}T09:00:00Z`) }).where(eq(invoices.id, inv.id));
    });
    await recordPayment(ctx, inv.id, { amountCents: Math.round(sale * 1.1), paidOn: d(start + real + 30), method: "virement" });
    if (name === "Salle de bains Moreau") await saveLesson(ctx, { siteId: s.id, kind: "problem", title: "Fuite au raccord du receveur de douche", problem: "Le raccord fuyait après la pose du carrelage : il a fallu ouvrir la cloison.", solution: "Mettre en eau 24 h et prendre une photo du raccord avant de fermer la cloison.", workType });
    if (name === "Salle de bains Lopez") await saveLesson(ctx, { siteId: s.id, kind: "supplier", title: "Receveurs extra-plats : commander trois semaines avant", problem: "Le receveur est arrivé cinq jours en retard, l'équipe a attendu.", solution: "Commander dès la signature et ne démarrer la dépose qu'une fois le receveur au dépôt.", workType });
  }

  // Chantier en cours : un métré qui ne dit pas la même chose que le devis, une livraison en retard, une demande du client.
  const [hall] = await inTenant((tx) => tx.select().from(sites).where(eq(sites.name, "Réfection hall d'entrée")));
  if (hall?.clientId) {
    const q = await createQuote(ctx, { clientId: hall.clientId, siteId: hall.id, title: "Réfection du hall d'entrée", lines: [
      { section: "Sol du hall", label: "Pose carrelage grès cérame 60x60", unit: "m²", quantity: 38, unitPriceCents: 9500, unitCostCents: 5200, vatRate: 10 },
      { section: "Préparation", label: "Dépose ancien carrelage", unit: "m²", quantity: 45, unitPriceCents: 2800, unitCostCents: 1500, vatRate: 10 },
      { section: "Finitions", label: "Joints et nettoyage", unit: "forfait", quantity: 1, unitPriceCents: 85000, unitCostCents: 42000, vatRate: 10 },
    ] });
    const t = await saveTakeoff(ctx, { name: "Hall d'entrée", siteId: hall.id, items: [{ id: "sol-hall", kind: "floor", label: "Sol du hall", values: { length: 9, width: 5 } }] });
    const { takeoffs } = await import("../db/schema");
    await inTenant((tx) => tx.update(takeoffs).set({ quoteId: q.id }).where(eq(takeoffs.id, t.id)));
    await setQuoteStatus(ctx, q.id, "sent");
    await setQuoteStatus(ctx, q.id, "accepted");
    const po = await createPurchaseOrder(ctx, { supplierId: supplier.id, siteId: hall.id, expectedDate: d(1), lines: [{ label: "Carrelage grès cérame 60x60", unit: "m²", quantity: 45, unitPriceCents: 2400 }] });
    await inTenant((tx) => tx.update(purchaseOrders).set({ status: "ordered", expectedDate: d(-2) }).where(eq(purchaseOrders.id, po.id)));
    await addSiteEvent(ctx, hall.id, { kind: "change_request", title: "Ajouter des plinthes assorties et repeindre la porte d'entrée", body: "Demande de Claire Dupont lors de la visite. 32 ml de plinthes, une porte à repeindre des deux côtés." });
  }
  console.log("Historique de démonstration ajouté.");
}

/** Appareils connectés de démonstration (idempotent) : un capteur et son historique, un traceur sur un matériel, un télémètre, un casque. */
async function seedDemoConnect(userId: string) {
  const [m] = await db.select().from(memberships).where(and(eq(memberships.userId, userId), eq(memberships.role, "owner")));
  if (!m) return;
  const companyId = m.companyId;
  await withTenant(companyId, async (tx) => {
    if ((await tx.select({ id: connectDevices.id }).from(connectDevices).limit(1)).length) return;
    const [site] = await tx.select().from(sites).where(and(isNull(sites.deletedAt), eq(sites.status, "in_progress"))).limit(1);
    const [tool] = await tx.select().from(stockItems).where(and(eq(stockItems.kind, "equipment"), isNull(stockItems.deletedAt))).limit(1);
    if (!site) return;
    const now = Date.now();
    const base = { companyId, siteId: site.id, createdBy: userId };
    const [hub] = await tx.insert(connectDevices).values({ ...base, name: "Passerelle du chantier", category: "hub", productKey: "milesight-ug65", tokenHash: `demo-${companyId}`, lastSeenAt: new Date(now) }).returning();
    const last = { temperature: 11.4, humidity: 71 };
    const [sensor] = await tx.insert(connectDevices).values({ ...base, name: "Capteur sous-sol", category: "sensor", productKey: "milesight-em300-th", hubId: hub.id, externalId: "24E124136B000001", rules: [{ metric: "temperature", min: 5, max: 33 }, { metric: "humidity", max: 85 }], lastValues: last, battery: 88, lastSeenAt: new Date(now) }).returning();
    await tx.insert(connectDevices).values([
      { ...base, name: tool ? `Traceur ${tool.name}` : "Traceur GPS", category: "tracker", productKey: "milesight-at101", hubId: hub.id, externalId: "24E124136B000002", siteId: tool?.currentSiteId ?? site.id, stockItemId: tool?.id ?? null, options: { informed: true, hours: { from: 7, to: 18 } }, battery: 64, lastSeenAt: new Date(now), latitude: site.latitude, longitude: site.longitude, positionAt: new Date(now) },
      { ...base, siteId: null, name: "Télémètre de l'équipe", category: "measure", productKey: "leica-disto-x3" },
      { ...base, siteId: null, name: "Casque du chef", category: "voice", productKey: "peltor-ws-alert-xpv" },
    ]);
    await tx.insert(connectReadings).values([
      ...Array.from({ length: 48 }, (_, i) => {
        const at = new Date(now - (47 - i) * 3_600_000), wave = Math.sin(((at.getUTCHours() - 8) / 24) * 2 * Math.PI);
        return { companyId, deviceId: sensor.id, siteId: site.id, kind: "data", at, values: i === 47 ? last : { temperature: Math.round((10.5 + wave * 2.4) * 10) / 10, humidity: Math.round(74 - wave * 6) } };
      }),
      ...[["Séjour, longueur", 5.482], ["Séjour, largeur", 3.916], ["Hauteur sous plafond", 2.507]].map(([label, distance], i) => ({ companyId, siteId: site.id, kind: "measure", at: new Date(now - (3 - i) * 60_000), label: label as string, values: { distance: distance as number }, createdBy: userId })),
    ]);
    console.log("Appareils connectés de démonstration ajoutés.");
  });
}

/** Qualité, fournisseurs, matériaux, fin de chantier et litiges de démonstration (idempotent). */
async function seedDemoFollowup(userId: string) {
  const [m] = await db.select().from(memberships).where(and(eq(memberships.userId, userId), eq(memberships.role, "owner")));
  if (!m) return;
  const ctx = await loadCtx(userId, m.companyId);
  const inTenant = <T,>(fn: Parameters<typeof withTenant<T>>[1]) => withTenant(ctx.companyId, fn);
  const all = await inTenant((tx) => tx.select().from(sites).where(isNull(sites.deletedAt)));
  const hall = all.find((s) => s.name === "Réfection hall d'entrée"), bernard = all.find((s) => s.name === "Rénovation salle de bains Bernard"), done = all.find((s) => s.name === "Salle de bains Petitjean");
  const known = await inTenant((tx) => tx.select().from(suppliers).where(isNull(suppliers.deletedAt)));
  if (!hall || !bernard || !done || !known.length || known.some((s) => s.name === "Carrelages du Rhône")) return;
  const items = await inTenant((tx) => tx.select().from(priceItems));
  const tiles = items.find((i) => i.label.startsWith("Carrelage grès")), tray = items.find((i) => i.label.includes("receveur de douche"));

  const near = known[0];
  await inTenant((tx) => tx.update(suppliers).set({ transportCents: 4500, freeShippingCents: 150_000, paymentDays: 30 }).where(eq(suppliers.id, near.id)));
  const cheap = await upsertSupplier(ctx, { name: "Carrelages du Rhône", email: "commandes@carrelages-rhone.example", deliveryDays: 9, transportCents: 12_000, minOrderCents: 30_000, paymentDays: 45, terms: "Livraison au pied du camion" });
  if (tiles && tray) {
    await addSupplierOffer(ctx, { supplierId: near.id, priceItemId: tiles.id, purchasePriceCents: 2450, availability: "in_stock", leadDays: 2 });
    await addSupplierOffer(ctx, { supplierId: near.id, priceItemId: tray.id, purchasePriceCents: 27_900, availability: "in_stock", leadDays: 3 });
    await addSupplierOffer(ctx, { supplierId: cheap.id, priceItemId: tiles.id, purchasePriceCents: 2090, availability: "on_order", leadDays: 9 });
    await addSupplierOffer(ctx, { supplierId: cheap.id, priceItemId: tray.id, purchasePriceCents: 26_500, availability: "on_order", leadDays: 12 });
    await compareForNeed(ctx, { title: "Sols et receveur, salle de bains Bernard", siteId: bernard.id, neededOn: d(6), needs: [{ priceItemId: tiles.id, quantity: 18 }, { priceItemId: tray.id, quantity: 1 }] });
  }
  await declareSurplus(ctx, { siteId: done.id, label: "Carrelage grès cérame 60x60", unit: "m²", quantity: 7, unitCostCents: 2400, condition: "new", place: "Garage du client, sous bâche" });
  await recordWaste(ctx, { siteId: hall.id, category: "mineral", quantity: 1.4, unit: "t", outcome: "recycled", destination: "Déchèterie professionnelle de Vénissieux", costCents: 9800, removedOn: d(-3) });
  await recordWaste(ctx, { siteId: hall.id, category: "plaster", quantity: 180, unit: "kg", outcome: "unknown", removedOn: d(-2) });
  const zone = await saveZone(ctx, { siteId: hall.id, name: "Sol de l'entrée", expected: "Joints alignés avec les murs, plinthes assorties, pas de coupe visible devant la porte." });
  await createDefect(ctx, { siteId: hall.id, zoneId: zone.id, title: "Joint désaligné près de la porte", location: "Entrée, à gauche de la porte", severity: 2, kind: "finish" });
  await saveHandover(ctx, { siteId: done.id, receptionOn: done.actualEndDate ?? done.endDate ?? d(-60), receptionReserves: false });
  await saveEquipment(ctx, { siteId: done.id, name: "Mitigeur thermostatique", brand: "Marque de démonstration", model: "T200", place: "Douche", warrantyMonths: 60, maintenance: "Détartrer la cartouche une fois par an." });
  const l = await createDispute(ctx, { siteId: hall.id, title: "Plinthes réclamées sans avenant", subject: "Le client estime que les plinthes et la porte étaient comprises dans le devis." });
  const v = await getDispute(ctx, l.id);
  const refs = v.candidates.filter((c) => ["quote_accepted", "site_event"].includes(c.entityType)).slice(0, 4).map((c) => `${c.entityType}:${c.entityId}`);
  if (refs.length) await addDisputeItems(ctx, { disputeId: l.id, refs });
  await addDisputeNote(ctx, { disputeId: l.id, on: d(-1), title: "Notre lecture du devis", text: "Le devis signé ne mentionne ni plinthes ni peinture de la porte." });
  const { refreshAllRisks } = await import("../services/risks");
  await refreshAllRisks();
  console.log("Qualité, matériaux, fin de chantier et litige de démonstration ajoutés.");
}

/** Jumeau d'un chantier en cours et passeport d'un bâtiment livré, de démonstration (idempotent). */
async function seedDemoTwin(userId: string) {
  const [m] = await db.select().from(memberships).where(and(eq(memberships.userId, userId), eq(memberships.role, "owner")));
  if (!m) return;
  const ctx = await loadCtx(userId, m.companyId);
  const [all, hub, karim] = await withTenant(ctx.companyId, async (tx) => [
    await tx.select().from(sites).where(isNull(sites.deletedAt)),
    (await tx.select().from(connectDevices).where(eq(connectDevices.category, "hub")))[0],
    (await tx.select().from(workers).where(eq(workers.firstName, "Karim")))[0],
  ] as const);
  const done = all.find((s) => s.name === "Salle de bains Petitjean");
  if (!done || all.some((s) => s.name === "Rénovation maison Lambert")) return;

  const client = await createClient(ctx, { kind: "individual", name: "Claire Lambert", address: "8 allée des Tilleuls", postalCode: "69003", city: "Lyon" });
  const site = await createSite(ctx, { name: "Rénovation maison Lambert", clientId: client.id, address: "8 allée des Tilleuls", postalCode: "69003", city: "Lyon", workType: "Rénovation", startDate: d(-14), endDate: d(21), status: "in_progress" });
  if (karim) await assignWorkers(ctx, site.id, { workerIds: [karim.id] });
  // Deux versions du plan : la salle de bains est agrandie pendant les travaux.
  const small = { ...EXAMPLE_HOUSE, rooms: EXAMPLE_HOUSE.rooms.map((r) => (r.id === "bain" ? { ...r, w: 2.6 } : r)) };
  const plan = await saveDrawing(ctx, { name: "Maison Lambert", siteId: site.id, data: refurnish(small) });
  await saveDrawing(ctx, { name: "Maison Lambert", siteId: site.id, data: refurnish(EXAMPLE_HOUSE) }, plan.id);
  await zonesFromDrawing(ctx, { drawingId: plan.id });
  const zones = await zoneChoices(ctx, [site.id]);
  const zone = (name: string) => zones.find((z) => z.name === name)!.id;
  const bath = zone("Salle de bains"), hall = zone("Entrée"), living = zone("Séjour et cuisine");

  const work: [string, string, number, number, number, "done" | "in_progress" | "todo"][] = [
    [bath, "Dépose de l'ancienne salle de bains", -14, -11, 14, "done"], [bath, "Cloisons et réseaux", -10, -4, 28, "done"], [bath, "Pose de la faïence", -2, 3, 21, "in_progress"],
    [hall, "Peinture de l'entrée", -9, -6, 12, "done"],
    [living, "Dépose de la cuisine", -8, -7, 10, "done"], [living, "Reprise du parquet", -5, -1, 18, "todo"], [living, "Pose de la cuisine", 6, 10, 32, "todo"],
  ];
  for (const [zoneId, title, from, to, estimatedHours, status] of work) {
    const t = await createTask(ctx, { siteId: site.id, zoneId, title, startDate: d(from), dueDate: d(to), estimatedHours, assigneeIds: karim ? [karim.id] : [] });
    if (status !== "todo") await setTaskStatus(ctx, t.id, { status });
    // Fin réelle à la date prévue, pour que le retour en arrière raconte quelque chose.
    if (status === "done") await withTenant(ctx.companyId, (tx) => tx.update(tasks).set({ completedAt: new Date(`${d(to)}T16:00:00Z`) }).where(eq(tasks.id, t.id)));
  }
  await declareProgress(ctx, { zoneId: bath, progress: 70, note: "Faïence posée sur deux murs, reste la douche." });
  await createDefect(ctx, { siteId: site.id, zoneId: bath, title: "Carreau ébréché sous la fenêtre", location: "Mur nord, deuxième rang", severity: 2, kind: "finish" });
  await saveMaterial(ctx, { siteId: site.id, zoneId: bath, label: "Plaque de plâtre hydrofuge", reference: "BA13 H1", quantity: 22, unit: "m²", placedOn: d(-6) });
  await saveMaterial(ctx, { siteId: site.id, zoneId: bath, label: "Carrelage grès cérame 60x60", quantity: 12.8, unit: "m²", placedOn: d(-1) });
  await saveMaterial(ctx, { siteId: site.id, zoneId: hall, label: "Peinture mate lessivable", reference: "Blanc cassé", quantity: 10, unit: "L", placedOn: d(-6) });
  await saveEquipment(ctx, { siteId: site.id, zoneId: bath, name: "Receveur de douche extra-plat", brand: "Marque de démonstration", model: "R120", place: "Angle nord", warrantyMonths: 120, installedOn: d(-2) });
  // Humidité avant la pose de la faïence, et cotes prises au télémètre.
  await withTenant(ctx.companyId, async (tx) => {
    const base = { companyId: ctx.companyId, siteId: site.id, zoneId: bath, createdBy: userId }, now = new Date(), values = { temperature: 18.2, humidity: 58 };
    const [sensor] = await tx.insert(connectDevices).values({ ...base, name: "Capteur salle de bains", category: "sensor", productKey: "milesight-em300-th", hubId: hub?.id ?? null, externalId: "24E124136B000003", rules: [{ metric: "humidity", max: 75 }], lastValues: values, battery: 91, lastSeenAt: now }).returning();
    await tx.insert(connectReadings).values([
      { companyId: ctx.companyId, deviceId: sensor.id, siteId: site.id, kind: "data", at: now, values },
      ...([["Longueur", 3.198], ["Largeur", 4.003], ["Niche de douche", 0.901]] as const).map(([label, distance]) => ({ ...base, kind: "measure", at: now, label, values: { distance } })),
    ]);
  });

  const b = await passportForSite(ctx, done.id);
  await saveBuilding(ctx, { name: "Appartement Petitjean", kind: "flat", clientId: done.clientId, address: done.address, postalCode: done.postalCode, city: done.city, builtYear: 1974, surfaceM2: 68 }, b.id);
  await saveBuildingEquipment(ctx, { buildingId: b.id, name: "Chauffe-eau électrique 200 L", brand: "Marque de démonstration", place: "Cellier", installedOn: d(-900), careMonths: 24, lastCareOn: d(-715), maintenance: "Contrôler l'anode et vidanger la cuve." });
  await addBuildingEvent(ctx, { buildingId: b.id, kind: "care", title: "Vidange du chauffe-eau", happenedOn: d(-715), doneBy: "Durand Rénovation" });
  await addBuildingEvent(ctx, { buildingId: b.id, kind: "intervention", title: "Joint de la paroi de douche refait", happenedOn: d(-20), doneBy: "Durand Rénovation", detail: "Infiltration au pied de la paroi, joint silicone remplacé." });
  console.log("Jumeau du chantier et passeport de démonstration ajoutés.");
}

/** Quelques échanges par chantier, pour montrer la messagerie. Sans notification ni analyse par l'IA. Idempotent. */
export async function seedDemoMessages(userId: string) {
  const [me] = await db.select().from(memberships).where(and(eq(memberships.userId, userId), eq(memberships.role, "owner")));
  if (!me) return;
  const ctx = await loadCtx(userId, me.companyId);
  const colleague = await withTenant(me.companyId, (tx) => tx.select({ id: memberships.id }).from(memberships).where(and(eq(memberships.companyId, me.companyId), eq(memberships.role, "worker"))).limit(1));
  const paul = colleague[0]?.id ?? me.id;
  // Chantier, puis [heures écoulées, auteur, texte].
  const talks: [string, [number, string, string][]][] = [
    ["Rénovation maison Lambert", [
      [27, me.id, "La cliente passe demain vers 11 h pour choisir les plinthes."],
      [26, paul, "Bien reçu. Les échantillons sont dans le salon."],
      [2, paul, "Parquet de la chambre fini. J'attaque le couloir cet après-midi."],
      [1.8, me.id, "Super, envoie une photo quand les plinthes sont posées."],
    ]],
    ["Rénovation salle de bains Bernard", [
      [30, me.id, "On démarre lundi. M. Bernard laisse les clés chez la gardienne."],
      [29, paul, "D'accord. Il faudra 6 sacs de colle, je les charge vendredi."],
    ]],
    ["Cuisine Fontaine", [[73, paul, "Joints terminés, tout est nettoyé. On peut faire la visite de fin."]]],
    ["Salle de bains Petitjean", [[98, me.id, "Merci à tous, le client est ravi de la douche."]]],
  ];
  for (const [name, lines] of talks) {
    const [site] = await withTenant(me.companyId, (tx) => tx.select({ id: sites.id }).from(sites).where(and(eq(sites.name, name), isNull(sites.deletedAt))));
    if (!site) continue;
    const channel = await ensureSiteChannel(ctx, site.id, "site");
    await withTenant(me.companyId, (tx) =>
      tx.insert(messages).values(lines.map(([hours, author, body], i) => ({ companyId: me.companyId, channelId: channel.id, authorMembershipId: author, body, clientMutationId: `demo-echange-${site.id}-${i}`, createdAt: new Date(Date.now() - hours * 3_600_000) }))).onConflictDoNothing(),
    );
  }
}
