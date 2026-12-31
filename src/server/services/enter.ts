import "server-only";
import type { users } from "../db/schema";
import { createSession } from "../auth/session";
import { companiesOf } from "./accounts";

/** Identité prouvée : ouvre la session, puis demande le code de l'application à ceux qui l'ont choisie, sauf si l'appareil a déjà fourni les deux preuves. */
export async function openSession(u: typeof users.$inferSelect, next: string, strong = false): Promise<{ go: string }> {
  const list = await companiesOf(u.id);
  const companyId = list.find((c) => c.id === u.lastCompanyId)?.id ?? list[0]?.id ?? null;
  const passed = strong || !u.totpEnabled;
  await createSession(u.id, companyId, passed);
  return { go: passed ? next : `/login/2fa?next=${encodeURIComponent(next)}` };
}
