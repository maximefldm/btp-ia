/** Données de démonstration : npm run db:seed (compte patron demo@btp-pro.fr, mot de passe DEMO_PASSWORD, sinon demo-btp-pro). */
import "dotenv/config";
import { and, eq, isNull } from "drizzle-orm";
import { db, withTenant } from "../src/server/db";
import { companies, memberships, plans, sessions, users, workers } from "../src/server/db/schema";
import { hashPassword, verifyPassword } from "../src/server/auth/password";
import { completeDemo, createDemo, fillDemoLegal, seedDemoMessages } from "../src/server/demo/seed";
import { signup } from "../src/server/services/accounts";

/** Formules de base et compte d'administration plateforme de développement (idempotent). */
async function seedPlatform() {
  await db
    .insert(plans)
    .values([
      { code: "essentiel", name: "Artisan et TPE", priceMonthlyCents: 15000, maxUsers: 10, maxStorageMb: 5_000, maxAiTokensMonthly: 2_000_000 },
      { code: "pro", name: "PME", priceMonthlyCents: 49000, maxUsers: 50, maxStorageMb: 50_000, maxAiTokensMonthly: 10_000_000, maxVoiceMinutes: 600 },
      { code: "entreprise", name: "Groupe", priceMonthlyCents: 150000, maxVoiceMinutes: 2000, features: { quote: true } },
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

const DEMO_EMAIL = "demo@btp-pro.fr";
/** Second compte de démonstration, vide, pour que le contrôleur d'Apple ou de Google essaie la suppression sans toucher au premier. */
const DELETE_EMAIL = "demo-suppression@btp-pro.fr";
/** Ouvrier de la même entreprise : le contrôleur décroche avec lui les appels entre collègues. */
const COLLEAGUE_EMAIL = "demo-ouvrier@btp-pro.fr";
const DEMO_PASSWORD = process.env.DEMO_PASSWORD || "demo-btp-pro";

/** DEMO_PASSWORD remplace le mot de passe public du dépôt, y compris sur une démo déjà créée. */
async function secureDemo() {
  if (!process.env.DEMO_PASSWORD) return;
  if (DEMO_PASSWORD.length < 12) throw new Error("DEMO_PASSWORD : 12 caractères au moins");
  for (const email of [DEMO_EMAIL, DELETE_EMAIL, COLLEAGUE_EMAIL]) {
    const [u] = await db.select({ id: users.id, hash: users.passwordHash }).from(users).where(eq(users.email, email));
    if (!u && email === DELETE_EMAIL) await signup({ name: "Compte à supprimer", email, password: DEMO_PASSWORD, companyName: "Entreprise d'essai" }, { unlimited: true });
    else if (u && !(u.hash && (await verifyPassword(u.hash, DEMO_PASSWORD)))) {
      await db.update(users).set({ passwordHash: await hashPassword(DEMO_PASSWORD) }).where(eq(users.id, u.id));
      await db.delete(sessions).where(eq(sessions.userId, u.id));
    }
  }
}

/** Compte de Paul Martin, déjà ouvrier de la démo, relié à sa fiche. Jamais avec le mot de passe public du dépôt. */
async function addColleague(ownerId: string) {
  if (!process.env.DEMO_PASSWORD) return;
  const [exists] = await db.select({ id: users.id }).from(users).where(eq(users.email, COLLEAGUE_EMAIL));
  const [owner] = await db.select({ companyId: memberships.companyId }).from(memberships).where(and(eq(memberships.userId, ownerId), eq(memberships.role, "owner")));
  if (exists || !owner) return;
  const { companyId } = owner;
  const passwordHash = await hashPassword(DEMO_PASSWORD);
  const membershipId = await db.transaction(async (tx) => {
    const [u] = await tx.insert(users).values({ email: COLLEAGUE_EMAIL, name: "Paul Martin", passwordHash, lastCompanyId: companyId }).returning();
    const [m] = await tx.insert(memberships).values({ companyId, userId: u.id, role: "worker" }).returning();
    return m.id;
  });
  await withTenant(companyId, async (tx) => {
    const free = and(eq(workers.firstName, "Paul"), eq(workers.lastName, "Martin"), isNull(workers.membershipId), isNull(workers.deletedAt));
    const [w] = await tx.update(workers).set({ membershipId, email: COLLEAGUE_EMAIL }).where(free).returning({ id: workers.id });
    if (!w) await tx.insert(workers).values({ companyId, membershipId, firstName: "Paul", lastName: "Martin", jobTitle: "Carreleur", email: COLLEAGUE_EMAIL });
  });
  console.log(`Collègue de démonstration créé : ${COLLEAGUE_EMAIL}`);
}

async function main() {
  await seedPlatform();
  await secureDemo();
  // Nouvelles automatisations fournies, sans toucher à celles qu'une entreprise a modifiées ou supprimées.
  const { upgradeDefaultAutomations } = await import("../src/server/services/automations");
  await upgradeDefaultAutomations();
  // Vigie réglementaire : textes officiels fournis, communs à toutes les entreprises.
  const { syncCurated } = await import("../src/server/services/watch");
  await syncCurated().catch((e) => console.error("Vigie : textes non mis à jour", e));
  // Entreprises fictives des testeurs déjà créées : mêmes mentions que la démo.
  for (const c of await db.select({ id: companies.id }).from(companies).innerJoin(plans, eq(plans.id, companies.planId)).where(eq(plans.code, "testeurs"))) await fillDemoLegal(c.id);
  const email = DEMO_EMAIL;
  const [exists] = await db.select().from(users).where(eq(users.email, email));
  if (exists) {
    console.log("Démo déjà présente.");
    await completeDemo(exists.id);
    await addColleague(exists.id).catch((e) => console.error("Collègue de démonstration non créé :", e));
    await seedDemoMessages(exists.id).catch((e) => console.error("Messages de démonstration incomplets :", e));
    process.exit(0);
  }
  const ownerId = await createDemo({ email, password: DEMO_PASSWORD, plan: "pro" });
  await completeDemo(ownerId);
  await addColleague(ownerId).catch((e) => console.error("Collègue de démonstration non créé :", e));
  await seedDemoMessages(ownerId).catch((e) => console.error("Messages de démonstration incomplets :", e));
  console.log(`Démo créée : ${DEMO_EMAIL}`);
  setTimeout(() => process.exit(0), 1500);
}
main().catch((e) => {
  console.error(e);
  process.exit(1);
});
