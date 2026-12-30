import "server-only";
import { isTesterEmail } from "../lib/testers";
import { cookies, headers } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { and, eq, gt } from "drizzle-orm";
import { cache } from "react";
import { db } from "../db";
import { memberships, sessions, users } from "../db/schema";
import { randomToken, sha256 } from "../lib/crypto";
import { loadCtx, type Ctx } from "../permissions";
import { AppError } from "../lib/errors";
import { emailBlocked } from "../services/email-confirm";
import { loginCodeReady } from "../services/login-code";
import { THEME_COOKIE, asTheme, type Theme } from "@/lib/theme";
import { MFA_REQUIRED_ROLES, type Role } from "../permissions/catalog";

const COOKIE = "btp_session";
/** Appareil déjà connecté une fois : il retrouve la connexion, pas les questions de bienvenue. */
const KNOWN = "btp_known";
const TTL_MS = 1000 * 60 * 60 * 24 * 14;

export async function createSession(userId: string, companyId: string | null, mfaPassed: boolean) {
  const token = randomToken();
  const h = await headers();
  const [row] = await db.insert(sessions).values({
    userId,
    companyId,
    tokenHash: sha256(token),
    mfaPassed,
    userAgent: h.get("user-agent")?.slice(0, 300),
    ip: h.get("x-forwarded-for")?.split(",")[0]?.trim() ?? null,
    expiresAt: new Date(Date.now() + TTL_MS),
  }).returning({ id: sessions.id });
  (await cookies()).set(COOKIE, token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: TTL_MS / 1000,
  });
  (await cookies()).set(KNOWN, "1", { httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "lax", path: "/", maxAge: 60 * 60 * 24 * 365 });
  const [pref] = await db.select({ p: memberships.preferences }).from(memberships).where(eq(memberships.userId, userId)).limit(1);
  await rememberTheme(asTheme(pref?.p.theme));
  return row.id;
}

/** Mode sombre ou clair, lu par la page avant son premier affichage. */
export async function rememberTheme(theme: Theme) {
  (await cookies()).set(THEME_COOKIE, theme, { httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "lax", path: "/", maxAge: 60 * 60 * 24 * 365 });
}

export async function destroySession() {
  const jar = await cookies();
  const token = jar.get(COOKIE)?.value;
  if (token) await db.delete(sessions).where(eq(sessions.tokenHash, sha256(token)));
  jar.delete(COOKIE);
}

export const getSession = cache(async () => {
  const token = (await cookies()).get(COOKIE)?.value;
  if (!token) return null;
  const [row] = await db
    .select({ s: sessions, u: users })
    .from(sessions)
    .innerJoin(users, eq(users.id, sessions.userId))
    .where(and(eq(sessions.tokenHash, sha256(token)), gt(sessions.expiresAt, new Date())))
    .limit(1);
  return row ?? null;
});

export async function updateSession(patch: Partial<{ companyId: string; mfaPassed: boolean }>) {
  const s = await getSession();
  if (!s) return;
  await db.update(sessions).set(patch).where(eq(sessions.id, s.s.id));
}

/** Page de connexion qui ramène ensuite sur la page demandée (chemin interne uniquement). */
async function backTo(page: string) {
  const path = (await headers()).get("x-path") ?? "";
  return path.startsWith("/") && !path.startsWith("//") && !path.includes("\\") && path !== "/" && path.length < 500 ? `${page}?next=${encodeURIComponent(path)}` : page;
}

/**
 * Double authentification dispensée : réglage de développement, ou compte de démonstration confié aux contrôleurs
 * d'Apple et de Google, qui ne peuvent pas recevoir de code (BTP_NO_MFA_EMAILS),
 * ou fausse entreprise d'un testeur (TESTERS_PASSWORD). Jamais un compte réel.
 */
const mfaExempt = (email: string) => process.env.BTP_ALLOW_NO_MFA === "1" || sharedAccount(email);
/** Compte prêté (contrôleurs, testeurs) : son mot de passe vient des réglages, personne ne le change par email. */
export const sharedAccount = (email: string) => (process.env.BTP_NO_MFA_EMAILS ?? "").toLowerCase().split(/[\s,;]+/).filter(Boolean).includes(email.toLowerCase()) || isTesterEmail(email);

type Session = NonNullable<Awaited<ReturnType<typeof getSession>>>;
/** Rôle à protéger, sans application d'authentification ni code par email disponible : l'application est imposée. */
const mfaMissing = (ctx: Ctx, { u }: Session) => MFA_REQUIRED_ROLES.includes(ctx.role as Role) && !u.totpEnabled && !loginCodeReady() && !mfaExempt(u.email);
/** Second contrôle attendu sur cet appareil : code de l'application, ou code reçu par email. */
export const mfaPending = ({ s, u }: Session) => !s.mfaPassed && (u.totpEnabled || (loginCodeReady() && !emailBlocked(u)));
/** À la connexion : ce compte a-t-il besoin d'un second contrôle ? */
export const needsLoginCode = (u: { email: string; totpEnabled: boolean }, roles: string[]) => !u.totpEnabled && !mfaExempt(u.email) && roles.some((r) => MFA_REQUIRED_ROLES.includes(r as Role));

/** Première arrivée sur l'accueil : l'inscription guidée. Un lien précis ou un appareil connu : la connexion. */
async function entry() {
  const to = await backTo("/login");
  return to === "/login" && (await headers()).get("x-path") === "/" && !(await cookies()).has(KNOWN) ? "/signup" : to;
}

/** Contexte d'exécution de la requête (utilisateur + entreprise + permissions). Redirige si absent. */
export const requireCtx = cache(() => resolveCtx(false));
/** Même contexte, essai terminé compris : payer, exporter ou effacer ses données, rien d'autre. */
export const requireCtxEvenLocked = cache(() => resolveCtx(true));

async function resolveCtx(evenLocked: boolean): Promise<Ctx> {
  const s = await getSession();
  if (!s) redirect(await entry());
  if (mfaPending(s)) redirect(await backTo("/login/2fa"));
  if (emailBlocked(s.u)) redirect(await backTo("/signup/code"));
  let companyId = s.s.companyId;
  if (!companyId) {
    const [m] = await db.select().from(memberships).where(and(eq(memberships.userId, s.u.id), eq(memberships.status, "active"))).limit(1);
    if (!m) redirect(s.u.isPlatformAdmin ? "/admin" : "/onboarding");
    companyId = m.companyId;
    await updateSession({ companyId });
  }
  const ctx = await loadCtx(s.u.id, companyId, { evenLocked }).catch((e) => {
    if (e instanceof AppError && e.code === "suspended") redirect("/suspended");
    if (e instanceof AppError && e.code === "trial_ended") redirect("/essai-termine");
    throw e;
  });
  // 2FA obligatoire pour patrons et administrateurs : configuration imposée.
  if (mfaMissing(ctx, s)) {
    redirect("/settings/security?setup2fa=1");
  }
  return ctx;
}

/** Session ouverte, second contrôle fait ou non : la page qui le demande. */
export async function requireSession() {
  return (await getSession()) ?? redirect("/login");
}

/** Variante sans exigence de 2FA (page de configuration 2FA elle-même). */
export async function requireUser() {
  const s = await getSession();
  if (!s) redirect(await backTo("/login"));
  if (mfaPending(s)) redirect(await backTo("/login/2fa"));
  return s;
}

/** Pour les Route Handlers : contexte ou null, sans redirection. */
export async function getCtx(opts: { evenLocked?: boolean } = {}): Promise<Ctx | null> {
  const s = await getSession();
  if (!s || mfaPending(s) || emailBlocked(s.u) || !s.s.companyId) return null;
  try {
    const ctx = await loadCtx(s.u.id, s.s.companyId, opts);
    return mfaMissing(ctx, s) ? null : ctx;
  } catch {
    return null;
  }
}

export interface PlatformAdmin {
  userId: string;
  name: string;
  ip: string | null;
}

/**
 * Administration SaaS : réservée aux comptes marqués admin plateforme, 2FA obligatoire.
 * Les autres utilisateurs reçoivent une 404 (l'espace n'est pas signalé).
 */
export const requirePlatformAdmin = cache(async (): Promise<PlatformAdmin> => {
  const s = await requireUser();
  if (!s.u.isPlatformAdmin) notFound();
  if (!s.u.totpEnabled && process.env.BTP_ALLOW_NO_MFA !== "1") redirect("/settings/security?setup2fa=1");
  const h = await headers();
  return { userId: s.u.id, name: s.u.name, ip: h.get("x-forwarded-for")?.split(",")[0]?.trim() ?? null };
});
