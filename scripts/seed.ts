/** Données de démonstration : npm run db:seed (compte patron demo@btp-pro.fr / demo-btp-pro). */
import "dotenv/config";
import { eq, isNull } from "drizzle-orm";
import { db } from "../src/server/db";
import { clients, companies, connectDevices, connectReadings, inboxMessages, invoices, memberships, plans, sites, stockItems, subscriptions, users } from "../src/server/db/schema";
import { withTenant } from "../src/server/db";
import { and } from "drizzle-orm";
import { hashPassword } from "../src/server/auth/password";
import { signup } from "../src/server/services/accounts";
import { loadCtx } from "../src/server/permissions";
import { createClient } from "../src/server/services/clients";
import { createSite, assignWorkers } from "../src/server/services/sites";
import { createWorker, createAbsence } from "../src/server/services/workers";
import { createTask } from "../src/server/services/tasks";
import { upsertPriceItem, createQuote, createInvoice, recordPayment } from "../src/server/services/billing";
import { nextNumber } from "../src/server/services/_base";
import { createExpense } from "../src/server/services/finance";
import { upsertSupplier, upsertStockItem, createPurchaseOrder } from "../src/server/services/stock";
import { recordTime } from "../src/server/services/time";
import { ensureSiteChannel, postMessage } from "../src/server/services/messaging";

const d = (offset: number) => new Date(Date.now() + offset * 86400000).toISOString().slice(0, 10);

/** Formules de base et compte d'administration plateforme de développement (idempotent). */
async function seedPlatform() {
  await db
    .insert(plans)
    .values([
      { code: "essentiel", name: "Essentiel", priceMonthlyCents: 4900, maxUsers: 3, maxStorageMb: 5_000, maxAiTokensMonthly: 2_000_000 },
      { code: "pro", name: "Pro", priceMonthlyCents: 12900, maxUsers: 20, maxStorageMb: 50_000, maxAiTokensMonthly: 10_000_000 },
      { code: "entreprise", name: "Entreprise", priceMonthlyCents: 34900 },
    ])
    .onConflictDoNothing({ target: plans.code });
  // Jamais de compte d'administration plateforme connu en production ni sur un hébergement Vercel.
  if (process.env.NODE_ENV === "production" || process.env.VERCEL) return;
  const adminEmail = "admin@btp-pro.fr";
  const [a] = await db.select({ id: users.id }).from(users).where(eq(users.email, adminEmail));
  if (!a) {
    await db.insert(users).values({ email: adminEmail, name: "Équipe BTP IA", passwordHash: await hashPassword("admin-btp-pro"), isPlatformAdmin: true });
    console.log("Admin plateforme créé : admin@btp-pro.fr / admin-btp-pro");
  }
}

async function main() {
  await seedPlatform();
  // Nouvelles automatisations par défaut ajoutées aux entreprises existantes (idempotent).
  const { ensureDefaultAutomations } = await import("../src/server/services/automations");
  const { withSystem } = await import("../src/server/db");
  for (const c of await withSystem((tx) => tx.select({ id: companies.id }).from(companies))) await ensureDefaultAutomations(c.id, null);
  const email = "demo@btp-pro.fr";
  const [exists] = await db.select().from(users).where(eq(users.email, email));
  if (exists) {
    console.log("Démo déjà présente.");
    await seedDemoActivity(exists.id);
    await seedDemoConnect(exists.id);
    process.exit(0);
  }
  const { user, company } = await signup({ name: "Marc Durand", email, password: "demo-btp-pro", companyName: "Durand Rénovation" });
  const ctx = await loadCtx(user.id, company.id);
  const [pro] = await db.select({ id: plans.id }).from(plans).where(eq(plans.code, "pro"));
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

  await seedDemoActivity(user.id);
  await seedDemoConnect(user.id);
  console.log("Démo créée : demo@btp-pro.fr / demo-btp-pro");
  setTimeout(() => process.exit(0), 1500);
}
main().catch((e) => {
  console.error(e);
  process.exit(1);
});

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
