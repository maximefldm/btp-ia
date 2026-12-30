"use server";
import { refresh } from "next/cache";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { createSession, destroySession, getSession, mfaPending, needsLoginCode, rememberTheme, requireUser, updateSession } from "@/server/auth/session";
import { acceptInvitation, authenticate, changePassword, companiesOf, saveTheme, signup, startTotpSetup, verifyTotp } from "@/server/services/accounts";
import { askEmailCode, confirmEmail, correctEmail, resendEmailCode } from "@/server/services/email-confirm";
import { checkLoginCode, deviceTrusted, loginCodeReady, sendLoginCode, trustDevice } from "@/server/services/login-code";
import { finishReset, forgetReset, startReset } from "@/server/services/password-reset";
import { verifyPassword } from "@/server/auth/password";
import { AppError } from "@/server/lib/errors";
import { rateLimit } from "@/server/lib/rate-limit";
import { list, safeNext, str, type ActionState } from "@/lib/forms";
import { isEmail, TEAM_SIZES, type FoundCompany } from "@/lib/signup";
import { searchCompanies } from "@/server/integrations/company-search";
import { asTheme } from "@/lib/theme";
import { db } from "@/server/db";
import { users } from "@/server/db/schema";
import { eq } from "drizzle-orm";
import { run } from "./run";

export async function loginAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const email = str(fd, "email") ?? "";
  const ip = (await headers()).get("x-forwarded-for")?.split(",")[0] ?? "local";
  if (!(await rateLimit(`login:${ip}:${email.toLowerCase()}`, 8, 15 * 60_000)) || !(await rateLimit(`login-ip:${ip}`, 40, 15 * 60_000))) return { error: "Trop de tentatives. Réessayez dans 15 minutes." };
  const r = await authenticate(email, str(fd, "password") ?? "");
  if (r === "locked") return { error: "Compte verrouillé temporairement après plusieurs échecs. Réessayez dans 15 minutes." };
  if (!r) return { error: "Email ou mot de passe incorrect" };
  await askEmailCode(r);
  return enter(r, safeNext(str(fd, "next")));
}

/** Identité prouvée : ouvre la session, puis demande le second facteur s'il existe. */
async function enter(u: typeof users.$inferSelect, next: string, proven = false): Promise<ActionState> {
  const list = await companiesOf(u.id);
  const companyId = list.find((c) => c.id === u.lastCompanyId)?.id ?? list[0]?.id ?? null;
  // Code reçu par email seulement sur un nouvel appareil, pour les patrons et administrateurs.
  const ask = needsLoginCode(u, list.map((c) => c.role)) && !proven && !(await deviceTrusted(u));
  const sessionId = await createSession(u.id, companyId, !u.totpEnabled && !ask);
  if (proven && !u.totpEnabled) await trustDevice(u);
  // Adresse encore à confirmer : le code de confirmation, déjà parti, suffit.
  if (ask && loginCodeReady() && !u.emailToConfirm) {
    await sendLoginCode(u, sessionId);
    return { go: `/login/2fa?next=${encodeURIComponent(next)}` };
  }
  return { go: u.totpEnabled ? `/login/2fa?next=${encodeURIComponent(next)}` : next };
}

/** Mot de passe oublié : demande d'un code (`do=send`), autre adresse (`do=other`), ou code et nouveau mot de passe. */
export async function forgotPasswordAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const ip = (await headers()).get("x-forwarded-for")?.split(",")[0] ?? "local";
  const what = str(fd, "do");
  let u: typeof users.$inferSelect;
  try {
    if (what === "other") {
      await forgetReset();
      refresh();
      return null;
    }
    if (what === "send") {
      if (!(await rateLimit(`reset-ip:${ip}`, 20, 60 * 60_000))) return { error: "Trop de demandes. Réessayez dans une heure." };
      await startReset(str(fd, "email") ?? "");
      refresh();
      return { ok: "Un code vient d'être demandé." };
    }
    if (!(await rateLimit(`reset-try-ip:${ip}`, 40, 15 * 60_000))) return { error: "Trop de tentatives. Réessayez dans 15 minutes." };
    u = await finishReset(str(fd, "code") ?? "", str(fd, "password") ?? "");
  } catch (e) {
    if (e instanceof AppError) return { error: e.message };
    throw e;
  }
  // Le code de réinitialisation vient d'arriver dans sa boîte : inutile d'en demander un second.
  return enter(u, "/", true);
}

export async function totpLoginAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const s = await getSession();
  if (!s) redirect("/login");
  if (s.s.mfaPassed) return { go: safeNext(str(fd, "next")) };
  if (!s.u.totpEnabled && !loginCodeReady()) redirect("/");
  if (!s.u.totpEnabled && str(fd, "do") === "send") {
    const r = await sendLoginCode(s.u, s.s.id);
    return r === "sent" ? { ok: "Un code vient de partir." } : { error: r === "limit" ? "Trop de codes demandés. Réessayez dans une heure." : "L'email n'est pas parti. Réessayez dans quelques minutes." };
  }
  if (!(await rateLimit(`totp:${s.u.id}`, 6, 15 * 60_000)) || !(await rateLimit(`totp-day:${s.u.id}`, 40, 86_400_000))) return { error: "Trop de tentatives. Réessayez plus tard." };
  const code = str(fd, "code") ?? "";
  if (!(s.u.totpEnabled ? await verifyTotp(s.u.id, code) : checkLoginCode(s.u, s.s.id, code))) return { error: "Ce code n'est pas le bon. Vérifiez les 6 chiffres." };
  await updateSession({ mfaPassed: true });
  if (!s.u.totpEnabled) await trustDevice(s.u);
  return { go: safeNext(str(fd, "next")) };
}

export async function signupAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const ip = (await headers()).get("x-forwarded-for")?.split(",")[0] ?? "local";
  if (!(await rateLimit(`signup:${ip}`, 5, 60 * 60_000))) return { error: "Trop d'inscriptions depuis cette adresse." };
  try {
    const size = str(fd, "teamSize");
    const { user, company } = await signup({
      name: str(fd, "name") ?? "", email: str(fd, "email") ?? "", password: str(fd, "password") ?? "", companyName: str(fd, "companyName") ?? "",
      siret: str(fd, "siret"), address: str(fd, "address"), trades: list(fd, "trades"), teamSize: TEAM_SIZES.find((s) => s === size),
    }, { confirmEmail: true });
    await createSession(user.id, company.id, true);
    await askEmailCode(user);
  } catch (e) {
    if (e instanceof AppError) return { error: e.message };
    throw e;
  }
  // requireCtx impose le code reçu par email, puis la 2FA, avant cette page quand il le faut.
  return { go: "/signup/pret" };
}

/** Un seul formulaire : le code, un nouvel envoi (`do=resend`) ou une adresse corrigée (`do=change`). */
export async function emailCodeAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const s = await requireUser();
  const next = safeNext(str(fd, "next"));
  const what = str(fd, "do");
  try {
    if (what === "resend" || what === "change") {
      const sent = what === "change" ? await correctEmail(s.u.id, str(fd, "email") ?? "") : await resendEmailCode(s.u.id);
      // L'écran montre l'adresse corrigée.
      if (sent && what === "change") refresh();
      return sent ? { ok: "Un nouveau code vient de partir." } : { go: next };
    }
    await confirmEmail(s.u.id, str(fd, "code") ?? "");
    // L'email vient de prouver que c'est la bonne personne : cet appareil est reconnu.
    if (!s.u.totpEnabled) {
      await updateSession({ mfaPassed: true });
      await trustDevice(s.u);
    }
  } catch (e) {
    if (e instanceof AppError) return { error: e.message };
    throw e;
  }
  return { go: next };
}

/** Pendant l'inscription, donc sans compte : débit limité par adresse, données publiques de l'État seulement. */
export async function findCompanyAction(raw: string): Promise<FoundCompany[]> {
  const q = typeof raw === "string" ? raw.trim().slice(0, 100) : "";
  if (q.length < 3) return [];
  const ip = (await headers()).get("x-forwarded-for")?.split(",")[0] ?? "local";
  if (!(await rateLimit(`company-search:${ip}`, 80, 10 * 60_000))) return [];
  return searchCompanies(q);
}

export async function logoutAction() {
  await destroySession();
  redirect("/login");
}

export async function setThemeAction(raw: string) {
  const theme = asTheme(raw);
  await rememberTheme(theme);
  const s = await getSession();
  if (s) await saveTheme(s.u.id, theme);
}

export async function switchCompanyAction(fd: FormData) {
  const s = await requireUser();
  const id = str(fd, "companyId");
  const list = await companiesOf(s.u.id);
  if (!id || !list.some((c) => c.id === id)) return;
  await updateSession({ companyId: id });
  await db.update(users).set({ lastCompanyId: id }).where(eq(users.id, s.u.id));
  redirect("/");
}

export async function startTotpAction(): Promise<{ secret: string; qr: string; uri: string } | { error: string }> {
  const s = await requireUser();
  if (s.u.totpEnabled) return { error: "La double authentification est déjà active" };
  const { secret, uri } = await startTotpSetup(s.u.id, s.u.email);
  const QRCode = await import("qrcode");
  return { secret, uri, qr: await QRCode.toDataURL(uri, { margin: 1, width: 220 }) };
}

export async function confirmTotpAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const s = await requireUser();
  if (!(await verifyTotp(s.u.id, str(fd, "code") ?? "", true))) return { error: "Code invalide, réessayez" };
  await updateSession({ mfaPassed: true });
  return { go: str(fd, "next") === "/signup/pret" ? "/signup/pret" : "/" };
}

/** Passer de l'application d'authentification au code par email. L'appareil a déjà fourni un code valable (requireUser). */
export async function emailInsteadOfAppAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const s = await requireUser();
  if (mfaPending(s) || !loginCodeReady()) return { error: "Le code par email n'est pas encore en service" };
  if (!(await rateLimit(`totp-off:${s.u.id}`, 5, 15 * 60_000))) return { error: "Trop de tentatives. Réessayez plus tard." };
  if (!(await verifyPassword(s.u.passwordHash, str(fd, "password") ?? ""))) return { error: "Mot de passe incorrect" };
  await db.update(users).set({ totpEnabled: false, totpSecretEnc: null }).where(eq(users.id, s.u.id));
  await trustDevice(s.u);
  refresh();
  return { ok: "C'est fait : le code arrivera par email." };
}

export async function changePasswordAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const s = await requireUser();
  return run(async () => {
    await changePassword(s.u.id, str(fd, "current") ?? "", str(fd, "next") ?? "", s.s.id);
    return "Mot de passe modifié. Vos autres appareils sont déconnectés.";
  });
}

export async function acceptInviteAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const s = await requireUser();
  let companyId: string;
  try {
    ({ companyId } = await acceptInvitation(str(fd, "token") ?? "", s.u.id));
  } catch (e) {
    if (e instanceof AppError) return { error: e.message };
    throw e;
  }
  await updateSession({ companyId });
  redirect("/");
}

/** Invité sans compte : création du compte personnel puis rattachement à l'entreprise. */
export async function registerInvitedAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const { getInvitation } = await import("@/server/services/accounts");
  const { hashPassword } = await import("@/server/auth/password");
  const token = str(fd, "token") ?? "";
  const ip = (await headers()).get("x-forwarded-for")?.split(",")[0] ?? "local";
  if (!(await rateLimit(`invite:${ip}`, 30, 10 * 60_000))) return { error: "Trop d'essais. Réessayez dans 10 minutes." };
  const inv = await getInvitation(token);
  if (!inv) return { error: "Invitation invalide ou expirée" };
  const pwd = str(fd, "password") ?? "";
  if (pwd.length < 10) return { error: "Mot de passe : 10 caractères minimum" };
  const name = str(fd, "name");
  if (!name) return { error: "Indiquez votre nom" };
  const email = inv.inv.email ?? (str(fd, "email") ?? "").toLowerCase();
  if (!isEmail(email)) return { error: "Cette adresse email semble incomplète. Exemple : vous@exemple.fr" };
  const [exists] = await db.select({ id: users.id }).from(users).where(eq(users.email, email));
  if (exists) return { error: "Un compte existe déjà pour cet email : connectez-vous pour accepter l'invitation" };
  const [u] = await db.insert(users).values({ email, name, passwordHash: await hashPassword(pwd), emailToConfirm: !inv.inv.email }).returning();
  const { companyId } = await acceptInvitation(token, u.id);
  await createSession(u.id, companyId, true);
  // Adresse donnée par la personne elle-même : un code la confirme, si l'envoi d'emails est en service.
  await askEmailCode(u);
  return { go: "/" };
}

export async function createCompanyAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const s = await requireUser();
  const { createCompanyForUser } = await import("@/server/services/accounts");
  let id: string;
  try {
    id = (await createCompanyForUser(s.u.id, str(fd, "companyName") ?? "")).id;
  } catch (e) {
    if (e instanceof AppError) return { error: e.message };
    throw e;
  }
  await updateSession({ companyId: id });
  redirect("/");
}

export async function deleteAccountAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const s = await requireUser();
  if (!(await rateLimit(`delete-account:${s.u.id}`, 5, 60 * 60_000))) return { error: "Trop de tentatives. Réessayez plus tard." };
  const res = await run(async () => {
    const { deleteMyAccount } = await import("@/server/services/gdpr");
    await deleteMyAccount(s.u.id, str(fd, "password") ?? "", str(fd, "confirm") ?? "");
  });
  if (res?.error) return res;
  await destroySession();
  redirect("/login");
}
