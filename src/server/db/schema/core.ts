import { boolean, date, doublePrecision, index, integer, jsonb, pgTable, primaryKey, text, uniqueIndex, uuid } from "drizzle-orm/pg-core";
import { companyId, createdAt, deletedAt, id, ts, updatedAt, version } from "./_common";

/** Clients (particuliers ou professionnels) et prospects (status = prospect). */
export const clients = pgTable(
  "clients",
  {
    id: id(),
    companyId: companyId(),
    kind: text("kind").notNull().default("individual"), // individual | company
    status: text("status").notNull().default("client"), // prospect | client | archived
    name: text("name").notNull(),
    contactName: text("contact_name"),
    email: text("email"),
    phone: text("phone"),
    address: text("address"),
    city: text("city"),
    postalCode: text("postal_code"),
    siret: text("siret"),
    vatNumber: text("vat_number"),
    notes: text("notes"),
    source: text("source"),
    // Compte portail client lié (rôle client)
    portalMembershipId: uuid("portal_membership_id"),
    createdBy: uuid("created_by"),
    version: version(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
    deletedAt: deletedAt(),
  },
  (t) => [index("clients_company_idx").on(t.companyId), index("clients_name_idx").on(t.companyId, t.name)],
);

/** Historique des échanges saisi à la main (appel, visite…) : les emails, devis et factures y sont ajoutés à la lecture. */
export const clientNotes = pgTable(
  "client_notes",
  {
    id: id(),
    companyId: companyId(),
    clientId: uuid("client_id").notNull().references(() => clients.id, { onDelete: "cascade" }),
    kind: text("kind").notNull().default("note"), // note | call | visit | meeting | email
    body: text("body").notNull(),
    happenedAt: ts("happened_at").notNull().defaultNow(),
    createdBy: uuid("created_by"),
    createdAt: createdAt(),
  },
  (t) => [index("client_notes_client_idx").on(t.clientId, t.happenedAt)],
);

/** Établissements d'une entreprise (agences, filiales, dépôts) : chantiers et équipes y sont rattachés. */
export const agencies = pgTable(
  "agencies",
  {
    id: id(),
    companyId: companyId(),
    name: text("name").notNull(),
    address: text("address"),
    city: text("city"),
    postalCode: text("postal_code"),
    phone: text("phone"),
    email: text("email"),
    siret: text("siret"),
    managerWorkerId: uuid("manager_worker_id"), // voit tous les chantiers de l'établissement
    createdAt: createdAt(),
    updatedAt: updatedAt(),
    deletedAt: deletedAt(),
  },
  (t) => [index("agencies_company_idx").on(t.companyId)],
);

export const SITE_STATUSES = ["draft", "planned", "in_progress", "paused", "delayed", "completed", "archived"] as const;

/** Chantier : centre névralgique. */
export const sites = pgTable(
  "sites",
  {
    id: id(),
    companyId: companyId(),
    clientId: uuid("client_id").references(() => clients.id),
    reference: text("reference").notNull(),
    name: text("name").notNull(),
    description: text("description"),
    workType: text("work_type"),
    status: text("status").notNull().default("planned"),
    address: text("address"),
    city: text("city"),
    postalCode: text("postal_code"),
    latitude: doublePrecision("latitude"),
    longitude: doublePrecision("longitude"),
    startDate: date("start_date"),
    endDate: date("end_date"),
    // Dates réelles : posées au démarrage et à la fin du chantier, modifiables
    actualStartDate: date("actual_start_date"),
    actualEndDate: date("actual_end_date"),
    agencyId: uuid("agency_id").references(() => agencies.id, { onDelete: "set null" }),
    progress: integer("progress").notNull().default(0), // 0..100
    budgetCents: integer("budget_cents"),
    managerEmployeeId: uuid("manager_employee_id"),
    accessInfo: text("access_info"),
    instructions: text("instructions"),
    // Réponses de l'onboarding contextuel du chantier
    setup: jsonb("setup").$type<Record<string, unknown>>().notNull().default({}),
    quoteId: uuid("quote_id"),
    clientUpdates: boolean("client_updates").notNull().default(true), // point hebdomadaire au client, s'il est activé dans l'entreprise
    buildingId: uuid("building_id"), // passeport du bâtiment (buildings)
    createdBy: uuid("created_by"),
    version: version(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
    deletedAt: deletedAt(),
  },
  (t) => [
    index("sites_company_idx").on(t.companyId),
    index("sites_client_idx").on(t.clientId),
    index("sites_agency_idx").on(t.agencyId),
    index("sites_building_idx").on(t.buildingId),
    uniqueIndex("sites_reference_uq").on(t.companyId, t.reference),
  ],
);

/** Salariés et sous-traitants (avec ou sans compte utilisateur). */
export const workers = pgTable(
  "workers",
  {
    id: id(),
    companyId: companyId(),
    kind: text("kind").notNull().default("employee"), // employee | subcontractor
    membershipId: uuid("membership_id"),
    agencyId: uuid("agency_id").references(() => agencies.id, { onDelete: "set null" }),
    firstName: text("first_name").notNull(),
    lastName: text("last_name").notNull().default(""),
    companyName: text("company_name"), // sous-traitant
    jobTitle: text("job_title"),
    contract: text("contract"), // cdi | cdd | apprentice | temp | intern (salariés seulement)
    trade: text("trade"),
    skills: jsonb("skills").$type<string[]>().notNull().default([]),
    email: text("email"),
    phone: text("phone"),
    hourlyCostCents: integer("hourly_cost_cents"),
    active: boolean("active").notNull().default(true),
    notes: text("notes"),
    version: version(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
    deletedAt: deletedAt(),
  },
  (t) => [index("workers_company_idx").on(t.companyId), index("workers_membership_idx").on(t.membershipId), index("workers_agency_idx").on(t.agencyId)],
);

/** Habilitations et formations (CACES, électrique, SST…) avec leur échéance. Justificatif privé, comme un arrêt maladie. */
export const workerCertifications = pgTable(
  "worker_certifications",
  {
    id: id(),
    companyId: companyId(),
    workerId: uuid("worker_id").notNull().references(() => workers.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    number: text("number"),
    issuer: text("issuer"),
    obtainedOn: date("obtained_on"),
    expiresOn: date("expires_on"),
    fileKey: text("file_key"),
    fileName: text("file_name"),
    fileMime: text("file_mime"),
    createdBy: uuid("created_by"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index("worker_certifications_worker_idx").on(t.workerId), index("worker_certifications_expiry_idx").on(t.companyId, t.expiresOn)],
);

/** Affectation d'un intervenant à un chantier (sert aussi au périmètre "assigned" des permissions). */
export const siteAssignments = pgTable(
  "site_assignments",
  {
    id: id(),
    companyId: companyId(),
    siteId: uuid("site_id").notNull().references(() => sites.id, { onDelete: "cascade" }),
    workerId: uuid("worker_id").notNull().references(() => workers.id, { onDelete: "cascade" }),
    role: text("role"), // chef, ouvrier, électricien...
    startDate: date("start_date"),
    endDate: date("end_date"),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex("site_assignments_uq").on(t.siteId, t.workerId), index("site_assignments_worker_idx").on(t.workerId)],
);

export const TASK_STATUSES = ["todo", "in_progress", "blocked", "done", "validated", "cancelled"] as const;

export const tasks = pgTable(
  "tasks",
  {
    id: id(),
    companyId: companyId(),
    siteId: uuid("site_id").references(() => sites.id, { onDelete: "cascade" }),
    parentId: uuid("parent_id"),
    zoneId: uuid("zone_id"), // zone du chantier (site_zones)
    title: text("title").notNull(),
    description: text("description"),
    status: text("status").notNull().default("todo"),
    priority: integer("priority").notNull().default(2), // 1 haute, 2 normale, 3 basse
    startDate: date("start_date"),
    dueDate: date("due_date"),
    estimatedHours: doublePrecision("estimated_hours"),
    blockedReason: text("blocked_reason"),
    requiresValidation: boolean("requires_validation").notNull().default(false),
    // Travail dehors, sensible à la météo. Vide = deviné d'après l'intitulé (lib/weather).
    outdoor: boolean("outdoor"),
    // Jours perdus (météo, absence) déjà ajoutés à la durée par un recalcul ; vidé dès qu'une personne change les dates.
    skippedDays: jsonb("skipped_days").$type<string[]>().notNull().default([]),
    leadWorkerId: uuid("lead_worker_id"), // responsable, toujours parmi les personnes affectées
    requiresProof: boolean("requires_proof").notNull().default(false), // une photo ou un fichier de preuve avant « terminée »
    validatedBy: uuid("validated_by"),
    validatedAt: ts("validated_at"),
    completedAt: ts("completed_at"),
    sortOrder: integer("sort_order").notNull().default(0),
    createdBy: uuid("created_by"),
    version: version(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
    deletedAt: deletedAt(),
  },
  (t) => [index("tasks_company_idx").on(t.companyId), index("tasks_site_idx").on(t.siteId), index("tasks_zone_idx").on(t.zoneId), index("tasks_due_idx").on(t.companyId, t.dueDate)],
);

export const taskAssignees = pgTable(
  "task_assignees",
  {
    taskId: uuid("task_id").notNull().references(() => tasks.id, { onDelete: "cascade" }),
    workerId: uuid("worker_id").notNull().references(() => workers.id, { onDelete: "cascade" }),
    companyId: companyId(),
  },
  (t) => [primaryKey({ columns: [t.taskId, t.workerId] }), index("task_assignees_worker_idx").on(t.workerId)],
);

export const taskComments = pgTable(
  "task_comments",
  {
    id: id(),
    companyId: companyId(),
    taskId: uuid("task_id").notNull().references(() => tasks.id, { onDelete: "cascade" }),
    userId: uuid("user_id").notNull(),
    body: text("body").notNull(),
    createdAt: createdAt(),
  },
  (t) => [index("task_comments_task_idx").on(t.taskId, t.createdAt)],
);

export const taskDependencies = pgTable(
  "task_dependencies",
  {
    taskId: uuid("task_id").notNull().references(() => tasks.id, { onDelete: "cascade" }),
    dependsOnId: uuid("depends_on_id").notNull().references(() => tasks.id, { onDelete: "cascade" }),
    companyId: companyId(),
  },
  (t) => [primaryKey({ columns: [t.taskId, t.dependsOnId] })],
);

export const absences = pgTable(
  "absences",
  {
    id: id(),
    companyId: companyId(),
    workerId: uuid("worker_id").notNull().references(() => workers.id, { onDelete: "cascade" }),
    type: text("type").notNull().default("absence"), // absence | leave | sick | training
    startDate: date("start_date").notNull(),
    endDate: date("end_date").notNull(),
    reason: text("reason"),
    status: text("status").notNull().default("approved"), // requested | approved | rejected
    decidedBy: uuid("decided_by"),
    decidedAt: ts("decided_at"),
    decisionNote: text("decision_note"),
    // Arrêt maladie : justificatif joint (proof_key) ou reçu sur papier (proof_at seul). decided_at = vu par un responsable.
    proofKey: text("proof_key"),
    proofName: text("proof_name"),
    proofMime: text("proof_mime"),
    proofAt: ts("proof_at"),
    createdBy: uuid("created_by"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index("absences_worker_idx").on(t.workerId, t.startDate)],
);

/** Pointage / heures travaillées. */
export const timeEntries = pgTable(
  "time_entries",
  {
    id: id(),
    companyId: companyId(),
    workerId: uuid("worker_id").notNull().references(() => workers.id, { onDelete: "cascade" }),
    siteId: uuid("site_id").references(() => sites.id),
    taskId: uuid("task_id"),
    startedAt: ts("started_at").notNull(),
    endedAt: ts("ended_at"),
    breakMinutes: integer("break_minutes").notNull().default(0),
    note: text("note"),
    status: text("status").notNull().default("pending"), // pending | to_confirm (arrêté automatiquement, fin estimée) | validated | rejected
    validatedBy: uuid("validated_by"),
    // Coût horaire figé au moment du pointage (rentabilité historique fiable)
    hourlyCostCents: integer("hourly_cost_cents"),
    latitude: doublePrecision("latitude"),
    longitude: doublePrecision("longitude"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index("time_entries_worker_idx").on(t.workerId, t.startedAt), index("time_entries_site_idx").on(t.siteId)],
);

/** Rendez-vous et événements calendaires. */
export const appointments = pgTable(
  "appointments",
  {
    id: id(),
    companyId: companyId(),
    siteId: uuid("site_id").references(() => sites.id, { onDelete: "set null" }),
    clientId: uuid("client_id").references(() => clients.id, { onDelete: "set null" }),
    title: text("title").notNull(),
    startsAt: ts("starts_at").notNull(),
    endsAt: ts("ends_at").notNull(),
    location: text("location"),
    notes: text("notes"),
    workerIds: jsonb("worker_ids").$type<string[]>().notNull().default([]),
    remindClient: boolean("remind_client").notNull().default(false), // rappel au client, choisi rendez-vous par rendez-vous
    remindedAt: ts("reminded_at"),
    createdBy: uuid("created_by"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index("appointments_company_idx").on(t.companyId, t.startsAt)],
);

/** Incidents, blocages, demandes de modification, comptes rendus de chantier. */
export const siteEvents = pgTable(
  "site_events",
  {
    id: id(),
    companyId: companyId(),
    siteId: uuid("site_id").notNull().references(() => sites.id, { onDelete: "cascade" }),
    zoneId: uuid("zone_id"), // zone du chantier (site_zones)
    kind: text("kind").notNull(), // incident | blocker | change_request | report | note
    title: text("title").notNull(),
    body: text("body"),
    severity: integer("severity").notNull().default(2),
    status: text("status").notNull().default("open"), // open | resolved
    // Origine de l'information (message, email, vocal, IA...) pour traçabilité
    source: jsonb("source").$type<{ type: string; id?: string; excerpt?: string }>(),
    createdBy: uuid("created_by"),
    resolvedAt: ts("resolved_at"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index("site_events_site_idx").on(t.siteId, t.createdAt)],
);
