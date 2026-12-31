import "server-only";
import { randomBytes } from "node:crypto";
import { cookies, headers } from "next/headers";
import { generateAuthenticationOptions, generateRegistrationOptions, verifyAuthenticationResponse, verifyRegistrationResponse, type AuthenticationResponseJSON, type AuthenticatorTransport, type RegistrationResponseJSON } from "@simplewebauthn/server";
import { and, eq } from "drizzle-orm";
import { db } from "../db";
import { passkeys, users } from "../db/schema";
import { sharedAccount } from "../auth/session";
import { sign, verifySignature } from "../lib/crypto";
import { AppError } from "../lib/errors";
import { nativeApp } from "../lib/native";
import { rateLimit } from "../lib/rate-limit";
import { deviceName } from "./devices";

/**
 * Entrer avec le visage, l'empreinte ou le code de l'appareil (clés d'accès, WebAuthn, D-085).
 * L'appareil garde la clé secrète et contrôle la personne lui-même ; le serveur ne reçoit qu'une signature.
 * Le mot de passe marche toujours : perdre une clé ne ferme jamais un compte.
 */
type User = typeof users.$inferSelect;
const ASK = "btp_passkey_ask";
/** Appareil où l'entrée rapide est activée : prénom affiché sur la page de connexion. */
const DEVICE = "btp_passkey";
const MINUTES = 5;
const MAX_KEYS = 10;

const site = () => new URL(process.env.APP_URL || "http://localhost:3000");
const secure = process.env.NODE_ENV === "production";

/**
 * Une clé ne vaut que pour une adresse : celle de APP_URL, pas les aperçus. Dans les applications iPhone et Android, le système
 * ne l'accorde qu'une fois l'application signée et associée au site : proposée seulement dans le navigateur d'ici là.
 */
export async function passkeysOn() {
  return !(await nativeApp()) && (await headers()).get("host") === site().host;
}
/** Prénom si cet appareil a l'entrée rapide, sinon null. */
export const quickName = async () => ((await passkeysOn()) ? (await cookies()).get(DEVICE)?.value || null : null);
const remember = async (u: User) => void (await cookies()).set(DEVICE, u.name.trim().split(/\s+/)[0].slice(0, 40) || "vous", { httpOnly: true, secure, sameSite: "lax", path: "/", maxAge: 60 * 60 * 24 * 365 });
export const forgetQuick = async () => void (await cookies()).delete(DEVICE);

/** Défi gardé signé dans ce navigateur, pour un seul usage et un seul but. */
async function ask(purpose: string) {
  const challenge = randomBytes(32).toString("base64url"), until = Date.now() + MINUTES * 60_000;
  const data = `${challenge}.${until}`;
  (await cookies()).set(ASK, `${data}.${sign(`passkey:${purpose}:${data}`)}`, { httpOnly: true, secure, sameSite: "strict", path: "/", maxAge: MINUTES * 60 });
  return new Uint8Array(Buffer.from(challenge, "base64url"));
}
async function answered(purpose: string) {
  const jar = await cookies();
  const [challenge, until, sig] = (jar.get(ASK)?.value ?? "").split(".");
  jar.delete(ASK);
  if (!challenge || !sig || !verifySignature(`passkey:${purpose}:${challenge}.${until}`, sig) || Number(until) < Date.now() || !(await rateLimit(`passkey-ask:${challenge}`, 1, MINUTES * 60_000)))
    throw new AppError("La demande a expiré. Réessayez.", "invalid");
  return challenge;
}

export async function loginOptions() {
  if (!(await passkeysOn())) throw new AppError("Entrez avec votre mot de passe", "conflict");
  return generateAuthenticationOptions({ rpID: site().hostname, userVerification: "required", challenge: await ask("login") });
}

export async function finishPasskeyLogin(r: AuthenticationResponseJSON): Promise<User> {
  const expectedChallenge = await answered("login");
  const gone = new AppError("L'entrée rapide n'est plus active sur cet appareil. Entrez avec votre mot de passe.", "invalid");
  const [row] = typeof r?.id === "string" ? await db.select({ k: passkeys, u: users }).from(passkeys).innerJoin(users, eq(users.id, passkeys.userId)).where(eq(passkeys.credentialId, r.id)) : [];
  if (!row) {
    await forgetQuick();
    throw gone;
  }
  const v = await verifyAuthenticationResponse({
    response: r, expectedChallenge, expectedOrigin: site().origin, expectedRPID: site().hostname, requireUserVerification: true,
    credential: { id: row.k.credentialId, publicKey: new Uint8Array(Buffer.from(row.k.publicKey, "base64url")), counter: row.k.counter, transports: row.k.transports as AuthenticatorTransport[] },
  }).catch(() => null);
  if (!v?.verified) throw new AppError("L'appareil n'a pas été reconnu. Entrez avec votre mot de passe.", "invalid");
  await db.update(passkeys).set({ counter: v.authenticationInfo.newCounter, lastUsedAt: new Date() }).where(eq(passkeys.id, row.k.id));
  await remember(row.u);
  return row.u;
}

export const listPasskeys = (userId: string) => db.select({ id: passkeys.id, device: passkeys.device, createdAt: passkeys.createdAt, lastUsedAt: passkeys.lastUsedAt }).from(passkeys).where(eq(passkeys.userId, userId)).orderBy(passkeys.createdAt);

/** À proposer juste après le mot de passe : pas sur un compte prêté, ni là où c'est déjà fait. */
export const offerPasskey = async (u: User) => !sharedAccount(u.email) && (await passkeysOn()) && !(await quickName());

export async function addOptions(u: User) {
  if (sharedAccount(u.email)) throw new AppError("Ce compte est partagé : l'entrée rapide n'y est pas proposée", "conflict");
  if (!(await passkeysOn())) throw new AppError("L'entrée rapide n'est pas disponible ici", "conflict");
  const mine = await db.select({ id: passkeys.credentialId, transports: passkeys.transports }).from(passkeys).where(eq(passkeys.userId, u.id));
  if (mine.length >= MAX_KEYS) throw new AppError("Vous avez déjà 10 appareils. Retirez-en un dans Paramètres, Sécurité.", "limit");
  return generateRegistrationOptions({
    rpName: "BTP IA", rpID: site().hostname, userName: u.email, userDisplayName: u.name, userID: new Uint8Array(Buffer.from(u.id)), challenge: await ask(`add:${u.id}`), attestationType: "none",
    excludeCredentials: mine.map((k) => ({ id: k.id, transports: k.transports as AuthenticatorTransport[] })),
    authenticatorSelection: { residentKey: "required", userVerification: "required", authenticatorAttachment: "platform" },
  });
}

export async function finishAdd(u: User, r: RegistrationResponseJSON) {
  const expectedChallenge = await answered(`add:${u.id}`);
  const v = await verifyRegistrationResponse({ response: r, expectedChallenge, expectedOrigin: site().origin, expectedRPID: site().hostname, requireUserVerification: true }).catch(() => null);
  if (!v?.verified || !v.registrationInfo) throw new AppError("L'appareil n'a pas répondu comme prévu. Réessayez.", "invalid");
  const c = v.registrationInfo.credential;
  const device = deviceName((await headers()).get("user-agent"));
  await db.insert(passkeys).values({ userId: u.id, credentialId: c.id, publicKey: Buffer.from(c.publicKey).toString("base64url"), counter: c.counter, transports: c.transports ?? [], device });
  await remember(u);
}
/** L'appareil dit avoir déjà une clé de ce compte (trousseau partagé) : il ne reste qu'à la proposer ici. */
export async function alreadyHere(u: User) {
  if ((await listPasskeys(u.id)).length) await remember(u);
}

export async function removePasskey(userId: string, id: string) {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return;
  await db.delete(passkeys).where(and(eq(passkeys.id, id), eq(passkeys.userId, userId)));
  if (!(await listPasskeys(userId)).length) await forgetQuick();
}
