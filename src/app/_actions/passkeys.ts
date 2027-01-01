"use server";
import { headers } from "next/headers";
import type { AuthenticationResponseJSON, RegistrationResponseJSON } from "@simplewebauthn/server";
import { refresh } from "next/cache";
import { requireUser } from "@/server/auth/session";
import { verifyPassword } from "@/server/auth/password";
import { AppError } from "@/server/lib/errors";
import { rateLimit } from "@/server/lib/rate-limit";
import { addOptions, alreadyHere, finishAdd, finishPasskeyLogin, loginOptions, removePasskey } from "@/server/services/passkeys";
import { askEmailCode } from "@/server/services/email-confirm";
import { openSession } from "@/server/services/enter";
import { safeNext, str, type ActionState } from "@/lib/forms";

const safely = async <T>(fn: () => Promise<T>): Promise<T | { error: string }> => {
  try {
    return await fn();
  } catch (e) {
    if (e instanceof AppError) return { error: e.message };
    throw e;
  }
};
const SLOW = "Trop de tentatives. Réessayez dans 15 minutes.";
const slowDown = async () => !(await rateLimit(`passkey-ip:${(await headers()).get("x-forwarded-for")?.split(",")[0] ?? "local"}`, 60, 15 * 60_000));

export async function passkeyLoginStartAction() {
  if (await slowDown()) return { error: SLOW };
  return safely(async () => ({ options: await loginOptions() }));
}
export async function passkeyLoginAction(r: AuthenticationResponseJSON, next: string) {
  if (await slowDown()) return { error: SLOW };
  return safely(async () => {
    const u = await finishPasskeyLogin(r);
    await askEmailCode(u);
    // L'appareil a vérifié la personne et prouvé qu'il est le bon : deux preuves, comme avec le code de l'application.
    return openSession(u, safeNext(String(next)), true);
  });
}

/** Une session ouverte depuis plus de dix minutes ne suffit pas : le mot de passe est redemandé. */
const JUST_IN = 10 * 60_000;
export async function passkeyAddStartAction(password?: string) {
  const s = await requireUser();
  if (Date.now() - s.s.createdAt.getTime() > JUST_IN) {
    if (!password) return { error: "Écrivez votre mot de passe pour confirmer." };
    if (!(await rateLimit(`passkey-pwd:${s.u.id}`, 8, 15 * 60_000))) return { error: SLOW };
    if (!(await verifyPassword(s.u.passwordHash, String(password)))) return { error: "Mot de passe incorrect" };
  }
  return safely(async () => ({ options: await addOptions(s.u) }));
}
export async function passkeyAddAction(r: RegistrationResponseJSON) {
  const s = await requireUser();
  return safely(async () => {
    await finishAdd(s.u, r);
    refresh();
    return { ok: true };
  });
}
export async function passkeyHereAction() {
  await alreadyHere((await requireUser()).u);
}
export async function passkeyRemoveAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const s = await requireUser();
  await removePasskey(s.u.id, str(fd, "id") ?? "");
  refresh();
  return { ok: "Retiré. Cet appareil demandera le mot de passe." };
}
