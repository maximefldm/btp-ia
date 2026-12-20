/** Données de démonstration : npm run db:seed (compte patron demo@btp-pro.fr / demo-btp-pro). */
import "dotenv/config";
import { eq } from "drizzle-orm";
import { db } from "../src/server/db";
import { companies, plans, subscriptions, users } from "../src/server/db/schema";
import { hashPassword } from "../src/server/auth/password";
import { signup } from "../src/server/services/accounts";
import { loadCtx } from "../src/server/permissions";
import { createClient } from "../src/server/services/clients";
import { createSite, assignWorkers } from "../src/server/services/sites";
import { createWorker, createAbsence } from "../src/server/services/workers";
import { createTask } from "../src/server/services/tasks";
import { upsertPriceItem, createQuote } from "../src/server/services/billing";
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
    await db.insert(users).values({ email: adminEmail, name: "Équipe BTP Pro", passwordHash: await hashPassword("admin-btp-pro"), isPlatformAdmin: true });
    console.log("Admin plateforme créé : admin@btp-pro.fr / admin-btp-pro");
  }
}

async function main() {
  await seedPlatform();
  const email = "demo@btp-pro.fr";
  const [exists] = await db.select().from(users).where(eq(users.email, email));
  if (exists) {
    console.log("Démo déjà présente.");
    process.exit(0);
  }
  const { user, company } = await signup({ name: "Marc Durand", email, password: "demo-btp-pro", companyName: "Durand Rénovation" });
  const ctx = await loadCtx(user.id, company.id);
  const [pro] = await db.select({ id: plans.id }).from(plans).where(eq(plans.code, "pro"));
  if (pro) {
    await db.update(companies).set({ planId: pro.id }).where(eq(companies.id, company.id));
    await db.insert(subscriptions).values({ companyId: company.id, planId: pro.id, status: "trialing", currentPeriodEnd: new Date(Date.now() + 30 * 86400000) });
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

  console.log("Démo créée : demo@btp-pro.fr / demo-btp-pro");
  setTimeout(() => process.exit(0), 1500);
}
main().catch((e) => {
  console.error(e);
  process.exit(1);
});
