import "server-only";
import { eq } from "drizzle-orm";
import { db, type Tx } from "../db";
import { companies, plans } from "../db/schema";

/**
 * Comptes des testeurs du test fermé Google Play : une fausse entreprise chacun, aucun message ne sort de l'application.
 * Le domaine .example est réservé : personne ne peut y recevoir un message.
 */
export const TESTER_PLAN = "testeurs";
export const TESTER_COUNT = 20;
export const testerEmail = (n: number) => `testeur${String(n).padStart(2, "0")}@btpia.example`;

/** Mot de passe commun, saisi dans Vercel (TESTERS_PASSWORD). Absent : aucun compte créé, aucune dispense de code. */
export const testersPassword = () => process.env.TESTERS_PASSWORD || null;

const EMAILS = new Set(Array.from({ length: TESTER_COUNT }, (_, i) => testerEmail(i + 1)));
export const isTesterEmail = (email: string) => !!testersPassword() && EMAILS.has(email.toLowerCase());

export async function isTestCompany(companyId: string, tx?: Tx) {
  const [row] = await (tx ?? db).select({ code: plans.code }).from(companies).innerJoin(plans, eq(plans.id, companies.planId)).where(eq(companies.id, companyId));
  return row?.code === TESTER_PLAN;
}
