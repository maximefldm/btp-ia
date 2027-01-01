import "server-only";
import { randomInt, timingSafeEqual } from "node:crypto";
import { and, eq, ne } from "drizzle-orm";
import { z } from "zod";
import { db, withSystem } from "../db";
import { memberships, users, workers } from "../db/schema";
import { sendEmail } from "../integrations/email";
import { sign } from "../lib/crypto";
import { AppError } from "../lib/errors";
import { rateLimit } from "../lib/rate-limit";
import { parse } from "./_base";

/**
 * Vérification de l'adresse email à l'inscription (D-073). Règle : on ne bloque que si un code est vraiment parti.
 * Service d'emails absent ou en panne : la personne continue, et le code est demandé à une prochaine connexion.
 */
export const CODE_MINUTES = 15;
const CODE_TRIES = 6;
type User = typeof users.$inferSelect;

export const emailBlocked = (u: User) => u.emailToConfirm && !!u.emailCodeHash && !!process.env.EMAIL_PROVIDER;

// L'adresse fait partie de l'empreinte : un code ne vaut que pour l'adresse qui l'a reçu.
const hash = (u: Pick<User, "id" | "email">, code: string) => sign(`email-code:${u.id}:${u.email}:${code}`);

/** `true` : un code est parti. `false` : aucun envoi possible, la personne n'est plus bloquée. */
async function issue(u: Pick<User, "id" | "email" | "name">): Promise<boolean> {
  if (!process.env.EMAIL_PROVIDER) return false;
  const code = String(randomInt(0, 1_000_000)).padStart(6, "0");
  const r = await sendEmail({
    to: u.email,
    subject: `${code} : votre code BTP IA`,
    text: `Bonjour ${u.name.split(" ")[0]},\n\nVotre code pour confirmer votre adresse email : ${code}\n\nIl est valable ${CODE_MINUTES} minutes. Ne le donnez à personne, l'équipe BTP IA ne vous le demandera jamais.\n\nVous n'avez rien demandé ? Ignorez ce message.\n\nL'équipe BTP IA`,
    timeoutMs: 8000,
  }).catch((e) => ({ sent: false as const, reason: String((e as Error).message) }));
  if (!r.sent) console.error("[inscription] code non parti", u.id, r.reason);
  await db
    .update(users)
    .set(r.sent ? { emailCodeHash: hash(u, code), emailCodeExpiresAt: new Date(Date.now() + CODE_MINUTES * 60_000), emailCodeTries: 0 } : { emailCodeHash: null, emailCodeExpiresAt: null })
    .where(and(eq(users.id, u.id), eq(users.email, u.email), eq(users.emailToConfirm, true)));
  return r.sent;
}

/** À l'inscription et à chaque connexion : un code part seulement s'il en faut un et qu'aucun n'est encore valable. */
export async function askEmailCode(u: User) {
  if (!u.emailToConfirm || (u.emailCodeHash && u.emailCodeExpiresAt && u.emailCodeExpiresAt > new Date())) return;
  if (await allowed(u)) await issue(u);
}

const allowed = async (u: Pick<User, "id" | "email">) =>
  (await rateLimit(`email-code:${u.id}`, 6, 3_600_000)) && (await rateLimit(`email-code-to:${u.email}`, 6, 3_600_000));

async function pending(userId: string) {
  const [u] = await db.select().from(users).where(eq(users.id, userId));
  return u?.emailToConfirm ? u : null;
}

/** `false` : plus rien à attendre (déjà confirmée, ou envoi impossible), la personne peut continuer. */
export async function resendEmailCode(userId: string): Promise<boolean> {
  const u = await pending(userId);
  if (!u) return false;
  if (!(await allowed(u))) throw new AppError("Trop de codes demandés. Réessayez dans une heure.", "limit");
  return issue(u);
}

/** Adresse mal tapée : corrigée ici tant qu'elle n'est pas confirmée, puis un code part à la nouvelle. */
export async function correctEmail(userId: string, raw: string): Promise<boolean> {
  const email = parse(z.string().trim().toLowerCase().pipe(z.email("Cette adresse semble incomplète")), raw);
  const u = await pending(userId);
  if (!u) return false;
  if (email === u.email) return resendEmailCode(userId);
  if (/[@.](example|example\.(com|org|net))$/.test(email)) throw new AppError("Cette adresse ne peut pas recevoir de message", "invalid");
  const [taken] = await db.select({ id: users.id }).from(users).where(and(eq(users.email, email), ne(users.id, userId)));
  if (taken) throw new AppError("Un compte existe déjà avec cet email", "conflict");
  if (!(await allowed({ id: userId, email }))) throw new AppError("Trop de codes demandés. Réessayez dans une heure.", "limit");
  await withSystem(async (tx) => {
    await tx.update(users).set({ email, emailCodeExpiresAt: null }).where(and(eq(users.id, userId), eq(users.emailToConfirm, true)));
    const mine = await tx.select({ id: memberships.id }).from(memberships).where(eq(memberships.userId, userId));
    for (const m of mine) await tx.update(workers).set({ email }).where(and(eq(workers.membershipId, m.id), eq(workers.email, u.email)));
  });
  return issue({ ...u, email });
}

/** Les essais sont comptés même quand le code est faux ; la ligne est verrouillée pendant le contrôle. */
export async function confirmEmail(userId: string, raw: string) {
  const code = raw.replace(/\s/g, "");
  if (!/^\d{6}$/.test(code)) throw new AppError("Écrivez les 6 chiffres reçus par email", "invalid");
  const problem = await db.transaction(async (tx) => {
    const [u] = await tx.select().from(users).where(eq(users.id, userId)).for("update");
    if (!u?.emailToConfirm) return null;
    if (!u.emailCodeHash || !u.emailCodeExpiresAt || u.emailCodeExpiresAt < new Date()) return "Ce code n'est plus valable. Demandez-en un nouveau.";
    if (u.emailCodeTries >= CODE_TRIES) return "Trop d'essais. Demandez un nouveau code.";
    if (!timingSafeEqual(Buffer.from(u.emailCodeHash), Buffer.from(hash(u, code)))) {
      await tx.update(users).set({ emailCodeTries: u.emailCodeTries + 1 }).where(eq(users.id, userId));
      return "Ce code n'est pas le bon. Vérifiez les 6 chiffres du dernier email reçu.";
    }
    await tx.update(users).set({ emailToConfirm: false, emailCodeHash: null, emailCodeExpiresAt: null, emailCodeTries: 0 }).where(eq(users.id, userId));
    return null;
  });
  if (problem) throw new AppError(problem, "invalid");
}
