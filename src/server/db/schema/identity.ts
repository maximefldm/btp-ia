import type { AutoSend } from "@/lib/auto-send";
import type { AssistantTrust } from "../../../lib/assistant-trust";
import type { GuideProgress } from "@/lib/guide";
import { bigint, boolean, index, integer, jsonb, pgEnum, pgTable, text, uniqueIndex, uuid } from "drizzle-orm/pg-core";
import { companyId, createdAt, id, ts, updatedAt } from "./_common";
import type { RetentionKey } from "@/lib/privacy";

export const roleEnum = pgEnum("role", ["owner", "admin", "site_manager", "worker", "subcontractor", "client", "office"]);

/** Compte personnel unique, partagé entre entreprises (multi-entreprises). Table hors RLS. */
export const users = pgTable("users", {
  id: id(),
  email: text("email").notNull().unique(),
  name: text("name").notNull(),
  phone: text("phone"),
  passwordHash: text("password_hash").notNull(),
  // Secret TOTP chiffré (AES-256-GCM) avec APP_SECRET.
  totpSecretEnc: text("totp_secret_enc"),
  totpEnabled: boolean("totp_enabled").notNull().default(false),
  isPlatformAdmin: boolean("is_platform_admin").notNull().default(false),
  /** Verrouillage après échecs répétés de connexion. */
  failedLogins: integer("failed_logins").notNull().default(0),
  lockedUntil: ts("locked_until"),
  lastCompanyId: uuid("last_company_id"),
  /** Compte créé par l'inscription, adresse pas encore vérifiée par un code (D-073). Faux pour tous les autres comptes. */
  emailToConfirm: boolean("email_to_confirm").notNull().default(false),
  emailCodeHash: text("email_code_hash"),
  emailCodeExpiresAt: ts("email_code_expires_at"),
  emailCodeTries: integer("email_code_tries").notNull().default(0),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

/** Sessions côté serveur : seul le hash SHA-256 du jeton est stocké. Table hors RLS. */
export const sessions = pgTable(
  "sessions",
  {
    id: id(),
    userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    tokenHash: text("token_hash").notNull().unique(),
    companyId: uuid("company_id"),
    // false tant que le second facteur n'est pas validé
    mfaPassed: boolean("mfa_passed").notNull().default(false),
    userAgent: text("user_agent"),
    ip: text("ip"),
    expiresAt: ts("expires_at").notNull(),
    createdAt: createdAt(),
  },
  (t) => [index("sessions_user_idx").on(t.userId)],
);

/** Connexion par le visage, l'empreinte ou le code de l'appareil (D-085). Seule la clé publique est ici : rien de biométrique n'arrive jamais au serveur. Table hors RLS. */
export const passkeys = pgTable(
  "passkeys",
  {
    id: id(),
    userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    credentialId: text("credential_id").notNull().unique(),
    publicKey: text("public_key").notNull(),
    counter: bigint("counter", { mode: "number" }).notNull().default(0),
    transports: jsonb("transports").$type<string[]>().notNull().default([]),
    device: text("device").notNull(),
    lastUsedAt: ts("last_used_at"),
    createdAt: createdAt(),
  },
  (t) => [index("passkeys_user_idx").on(t.userId)],
);

/** Entreprise cliente (tenant). Table hors RLS : accès filtré par les adhésions. */
export const companies = pgTable("companies", {
  id: id(),
  name: text("name").notNull(),
  legalName: text("legal_name"),
  siret: text("siret"),
  vatNumber: text("vat_number"),
  address: text("address"),
  phone: text("phone"),
  email: text("email"),
  trades: jsonb("trades").$type<string[]>().notNull().default([]),
  planId: uuid("plan_id"),
  status: text("status").notNull().default("active"), // active | suspended
  suspendedAt: ts("suspended_at"),
  suspendedReason: text("suspended_reason"),
  /** Fin de l'essai gratuit. Vide : jamais bloqué. Voir server/lib/trial.ts. */
  trialEndsAt: ts("trial_ends_at"),
  /** Dernier rappel envoyé, en jours avant la fin (7, 3, 1, puis 0). */
  trialNotice: integer("trial_notice"),
  /** Paramètres : modules activés, niveaux d'autonomie IA, préférences, onboarding. */
  settings: jsonb("settings").$type<CompanySettings>().notNull().default({}),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

export type AutonomyLevel = 1 | 2 | 3;
export interface CompanySettings {
  disabledModules?: string[];
  /** Autonomie IA par catégorie d'action (ex. "sites.write": 2). Défaut : 2 (validation). */
  autonomy?: Record<string, AutonomyLevel>;
  /** Autonomie maximale par rôle, dans le chat comme en arrière-plan : elle abaisse le réglage ci-dessus, jamais l'inverse. */
  autonomyRoles?: Partial<Record<string, AutonomyLevel>>;
  /** Contrôle des chantiers par l'IA : relit seule les documents quand ils changent (désactivé par défaut, consomme du crédit IA). */
  autoReviewSites?: boolean;
  defaultVatRate?: number; // en pourcentage, ex. 20
  /** Acompte demandé à l'acceptation d'un devis (en %), 30 par défaut. */
  depositPercent?: number;
  /** Budget publicitaire maximal engagé par mois civil (centimes), 500 € par défaut. */
  adsMonthlyCapCents?: number;
  /** Annonces de travaux : ce que l'entreprise cherche et comment elle répond. */
  jobSearch?: JobSearch;
  quotePrefix?: string;
  invoicePrefix?: string;
  paymentTermsDays?: number;
  dailyBriefHour?: number;
  onboarding?: { completed?: boolean; answers?: Record<string, unknown> };
  /** Découverte de l'application dans la conversation avec l'assistant : réponses données, et si elle est finie. */
  guide?: GuideProgress;
  laborHourlyCostCents?: number;
  /** Mentions légales imprimées sur les devis et factures. */
  legal?: CompanyLegal;
  /** false : l'assistant n'écrit plus au patron de lui-même. */
  advice?: boolean;
  /** Agents d'arrière-plan : activés par défaut, nombre maximal d'exécutions par 24 h. */
  agents?: { enabled?: boolean; dailyLimit?: number };
  /** Prévision de trésorerie : solde de départ et charges que l'application ne peut pas deviner. */
  cash?: CashSettings;
  /** Relances de factures : jours après l'échéance, et délai laissé par la mise en demeure. */
  reminders?: { first: number; second: number; notice: number; deadline: number };
  /** Messages envoyés sans validation : accord donné par le patron ou un administrateur, éteint par défaut. */
  autoSend?: AutoSend;
  /** Signature en ligne : code aussi proposé par SMS (désactivé par défaut, chaque SMS est payant). */
  signSms?: boolean;
  /** Contrôle qualité : l'IA examine seule chaque nouvelle photo de chantier (désactivé par défaut, consomme du crédit IA). */
  autoInspectPhotos?: boolean;
  /** Appels entre collègues : possibilité de les écrire, avec l'accord des deux personnes (activée par défaut). */
  callNotes?: boolean;
  /** Durées de conservation choisies par le patron, en jours (défauts et bornes : lib/privacy). */
  retention?: Partial<Record<RetentionKey, number>>;
  /** Fermeture demandée : effacement complet à cette date (AAAA-MM-JJ), annulable avant. */
  closure?: { eraseOn: string; requestedBy: string; auto?: boolean } | null; // auto : programmée 12 mois après la fin du compte
}

export interface CashSettings {
  balanceCents: number;
  balanceOn: string; // AAAA-MM-JJ
  payrollCents?: number | null; // salaires et cotisations par mois ; vide = estimé d'après l'équipe ou les pointages
  fixed: { label: string; cents: number; day: number }[]; // charges fixes mensuelles TTC
  vat: "monthly" | "quarterly" | "none";
  /** Rempli par l'application d'après le relevé : à confirmer par le patron. */
  auto?: boolean;
}

export interface JobSearch {
  keywords: string[];
  departments: string[]; // « 69 », « 07 », « 2A », « 971 »
  tenders: boolean; // appels d'offres publics
  autoReply: boolean; // répond seul aux demandes joignables par email
  template: string;
}

export interface CompanyLegal {
  legalForm?: string | null; // SARL, SAS, EI…
  capital?: string | null;
  rcs?: string | null; // ex. « RCS Lyon 123 456 789 » ou RM
  insurer?: string | null; // assurance décennale : assureur
  insurancePolicy?: string | null;
  insuranceCoverage?: string | null; // couverture géographique
  iban?: string | null;
  latePenaltyRate?: string | null; // ex. « 3 fois le taux d'intérêt légal »
  vatExempt?: boolean; // franchise en base (art. 293 B du CGI, L. 233-3 du CIBS dès 2027)
  vatOnDebits?: boolean; // TVA payée d'après les débits
  mediator?: string | null; // médiateur de la consommation : nom, adresse, site
  quoteFee?: string | null; // vide = devis gratuit
  rge?: string | null; // qualification RGE : organisme, numéro, date de fin
  wasteSite?: string | null; // point de collecte des déchets : nom, adresse, type
  wasteMethod?: string | null; // tri et enlèvement
}

/** Adhésion d'un utilisateur à une entreprise, avec un rôle. */
export const memberships = pgTable(
  "memberships",
  {
    id: id(),
    companyId: companyId(),
    userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    role: roleEnum("role").notNull(),
    status: text("status").notNull().default("active"), // active | disabled
    // Préférences personnelles dans cette entreprise (ex. blocs masqués du tableau de bord)
    preferences: jsonb("preferences").$type<{ dashboardHidden?: string[]; theme?: "dark" | "light"; assistantTrust?: AssistantTrust; /** Petite découverte de l'ouvrier, vue. */ guided?: boolean; aiConsent?: "yes" | "no"; /** Conseils de l'assistant refusés : sujet, date. */ tips?: Record<string, string>; /** Messages envoyés de lui-même par l'assistant : sujet, date. */ nudges?: Record<string, string> }>().notNull().default({}),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [uniqueIndex("memberships_company_user_uq").on(t.companyId, t.userId), index("memberships_user_idx").on(t.userId)],
);

export const invitations = pgTable(
  "invitations",
  {
    id: id(),
    companyId: companyId(),
    // Sans adresse : lien, code ou QR remis à la personne, qui donne son email en s'inscrivant.
    email: text("email"),
    workerId: uuid("worker_id"),
    role: roleEnum("role").notNull(),
    tokenHash: text("token_hash").notNull().unique(),
    invitedBy: uuid("invited_by").notNull(),
    // Pour sous-traitants / clients : chantiers partagés dès l'invitation
    siteIds: jsonb("site_ids").$type<string[]>().notNull().default([]),
    // Pour un client : fiche client reliée au compte du portail à l'acceptation
    clientId: uuid("client_id"),
    acceptedAt: ts("accepted_at"),
    expiresAt: ts("expires_at").notNull(),
    createdAt: createdAt(),
  },
  (t) => [index("invitations_company_idx").on(t.companyId)],
);

/** Niveau 2 (rôle) : personnalisation de la matrice par entreprise. */
export const rolePermissions = pgTable(
  "role_permissions",
  {
    id: id(),
    companyId: companyId(),
    role: roleEnum("role").notNull(),
    permission: text("permission").notNull(),
    allowed: boolean("allowed").notNull(),
    scope: text("scope").notNull().default("all"), // all | assigned
  },
  (t) => [uniqueIndex("role_permissions_uq").on(t.companyId, t.role, t.permission)],
);

/** Niveau 7 (exception individuelle). */
export const memberPermissionOverrides = pgTable(
  "member_permission_overrides",
  {
    id: id(),
    companyId: companyId(),
    membershipId: uuid("membership_id").notNull().references(() => memberships.id, { onDelete: "cascade" }),
    permission: text("permission").notNull(),
    allowed: boolean("allowed").notNull(),
    scope: text("scope").notNull().default("all"),
  },
  (t) => [uniqueIndex("member_overrides_uq").on(t.membershipId, t.permission)],
);

/** Niveau 5 (ressource) : partage explicite d'une ressource à un membre. */
export const resourceShares = pgTable(
  "resource_shares",
  {
    id: id(),
    companyId: companyId(),
    resourceType: text("resource_type").notNull(), // document | channel | quote | invoice ...
    resourceId: uuid("resource_id").notNull(),
    membershipId: uuid("membership_id").notNull().references(() => memberships.id, { onDelete: "cascade" }),
    access: text("access").notNull().default("read"), // read | write
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex("resource_shares_uq").on(t.resourceType, t.resourceId, t.membershipId)],
);

/** Journal d'audit (humains, IA, système). Append-only. */
export const auditLogs = pgTable(
  "audit_logs",
  {
    id: id(),
    companyId: uuid("company_id"),
    userId: uuid("user_id"),
    actor: text("actor").notNull(), // user | ai | system | platform_admin
    agent: text("agent"),
    action: text("action").notNull(),
    entityType: text("entity_type"),
    entityId: uuid("entity_id"),
    data: jsonb("data").$type<Record<string, unknown>>(),
    ip: text("ip"),
    createdAt: createdAt(),
  },
  (t) => [index("audit_company_idx").on(t.companyId, t.createdAt)],
);
