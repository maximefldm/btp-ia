import "server-only";
import { randomBytes, timingSafeEqual } from "node:crypto";
import { cookies } from "next/headers";
import { after } from "next/server";
import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { db } from "../db";
import { passkeys, sessions, users } from "../db/schema";
import { hashPassword } from "../auth/password";
import { sharedAccount } from "../auth/session";
import { sendEmail } from "../integrations/email";
import { sign, verifySignature } from "../lib/crypto";
import { AppError } from "../lib/errors";
import { rateLimit } from "../lib/rate-limit";
import { password, silenceDevices } from "./accounts";
import { parse } from "./_base";

/**
 * Mot de passe oublié (D-074). Rien n'est écrit en base : le code se recalcule à partir du compte, de son mot de passe actuel
 * et d'un numéro gardé dans ce navigateur. Il ne vaut donc que là où il a été demandé, et meurt dès que le mot de passe change.
 * La réponse est la même que l'adresse ait un compte ou non.
 */
export const RESET_MINUTES = 15;
const TRIES = 6;
const COOKIE = "btp_reset";
type User = typeof users.$inferSelect;
interface Ask { email: string; nonce: string; until: number }

/** Service d'emails de la plateforme prêt à envoyer. Sinon, l'écran le dit au lieu de promettre un code. */
export const resetReady = () => process.env.EMAIL_PROVIDER === "resend" && !!process.env.RESEND_API_KEY && !!process.env.EMAIL_FROM;

const codeFor = (u: Pick<User, "id" | "email" | "passwordHash">, a: Ask) =>
  String(Buffer.from(sign(`reset:${u.id}:${u.email}:${u.passwordHash}:${a.nonce}:${a.until}`), "base64url").readUIntBE(0, 6) % 1_000_000).padStart(6, "0");

/** Demande en cours dans ce navigateur, ou null. */
export async function currentReset(): Promise<Ask | null> {
  const [data, sig] = ((await cookies()).get(COOKIE)?.value ?? "").split(".");
  if (!data || !sig || !verifySignature(`reset-ask:${data}`, sig)) return null;
  const a = JSON.parse(Buffer.from(data, "base64url").toString()) as Ask;
  return a.until > Date.now() ? a : null;
}
export const forgetReset = async () => void (await cookies()).delete(COOKIE);

export async function startReset(raw: string) {
  if (!resetReady()) throw new AppError("L'envoi d'emails n'est pas encore en service", "conflict");
  const email = parse(z.string().trim().toLowerCase().max(200).pipe(z.email("Cette adresse semble incomplète")), raw);
  if (!(await rateLimit(`reset:${email}`, 5, 3_600_000)) || !(await rateLimit(`reset-day:${email}`, 10, 86_400_000))) throw new AppError("Trop de codes demandés pour cette adresse. Réessayez plus tard.", "limit");
  const ask: Ask = { email, nonce: randomBytes(16).toString("base64url"), until: Date.now() + RESET_MINUTES * 60_000 };
  const data = Buffer.from(JSON.stringify(ask)).toString("base64url");
  (await cookies()).set(COOKIE, `${data}.${sign(`reset-ask:${data}`)}`, { httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "lax", path: "/", maxAge: RESET_MINUTES * 60 });
  // Après la réponse : sa durée ne dit pas si l'adresse a un compte.
  after(async () => {
    const [u] = await db.select().from(users).where(eq(users.email, email));
    if (!u || sharedAccount(u.email)) return;
    const code = codeFor(u, ask);
    await deliver(u, `${code} : votre code BTP IA`, `Votre code pour choisir un nouveau mot de passe : ${code}\n\nIl est valable ${RESET_MINUTES} minutes, sur l'appareil où vous l'avez demandé. Ne le donnez à personne, l'équipe BTP IA ne vous le demandera jamais.\n\nVous n'avez rien demandé ? Ignorez ce message, votre mot de passe ne change pas.`);
  });
}

async function deliver(u: User, subject: string, body: string) {
  const r = await sendEmail({ to: u.email, subject, text: `Bonjour ${u.name.split(" ")[0]},\n\n${body}\n\nL'équipe BTP IA` }).catch((e) => ({ sent: false as const, reason: String((e as Error).message) }));
  if (!r.sent) console.error("[mot de passe] email non parti", u.id, r.reason);
}

/** Code bon : nouveau mot de passe, tous les appareils déconnectés. La double authentification reste demandée à ceux qui l'ont activée. */
export async function finishReset(rawCode: string, next: string): Promise<User> {
  const ask = await currentReset();
  if (!ask) throw new AppError("Ce code n'est plus valable. Demandez-en un nouveau.", "invalid");
  const pwd = parse(password, next);
  const code = rawCode.replace(/\s/g, "");
  if (!/^\d{6}$/.test(code)) throw new AppError("Écrivez les 6 chiffres reçus par email", "invalid");
  if (!(await rateLimit(`reset-try:${ask.nonce}`, TRIES, RESET_MINUTES * 60_000))) throw new AppError("Trop d'essais. Demandez un nouveau code.", "limit");
  const [u] = await db.select().from(users).where(eq(users.email, ask.email));
  if (!u || sharedAccount(u.email) || !timingSafeEqual(Buffer.from(codeFor(u, ask)), Buffer.from(code))) throw new AppError("Ce code n'est pas le bon. Vérifiez les 6 chiffres du dernier email reçu.", "invalid");
  const passwordHash = await hashPassword(pwd);
  const done = await db.transaction(async (tx) => {
    // Le code reçu prouve aussi l'adresse. Condition sur l'ancien mot de passe : un code ne sert qu'une fois.
    const [row] = await tx
      .update(users)
      .set({ passwordHash, failedLogins: 0, lockedUntil: null, emailToConfirm: false, emailCodeHash: null, emailCodeExpiresAt: null, emailCodeTries: 0 })
      .where(and(eq(users.id, u.id), eq(users.passwordHash, u.passwordHash)))
      .returning();
    if (row) {
      await tx.delete(sessions).where(eq(sessions.userId, u.id));
      await tx.delete(passkeys).where(eq(passkeys.userId, u.id));
    }
    return row;
  });
  if (!done) throw new AppError("Ce code a déjà servi. Demandez-en un nouveau.", "conflict");
  await silenceDevices(u.id);
  // Next.js refait la page dans la réponse : le formulaire doit rester en place jusqu'à l'ouverture de la suite (`useGo`).
  const jar = await cookies();
  jar.set(COOKIE, jar.get(COOKIE)!.value, { httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "lax", path: "/", maxAge: 10 });
  after(() => deliver(done, "Votre mot de passe BTP IA a changé", "Votre mot de passe vient d'être changé, et tous vos appareils ont été déconnectés.\n\nCe n'était pas vous ? Changez-le tout de suite avec « Mot de passe oublié » sur la page de connexion, puis changez aussi celui de votre boîte mail."));
  return done;
}
