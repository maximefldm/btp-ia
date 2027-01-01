import "server-only";
import { randomUUID } from "node:crypto";
import { eq, inArray, sql } from "drizzle-orm";
import { db, withSystem } from "../db";
import { companies, memberships, plans, users, workers } from "../db/schema";
import { TESTER_COUNT, TESTER_PLAN, testerEmail, testersPassword } from "../lib/testers";
import { completeDemo, createDemo } from "./seed";

/**
 * Prépare un compte de testeur manquant par appel (environ 4 000 requêtes chacun, trop long pour une mise en ligne).
 * L'entreprise est montée sous une adresse provisoire, puis renommée : un passage interrompu ne livre jamais un compte à moitié rempli.
 */
export async function prepareNextTester() {
  const password = testersPassword();
  if (!password) return;
  if (password.length < 12) throw new Error("TESTERS_PASSWORD : 12 caractères au moins");
  const wanted = Array.from({ length: TESTER_COUNT }, (_, i) => testerEmail(i + 1));
  const have = new Set((await db.select({ email: users.email }).from(users).where(inArray(users.email, wanted))).map((u) => u.email));
  const index = wanted.findIndex((e) => !have.has(e));
  if (index < 0) return;

  // Formule fermée à la vente. 0 € et inactive : jamais proposée à une vraie entreprise.
  await db
    .insert(plans)
    .values({ code: TESTER_PLAN, name: "Testeurs", priceMonthlyCents: 0, maxUsers: 5, maxStorageMb: 200, maxAiTokensMonthly: 200_000, maxVoiceMinutes: 20, active: false })
    .onConflictDoNothing({ target: plans.code });

  const userId = await createDemo({ email: `preparation-${randomUUID()}@btpia.example`, password, plan: TESTER_PLAN });
  await completeDemo(userId);
  const email = wanted[index];
  await withSystem(async (tx) => {
    const [m] = await tx.select().from(memberships).where(eq(memberships.userId, userId));
    // Agents d'arrière-plan coupés : vingt fausses entreprises ne doivent pas consommer le crédit IA toutes seules.
    await tx
      .update(companies)
      .set({ name: `Durand Rénovation (essai ${String(index + 1).padStart(2, "0")})`, settings: sql`${companies.settings} || '{"agents":{"enabled":false}}'::jsonb` })
      .where(eq(companies.id, m.companyId));
    await tx.update(workers).set({ email }).where(eq(workers.membershipId, m.id));
    await tx.update(users).set({ email }).where(eq(users.id, userId));
  });
  console.log(`Compte de testeur prêt : ${email}`);
}
