import "server-only";
import { timingSafeEqual } from "node:crypto";
import { cookies } from "next/headers";
import { sendEmail } from "../integrations/email";
import { sign } from "../lib/crypto";
import { rateLimit } from "../lib/rate-limit";
import type { users } from "../db/schema";
import { resetReady } from "./password-reset";

/**
 * Second contrôle par email (remarque 4) : un code à 6 chiffres, demandé seulement sur un nouvel appareil,
 * à la place de l'application d'authentification. Tant que l'envoi d'emails n'est pas en service, rien ne change.
 */
type User = Pick<typeof users.$inferSelect, "id" | "email" | "name" | "passwordHash">;
export const loginCodeReady = () => resetReady();

const STEP = 15 * 60_000;
const DEVICE_DAYS = 90;

// Le code dépend de la session en cours, connue du serveur seul : il ne sert qu'au navigateur qui l'a demandé.
const codeAt = (u: User, sessionId: string, step: number) =>
  String(Buffer.from(sign(`login-code:${u.id}:${u.email}:${u.passwordHash}:${sessionId}:${step}`), "base64url").readUIntBE(0, 6) % 1_000_000).padStart(6, "0");

/** `limit` : trop de demandes. `failed` : l'email n'est pas parti. */
export async function sendLoginCode(u: User, sessionId: string): Promise<"sent" | "limit" | "failed"> {
  if (!(await rateLimit(`login-code:${u.id}`, 6, 3_600_000))) return "limit";
  const code = codeAt(u, sessionId, Math.floor(Date.now() / STEP));
  const r = await sendEmail({
    to: u.email,
    subject: `${code} : votre code BTP IA`,
    text: `Bonjour ${u.name.split(" ")[0]},\n\nVotre code pour entrer dans BTP IA sur ce nouvel appareil : ${code}\n\nIl est valable 15 minutes. Ne le donnez à personne, l'équipe BTP IA ne vous le demandera jamais.\n\nCe n'est pas vous ? Quelqu'un connaît votre mot de passe : changez-le dans Paramètres > Sécurité du compte.\n\nL'équipe BTP IA`,
    timeoutMs: 8000,
  }).catch((e) => ({ sent: false as const, reason: String((e as Error).message) }));
  if (!r.sent) console.error("[connexion] code non parti", u.id, r.reason);
  return r.sent ? "sent" : "failed";
}

/** Le code du quart d'heure précédent reste accepté : il a pu être envoyé juste avant le changement. */
export function checkLoginCode(u: User, sessionId: string, raw: string) {
  const code = Buffer.from(raw.replace(/\s/g, ""));
  const now = Math.floor(Date.now() / STEP);
  return [now, now - 1].some((s) => {
    const good = Buffer.from(codeAt(u, sessionId, s));
    return code.length === good.length && timingSafeEqual(code, good);
  });
}

// ---------- Appareil déjà vérifié ----------

const cookieName = (u: User) => `btp_device_${u.id.slice(0, 8)}`;
/** Le mot de passe entre dans l'empreinte : le changer oublie tous les appareils. */
const deviceSign = (u: User, until: string) => sign(`device:${u.id}:${u.passwordHash}:${until}`);

export async function trustDevice(u: User) {
  const until = String(Date.now() + DEVICE_DAYS * 86_400_000);
  (await cookies()).set(cookieName(u), `${until}.${deviceSign(u, until)}`, { httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "lax", path: "/", maxAge: DEVICE_DAYS * 86_400 });
}

export async function deviceTrusted(u: User) {
  const [until, sig] = ((await cookies()).get(cookieName(u))?.value ?? "").split(".");
  if (!until || !sig || !(Number(until) > Date.now())) return false;
  const a = Buffer.from(sig), b = Buffer.from(deviceSign(u, until));
  return a.length === b.length && timingSafeEqual(a, b);
}
