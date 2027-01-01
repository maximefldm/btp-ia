import "server-only";
import { randomInt } from "node:crypto";
import { assertQuota } from "./support";
import { z } from "zod";
import { and, eq, gt, isNull, like, ne, or, sql } from "drizzle-orm";
import { generateSecret, generateURI, verify } from "otplib";
import { db, withSystem, withTenant } from "../db";
import { automations, clients, companies, invitations, memberships, pushSubscriptions, resourceShares, passkeys, sessions, users, workers, type CompanySettings } from "../db/schema";
import { hashPassword, verifyPassword } from "../auth/password";
import { decrypt, encrypt, randomToken, sha256 } from "../lib/crypto";
import { AppError } from "../lib/errors";
import { inDays, onTrial, TRIAL_DAYS } from "../lib/trial";
import { requirePerm, type Ctx } from "../permissions";
import type { Role } from "../permissions/catalog";
import { record } from "../events/record";
import { DEFAULT_AUTOMATIONS } from "./automations";
import { mutate, parse } from "./_base";
import { acceptTerms } from "./terms";
import { TRUST_KEYS } from "@/lib/assistant-trust";
import type { Theme } from "@/lib/theme";
import { readProfile, TEAM_SIZES } from "@/lib/signup";

export const password = z.string().min(10, "10 caractères minimum").max(200);
export const signupInput = z.object({
  name: z.string().trim().min(2).max(120),
  email: z.string().trim().toLowerCase().pipe(z.email()),
  password,
  companyName: z.string().trim().min(2).max(200),
  siret: z.string().regex(/^\d{14}$/).nullish(),
  address: z.string().trim().max(300).nullish(),
  trades: z.array(z.string().trim().min(1).max(60)).max(30).default([]),
  teamSize: z.enum(TEAM_SIZES).nullish(),
});

/** Création d'un compte patron + entreprise. Aucune donnée obligatoire au-delà : l'onboarding complète plus tard. */
export async function signup(input: z.input<typeof signupInput>, opts: { unlimited?: boolean; confirmEmail?: boolean; terms?: { ip: string } } = {}) {
  const data = parse(signupInput, input);
  const [existing] = await db.select({ id: users.id }).from(users).where(eq(users.email, data.email));
  if (existing) throw new AppError("Un compte existe déjà avec cet email", "conflict");
  const passwordHash = await hashPassword(data.password);
  return db.transaction(async (tx) => {
    const [u] = await tx.insert(users).values({ email: data.email, name: data.name, passwordHash, emailToConfirm: !!opts.confirmEmail }).returning();
    const settings: CompanySettings = { defaultVatRate: 20, paymentTermsDays: 30, dailyBriefHour: 7, quotePrefix: "DEV", invoicePrefix: "FA", onboarding: { answers: data.teamSize ? { teamSize: data.teamSize } : {} } };
    const [c] = await tx.insert(companies).values({ name: data.companyName, siret: data.siret || null, address: data.address || null, trades: data.trades, settings, trialEndsAt: opts.unlimited ? null : inDays(TRIAL_DAYS) }).returning();
    await tx.insert(memberships).values({ companyId: c.id, userId: u.id, role: "owner" });
    await tx.update(users).set({ lastCompanyId: c.id }).where(eq(users.id, u.id));
    return { user: u, company: c };
  }).then(async (r) => {
    // Automatisations par défaut (désactivables) et fiche intervenant du patron.
    await withTenant(r.company.id, async (tx) => {
      await tx.insert(automations).values(DEFAULT_AUTOMATIONS.map((a) => ({ ...a, conditions: a.conditions ?? [], companyId: r.company.id, system: true, createdBy: r.user.id })) as (typeof automations.$inferInsert)[]);
      const [m] = await tx.select().from(memberships).where(and(eq(memberships.userId, r.user.id), eq(memberships.companyId, r.company.id)));
      await tx.insert(workers).values({ companyId: r.company.id, membershipId: m.id, firstName: data.name.split(" ")[0], lastName: data.name.split(" ").slice(1).join(" "), jobTitle: "Gérant", email: data.email });
      if (opts.terms) await acceptTerms(tx, { companyId: r.company.id, userId: r.user.id, context: "signup", ip: opts.terms.ip });
    });
    return r;
  });
}

/** Utilisateur existant (invité ailleurs ou sans entreprise) qui crée sa propre entreprise. */
export async function createCompanyForUser(userId: string, companyName: string, ip: string) {
  const name = parse(z.string().trim().min(2).max(200), companyName);
  const [u] = await db.select().from(users).where(eq(users.id, userId));
  if (!u) throw new AppError("Compte introuvable", "not_found");
  const settings: CompanySettings = { defaultVatRate: 20, paymentTermsDays: 30, dailyBriefHour: 7, quotePrefix: "DEV", invoicePrefix: "FA" };
  // Un seul essai par patron : une seconde entreprise finit l'essai de la première, sauf si celle-ci est abonnée.
  const own = await withSystem((tx) => tx.select({ end: companies.trialEndsAt }).from(companies).innerJoin(memberships, eq(memberships.companyId, companies.id)).where(and(eq(memberships.userId, userId), eq(memberships.role, "owner"), onTrial)));
  const trialEndsAt = own.reduce((a, r) => (r.end! < a ? r.end! : a), inDays(TRIAL_DAYS));
  const [c] = await db.insert(companies).values({ name, settings, trialEndsAt }).returning();
  const [m] = await db.insert(memberships).values({ companyId: c.id, userId, role: "owner" }).returning();
  await withTenant(c.id, async (tx) => {
    await tx.insert(automations).values(DEFAULT_AUTOMATIONS.map((a) => ({ ...a, conditions: a.conditions ?? [], companyId: c.id, system: true, createdBy: userId })) as (typeof automations.$inferInsert)[]);
    await tx.insert(workers).values({ companyId: c.id, membershipId: m.id, firstName: u.name.split(" ")[0], lastName: u.name.split(" ").slice(1).join(" "), jobTitle: "Gérant", email: u.email });
    await acceptTerms(tx, { companyId: c.id, userId, context: "company", ip });
  });
  return c;
}

/** Vérification des identifiants ; temps constant approximatif même si l'email est inconnu. */
const MAX_FAILED_LOGINS = 10;
const LOCK_MS = 15 * 60_000;

/**
 * Vérifie l'identifiant. Après 10 échecs consécutifs, le compte est verrouillé 15 minutes
 * (même avec le bon mot de passe). Le hachage est calculé dans tous les cas : temps de réponse constant.
 */
export async function authenticate(email: string, pwd: string) {
  const [u] = await db.select().from(users).where(eq(users.email, email.trim().toLowerCase()));
  const ok = await verifyPassword(u?.passwordHash ?? "$argon2id$v=19$m=19456,t=2,p=1$c29tZXNhbHQ$ZmFrZWhhc2hmYWtlaGFzaGZha2VoYXNo", pwd);
  if (!u) return null;
  if (u.lockedUntil && u.lockedUntil > new Date()) return "locked" as const;
  if (!ok) {
    const failed = u.failedLogins + 1;
    await db
      .update(users)
      .set(failed >= MAX_FAILED_LOGINS ? { failedLogins: 0, lockedUntil: new Date(Date.now() + LOCK_MS) } : { failedLogins: failed })
      .where(eq(users.id, u.id));
    return failed >= MAX_FAILED_LOGINS ? ("locked" as const) : null;
  }
  if (u.failedLogins || u.lockedUntil) await db.update(users).set({ failedLogins: 0, lockedUntil: null }).where(eq(users.id, u.id));
  return u;
}

export async function companiesOf(userId: string) {
  return db
    .select({ id: companies.id, name: companies.name, role: memberships.role })
    .from(memberships)
    .innerJoin(companies, eq(companies.id, memberships.companyId))
    .where(and(eq(memberships.userId, userId), eq(memberships.status, "active"), eq(companies.status, "active")));
}

// ---------- 2FA (TOTP) ----------

export async function startTotpSetup(userId: string, email: string) {
  const secret = generateSecret();
  await db.update(users).set({ totpSecretEnc: encrypt(secret), totpEnabled: false }).where(eq(users.id, userId));
  return { secret, uri: generateURI({ issuer: "BTP IA", label: email, secret }) };
}

export async function verifyTotp(userId: string, token: string, enable = false) {
  const [u] = await db.select().from(users).where(eq(users.id, userId));
  if (!u?.totpSecretEnc) return false;
  const res = await verify({ secret: decrypt(u.totpSecretEnc), token: token.replace(/\s/g, "") });
  if (res.valid && enable) await db.update(users).set({ totpEnabled: true }).where(eq(users.id, userId));
  return res.valid;
}

/** Les autres appareils sont déconnectés : un téléphone perdu ne garde pas l'accès. */
export async function changePassword(userId: string, current: string, next: string, keepSessionId: string) {
  const [u] = await db.select().from(users).where(eq(users.id, userId));
  if (!u || !(await verifyPassword(u.passwordHash, current))) throw new AppError("Mot de passe actuel incorrect", "forbidden");
  const passwordHash = await hashPassword(parse(password, next));
  await db.transaction(async (tx) => {
    await tx.update(users).set({ passwordHash }).where(eq(users.id, userId));
    await tx.delete(sessions).where(and(eq(sessions.userId, userId), ne(sessions.id, keepSessionId)));
    await tx.delete(passkeys).where(eq(passkeys.userId, userId));
  });
  await silenceDevices(userId);
}

/** Les appareils déconnectés ne sonnent plus. L'application se réinscrit seule à sa prochaine ouverture, si elle est encore connectée. */
export const silenceDevices = (userId: string) =>
  withSystem((tx) => tx.delete(pushSubscriptions).where(and(eq(pushSubscriptions.userId, userId), or(...["voip:%", "fcm:%", "apns:%"].map((k) => like(pushSubscriptions.endpoint, k))))));

// ---------- Invitations (multi-entreprises) ----------

export const inviteInput = z.object({
  // Sans email : la personne donne la sienne en s'inscrivant. Jamais pour un administrateur ni un client.
  email: z.string().trim().toLowerCase().pipe(z.email("Cette adresse email semble incomplète")).nullish(),
  role: z.enum(["admin", "office", "site_manager", "worker", "subcontractor", "client"]),
  siteIds: z.array(z.uuid()).max(100).default([]),
  workerId: z.uuid().nullish(),
  clientId: z.uuid().nullish(),
});

export async function inviteMember(ctx: Ctx, input: z.input<typeof inviteInput>) {
  requirePerm(ctx, "admin.users");
  const data = parse(inviteInput, input);
  if (!data.email && ["admin", "client"].includes(data.role)) throw new AppError("Indiquez l'adresse email de cette personne", "invalid");
  if (data.role === "admin" && ctx.role !== "owner") throw new AppError("Seul le patron peut inviter un administrateur", "forbidden");
  if (data.role === "client") {
    if (!data.clientId) throw new AppError("Choisissez la fiche client à relier au portail", "invalid");
    const [c] = await withTenant(ctx.companyId, (tx) => tx.select({ id: clients.id }).from(clients).where(and(eq(clients.id, data.clientId!), isNull(clients.deletedAt))));
    if (!c) throw new AppError("Client introuvable", "not_found");
  }
  if (data.role !== "client") await assertQuota(ctx.companyId, "users");
  const token = inviteCode();
  if (data.workerId) {
    const [w] = await withTenant(ctx.companyId, (tx) => tx.select({ m: workers.membershipId }).from(workers).where(and(eq(workers.id, data.workerId!), isNull(workers.deletedAt))));
    if (!w) throw new AppError("Intervenant introuvable", "not_found");
    // Une seule invitation valable par personne : la nouvelle remplace l'ancienne.
    await db.delete(invitations).where(and(eq(invitations.companyId, ctx.companyId), eq(invitations.workerId, data.workerId), isNull(invitations.acceptedAt)));
  }
  const [inv] = await db
    .insert(invitations)
    .values({ companyId: ctx.companyId, email: data.email ?? null, workerId: data.workerId ?? null, role: data.role, tokenHash: sha256(token), invitedBy: ctx.userId, siteIds: data.siteIds, clientId: data.role === "client" ? data.clientId : null, expiresAt: new Date(Date.now() + 7 * 86400000) })
    .returning();
  await withTenant(ctx.companyId, (tx) => record(tx, ctx, { type: "member.invited", entityType: "invitation", entityId: inv.id, payload: { email: data.email, role: data.role, workerId: data.workerId } }));
  // Le lien est renvoyé à l'interface : aucun email n'est envoyé tant qu'aucun fournisseur n'est configuré.
  return { invitation: inv, code: token, link: `${process.env.APP_URL ?? ""}/invite/${token}` };
}

/** Code de 10 signes, sans ceux qui se confondent (0 et O, 1 et I). Le même sert au lien, au QR et à la saisie à la main ; essais limités par adresse. */
const CODE_SIGNS = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const inviteCode = () => Array.from({ length: 10 }, () => CODE_SIGNS[randomInt(CODE_SIGNS.length)]).join("");
/** Tapé en minuscules, avec un tiret ou une espace : c'est le même code. Les liens d'avant (43 signes) restent valables. */
const cleanCode = (raw: string) => { const c = raw.replace(/[\s-]/g, "").toUpperCase(); return c.length === 10 ? c : raw; };

export async function getInvitation(raw: string) {
  const token = cleanCode(raw);
  const [inv] = await db
    .select({ inv: invitations, companyName: companies.name })
    .from(invitations)
    .innerJoin(companies, eq(companies.id, invitations.companyId))
    .where(and(eq(invitations.tokenHash, sha256(token)), isNull(invitations.acceptedAt), gt(invitations.expiresAt, new Date())));
  return inv ?? null;
}

/** Acceptation : rattache le compte existant (ou nouveau) à l'entreprise, sans recréer de compte. */
export async function acceptInvitation(token: string, userId: string) {
  const found = await getInvitation(token);
  if (!found) throw new AppError("Invitation invalide ou expirée", "not_found");
  const { inv } = found;
  const [u] = await db.select().from(users).where(eq(users.id, userId));
  if (!u || (inv.email && u.email !== inv.email)) throw new AppError("Cette invitation est destinée à une autre adresse email", "forbidden");
  const [owner] = await db.select({ id: memberships.id }).from(memberships).where(and(eq(memberships.companyId, inv.companyId), eq(memberships.userId, userId), eq(memberships.role, "owner"), eq(memberships.status, "active")));
  if (owner) throw new AppError("Vous êtes déjà le patron de cette entreprise", "conflict");
  // Une invitation sert une seule fois, même ouverte par deux personnes en même temps.
  const [mine] = await db.update(invitations).set({ acceptedAt: new Date() }).where(and(eq(invitations.id, inv.id), isNull(invitations.acceptedAt))).returning({ id: invitations.id });
  if (!mine) throw new AppError("Cette invitation a déjà été utilisée", "conflict");
  const [m] = await db
    .insert(memberships)
    .values({ companyId: inv.companyId, userId, role: inv.role })
    .onConflictDoUpdate({ target: [memberships.companyId, memberships.userId], set: { role: inv.role, status: "active" } })
    .returning();
  await withTenant(inv.companyId, async (tx) => {
    if (["worker", "subcontractor", "site_manager", "office"].includes(inv.role)) {
      // Personne qui revient : sa fiche d'avant est reprise, au lieu d'en créer une seconde.
      const [back] = await tx.update(workers).set({ active: true, email: u.email }).where(and(eq(workers.membershipId, m.id), isNull(workers.deletedAt))).returning({ id: workers.id });
      const free = isNull(workers.membershipId);
      const [asked] = inv.workerId && !back ? await tx.select().from(workers).where(and(eq(workers.id, inv.workerId), free, isNull(workers.deletedAt))) : [];
      const [w] = back ? [back] : asked ? [asked] : await tx.select().from(workers).where(and(eq(workers.email, u.email), free, isNull(workers.deletedAt))).limit(1);
      if (w) await tx.update(workers).set({ membershipId: m.id, email: u.email }).where(eq(workers.id, w.id));
      else await tx.insert(workers).values({ companyId: inv.companyId, membershipId: m.id, kind: inv.role === "subcontractor" ? "subcontractor" : "employee", firstName: u.name.split(" ")[0], lastName: u.name.split(" ").slice(1).join(" "), email: u.email });
    }
    if (inv.role === "client" && inv.clientId) await tx.update(clients).set({ portalMembershipId: m.id, updatedAt: new Date() }).where(eq(clients.id, inv.clientId));
    if (inv.siteIds.length) await tx.insert(resourceShares).values(inv.siteIds.map((id) => ({ companyId: inv.companyId, resourceType: "site", resourceId: id, membershipId: m.id }))).onConflictDoNothing();
  });
  return { companyId: inv.companyId, role: inv.role as Role };
}

const opt = (max: number) => z.string().trim().max(max).nullish().transform((v) => (v ? v : null));
export const companySettingsInput = z.object({
  name: z.string().trim().min(1).max(200).optional(),
  siret: z.string().trim().regex(/^\d{14}$/, "il faut 14 chiffres").nullish().or(z.literal("")).transform((v) => v || null),
  vatNumber: opt(20),
  trades: z.array(z.string().trim().min(1).max(60)).max(30).optional(),
  address: opt(300),
  phone: opt(40),
  email: opt(200),
  defaultVatRate: z.number().min(0).max(100).optional(),
  paymentTermsDays: z.number().int().min(0).max(60, "60 jours au plus entre professionnels").optional(),
  dailyBriefHour: z.number().int().min(0).max(23).optional(),
  laborHourlyCostCents: z.number().int().min(0).max(100_000).optional(),
  quotePrefix: z.string().trim().regex(/^[A-Z0-9]{1,6}$/).optional(),
  invoicePrefix: z.string().trim().regex(/^[A-Z0-9]{1,6}$/).optional(),
  autonomy: z.record(z.string().max(40), z.union([z.literal(1), z.literal(2), z.literal(3)])).optional(),
  disabledModules: z.array(z.string().max(40)).max(30).optional(),
  onboarding: z.object({ completed: z.boolean().optional(), answers: z.record(z.string(), z.unknown()).optional() }).optional(),
  agents: z.object({ enabled: z.boolean(), dailyLimit: z.number().int().min(0).max(500) }).optional(),
  autoInspectPhotos: z.boolean().optional(),
  autoReviewSites: z.boolean().optional(),
  autonomyRoles: z.record(z.string().max(40), z.union([z.literal(1), z.literal(2), z.literal(3)])).optional(),
  legal: z
    .object({
      legalForm: opt(40),
      capital: opt(40),
      rcs: opt(120),
      insurer: opt(200),
      insurancePolicy: opt(80),
      insuranceCoverage: opt(200),
      iban: z.string().trim().toUpperCase().regex(/^[A-Z]{2}\d{2}[A-Z0-9 ]{10,32}$/, "IBAN invalide").nullish().or(z.literal("")).transform((v) => v || null),
      latePenaltyRate: opt(200),
      vatExempt: z.boolean().optional(),
      vatOnDebits: z.boolean().optional(),
      mediator: opt(300),
      quoteFee: opt(200),
      rge: opt(200),
      wasteSite: opt(300),
      wasteMethod: opt(300),
    })
    .optional(),
});

export async function updateCompanySettings(ctx: Ctx, input: z.input<typeof companySettingsInput>) {
  requirePerm(ctx, "admin.settings");
  const { name, siret, address, phone, email, vatNumber, trades, ...parsed } = parse(companySettingsInput, input);
  // Seules les clés fournies sont modifiées (un formulaire partiel n'efface pas le reste).
  const has = (k: keyof typeof input) => k in input;
  const settings = Object.fromEntries(Object.entries(parsed).filter(([k]) => has(k as keyof typeof input)));
  const [c] = await db
    .update(companies)
    .set({
      ...(name ? { name } : {}),
      ...(has("siret") ? { siret } : {}),
      ...(has("address") ? { address } : {}),
      ...(has("phone") ? { phone } : {}),
      ...(has("email") ? { email } : {}),
      ...(has("vatNumber") ? { vatNumber } : {}),
      ...(trades ? { trades } : {}),
      settings: { ...ctx.settings, ...settings },
    })
    .where(eq(companies.id, ctx.companyId))
    .returning();
  await withTenant(ctx.companyId, (tx) => record(tx, ctx, { type: "company.settings_updated", entityType: "company", entityId: ctx.companyId, payload: { keys: Object.keys(input) } }));
  return c;
}


/** Blocs du centre de contrôle que chacun peut masquer pour lui-même. */
export const DASHBOARD_WIDGETS = [
  { key: "decisions", label: "Décisions à prendre" },
  { key: "stats", label: "Indicateurs" },
  { key: "alerts", label: "Alertes" },
  { key: "teams", label: "Équipes aujourd'hui" },
  { key: "sites", label: "Chantiers en cours" },
  { key: "tasks", label: "Tâches du jour" },
  { key: "appointments", label: "Prochains rendez-vous" },
  { key: "orders", label: "Commandes et livraisons" },
  { key: "finance", label: "Marge du mois" },
  { key: "quotes", label: "Devis à relancer" },
  { key: "invoices", label: "Factures impayées" },
  { key: "automations", label: "Fait pour vous cette semaine" },
] as const;

/** Sombre ou clair : retenu dans toutes les entreprises de la personne. */
export const saveTheme = (userId: string, theme: Theme) =>
  db.update(memberships).set({ preferences: sql`${memberships.preferences} || ${JSON.stringify({ theme })}::jsonb` }).where(eq(memberships.userId, userId));

export async function saveDashboardLayout(ctx: Ctx, hidden: string[]) {
  const keys = new Set<string>(DASHBOARD_WIDGETS.map((w) => w.key));
  const clean = [...new Set(hidden.filter((h) => keys.has(h)))];
  return mutate(ctx, async (tx) => {
    const [m] = await tx.select({ p: memberships.preferences }).from(memberships).where(eq(memberships.id, ctx.membershipId));
    await tx.update(memberships).set({ preferences: { ...(m?.p ?? {}), dashboardHidden: clean }, updatedAt: new Date() }).where(eq(memberships.id, ctx.membershipId));
  });
}

/** Réponses données à l'assistant juste après l'inscription. */
export async function saveProfile(ctx: Ctx, input: unknown) {
  const o = ctx.settings.onboarding;
  await updateCompanySettings(ctx, { onboarding: { ...o, answers: { ...o?.answers, ...readProfile(input) } } });
}

/** Accord ou refus d'envoyer des données à une IA extérieure. Vaut pour la personne, dans toutes ses entreprises. */
export async function saveAiConsent(ctx: Ctx, consent: "yes" | "no") {
  await db.update(memberships).set({ preferences: sql`${memberships.preferences} || ${JSON.stringify({ aiConsent: consent })}::jsonb` }).where(eq(memberships.userId, ctx.userId));
  await mutate(ctx, (tx) => record(tx, ctx, { type: "ai.consent_changed", entityType: "membership", entityId: ctx.membershipId, payload: { consent } }));
}

/** Réglage de confiance de l'assistant, choisi par chacun à la première ouverture. */
export async function saveAssistantTrust(ctx: Ctx, input: unknown) {
  requirePerm(ctx, "ai.use");
  const d = parse(z.partialRecord(z.enum(TRUST_KEYS), z.enum(["auto", "ask"])), input);
  return mutate(ctx, async (tx) => {
    await tx.update(memberships).set({ preferences: sql`${memberships.preferences} || ${JSON.stringify({ assistantTrust: d })}::jsonb`, updatedAt: new Date() }).where(eq(memberships.id, ctx.membershipId));
    await record(tx, ctx, { type: "ai.trust_changed", entityType: "membership", entityId: ctx.membershipId, payload: d });
  });
}
