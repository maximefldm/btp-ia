import "server-only";
import { createHash } from "node:crypto";
import { desc, eq } from "drizzle-orm";
import type { Tx } from "../db";
import { termsAcceptances, users } from "../db/schema";
import type { Ctx } from "../permissions";
import { publisher } from "@/lib/publisher";
import { TERMS_VERSION } from "@/lib/terms";
import { TERMS, type TermsPart } from "@/lib/terms-text";
import { read } from "./_base";

/** Où la personne a coché la case. */
export type TermsContext = "signup" | "company" | "subscription" | "website";

function editor() {
  const p = publisher();
  if (!p.name || !p.address || !p.siret) return "BTP IA est proposé par « l'éditeur ». Tant que son identité complète n'est pas publiée ici, seul l'essai gratuit est ouvert et rien n'est vendu. Ces conditions seront acceptées à nouveau au moment de s'abonner. Contact : contact@btpia.eu.";
  return `BTP IA est édité par ${[p.name, p.address, `SIRET ${p.siret}`, p.register, p.vat && `TVA ${p.vat}`, p.email, p.phone].filter(Boolean).join(", ")} (« l'éditeur »).`;
}

/** Texte affiché, avec l'éditeur du moment. */
export const currentTerms = (): TermsPart[] => TERMS.map((p) => ({ ...p, sections: p.sections.map((s) => ({ ...s, body: s.body.map((b) => (b === "{editeur}" ? editor() : b)) })) }));

/** Preuve d'acceptation : qui, quand, quelle version, et l'empreinte du texte exact. Dans une transaction de l'entreprise ou du système. */
export async function acceptTerms(tx: Tx, a: { companyId: string; userId: string; context: TermsContext; ip?: string | null }) {
  const [u] = await tx.select({ name: users.name, email: users.email }).from(users).where(eq(users.id, a.userId));
  await tx.insert(termsAcceptances).values({ ...a, signer: u ? `${u.name}, ${u.email}` : a.userId, version: TERMS_VERSION, textSha256: createHash("sha256").update(JSON.stringify(currentTerms())).digest("hex") });
}

export const lastTerms = async (ctx: Ctx) => (await read(ctx, (tx) => tx.select().from(termsAcceptances).where(eq(termsAcceptances.companyId, ctx.companyId)).orderBy(desc(termsAcceptances.createdAt)).limit(1)))[0] ?? null;
