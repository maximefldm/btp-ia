/**
 * Catalogue des permissions. Clé = "module.action" (niveau 3) ou "field.xxx" (niveau 6).
 * Scope : all = toute l'entreprise, assigned = chantiers où l'utilisateur est affecté (niveau 4), own = ses propres données.
 */
export type Role = "owner" | "admin" | "site_manager" | "worker" | "subcontractor" | "client";
export type Scope = "all" | "assigned" | "own";
export type Grant = { allowed: boolean; scope: Scope };

export const MODULES = [
  { key: "dashboard", label: "Tableau de bord" },
  { key: "clients", label: "Clients et chantiers" },
  { key: "planning", label: "Planning et tâches" },
  { key: "messaging", label: "Messagerie" },
  { key: "documents", label: "Documents et photos" },
  { key: "team", label: "Équipes et sous-traitants" },
  { key: "stock", label: "Matériel et stocks" },
  { key: "billing", label: "Devis et factures" },
  { key: "finance", label: "Dépenses et rentabilité" },
  { key: "admin", label: "Sécurité et administration" },
  { key: "time", label: "Temps et présence" },
  { key: "portal", label: "Portail client" },
  { key: "ai", label: "Assistant IA" },
  { key: "sales", label: "Prospection" },
] as const;
export type ModuleKey = (typeof MODULES)[number]["key"];
/** Socle toujours actif : ne peut pas être masqué par une entreprise. */
export const CORE_MODULES: string[] = ["dashboard", "clients", "planning", "admin"];

export const PERMISSIONS = {
  "clients.read": { module: "clients", label: "Voir les clients" },
  "clients.write": { module: "clients", label: "Créer et modifier les clients" },
  "clients.delete": { module: "clients", label: "Archiver les clients" },
  "sites.read": { module: "clients", label: "Voir les chantiers" },
  "sites.write": { module: "clients", label: "Créer et modifier les chantiers" },
  "sites.delete": { module: "clients", label: "Archiver et supprimer les chantiers" },
  "tasks.read": { module: "planning", label: "Voir les tâches et le planning" },
  "tasks.write": { module: "planning", label: "Créer et modifier les tâches" },
  "tasks.validate": { module: "planning", label: "Valider les tâches" },
  "team.read": { module: "team", label: "Voir les équipes" },
  "team.write": { module: "team", label: "Gérer salariés et sous-traitants" },
  "absences.read": { module: "team", label: "Voir les absences" },
  "absences.write": { module: "team", label: "Enregistrer les absences" },
  "time.read": { module: "time", label: "Voir les pointages" },
  "time.write": { module: "time", label: "Pointer" },
  "time.validate": { module: "time", label: "Valider les heures" },
  "documents.read": { module: "documents", label: "Voir les documents" },
  "documents.write": { module: "documents", label: "Ajouter des documents" },
  "documents.delete": { module: "documents", label: "Supprimer des documents" },
  "messaging.read": { module: "messaging", label: "Lire les messages" },
  "messaging.write": { module: "messaging", label: "Envoyer des messages" },
  "messaging.channels": { module: "messaging", label: "Créer des canaux" },
  "inbox.read": { module: "messaging", label: "Lire la boîte de réception (emails, WhatsApp, SMS, appels)" },
  "inbox.write": { module: "messaging", label: "Répondre aux clients depuis la boîte de réception" },
  "stock.read": { module: "stock", label: "Voir les stocks" },
  "stock.write": { module: "stock", label: "Modifier les stocks" },
  "purchasing.request": { module: "stock", label: "Demander une commande" },
  "purchasing.approve": { module: "stock", label: "Valider une commande" },
  "purchasing.order": { module: "stock", label: "Passer une commande" },
  "quotes.read": { module: "billing", label: "Voir les devis" },
  "quotes.write": { module: "billing", label: "Créer et modifier les devis" },
  "quotes.send": { module: "billing", label: "Envoyer et faire accepter les devis" },
  "invoices.read": { module: "billing", label: "Voir les factures" },
  "invoices.write": { module: "billing", label: "Préparer les factures" },
  "invoices.issue": { module: "billing", label: "Émettre les factures et avoirs" },
  "payments.write": { module: "billing", label: "Enregistrer les paiements" },
  "prices.write": { module: "billing", label: "Gérer la base de prix" },
  "expenses.read": { module: "finance", label: "Voir les dépenses" },
  "expenses.write": { module: "finance", label: "Enregistrer les dépenses" },
  "finance.read": { module: "finance", label: "Voir la rentabilité et la trésorerie" },
  "admin.users": { module: "admin", label: "Gérer les comptes et invitations" },
  "admin.settings": { module: "admin", label: "Paramètres de l'entreprise" },
  "admin.permissions": { module: "admin", label: "Gérer les permissions" },
  "audit.read": { module: "admin", label: "Consulter le journal d'activité" },
  "ai.use": { module: "ai", label: "Utiliser l'assistant IA" },
  "ai.configure": { module: "ai", label: "Configurer les agents et l'autonomie" },
  "automations.read": { module: "ai", label: "Voir les automatisations" },
  "automations.write": { module: "ai", label: "Gérer les automatisations" },
  "prospects.read": { module: "sales", label: "Voir les prospects et campagnes" },
  "prospects.write": { module: "sales", label: "Gérer les prospects et préparer les campagnes" },
  "prospects.send": { module: "sales", label: "Valider et envoyer les campagnes" },
  "field.site.budget": { module: "finance", label: "Voir budgets et marges des chantiers" },
  "field.worker.cost": { module: "team", label: "Voir le coût horaire des salariés" },
} as const;
export type Permission = keyof typeof PERMISSIONS;

const ALL: Grant = { allowed: true, scope: "all" };
const ASSIGNED: Grant = { allowed: true, scope: "assigned" };
const OWN: Grant = { allowed: true, scope: "own" };

/** Matrice par défaut (niveau 2), personnalisable par entreprise. Absent = refusé. */
export const ROLE_DEFAULTS: Record<Role, Partial<Record<Permission, Grant>>> = {
  owner: Object.fromEntries(Object.keys(PERMISSIONS).map((k) => [k, ALL])) as Record<Permission, Grant>,
  admin: Object.fromEntries(
    Object.keys(PERMISSIONS)
      .filter((k) => k !== "admin.permissions")
      .map((k) => [k, ALL]),
  ) as Record<Permission, Grant>,
  site_manager: {
    "clients.read": ASSIGNED,
    "sites.read": ASSIGNED,
    "sites.write": ASSIGNED,
    "tasks.read": ASSIGNED,
    "tasks.write": ASSIGNED,
    "tasks.validate": ASSIGNED,
    "team.read": ALL,
    "absences.read": ALL,
    "absences.write": ALL,
    "time.read": ASSIGNED,
    "time.write": OWN,
    "time.validate": ASSIGNED,
    "documents.read": ASSIGNED,
    "documents.write": ASSIGNED,
    "messaging.read": ASSIGNED,
    "messaging.write": ASSIGNED,
    "messaging.channels": ASSIGNED,
    "stock.read": ALL,
    "stock.write": ASSIGNED,
    "purchasing.request": ASSIGNED,
    "quotes.read": ASSIGNED,
    "expenses.read": ASSIGNED,
    "expenses.write": ASSIGNED,
    "ai.use": ALL,
    "automations.read": ALL,
  },
  worker: {
    "sites.read": ASSIGNED,
    "tasks.read": ASSIGNED,
    "tasks.write": ASSIGNED,
    "absences.read": OWN,
    "time.read": OWN,
    "time.write": OWN,
    "documents.read": ASSIGNED,
    "documents.write": ASSIGNED,
    "messaging.read": ASSIGNED,
    "messaging.write": ASSIGNED,
    "stock.read": ALL,
    "purchasing.request": ASSIGNED,
    "ai.use": ALL,
  },
  subcontractor: {
    "sites.read": ASSIGNED,
    "tasks.read": ASSIGNED,
    "tasks.write": ASSIGNED,
    "time.read": OWN,
    "time.write": OWN,
    "documents.read": ASSIGNED,
    "documents.write": ASSIGNED,
    "messaging.read": ASSIGNED,
    "messaging.write": ASSIGNED,
    "ai.use": ALL,
  },
  client: {
    "sites.read": ASSIGNED,
    "documents.read": ASSIGNED,
    "messaging.read": ASSIGNED,
    "messaging.write": ASSIGNED,
    "quotes.read": ASSIGNED,
    "invoices.read": ASSIGNED,
  },
};

export const ROLE_LABELS: Record<Role, string> = {
  owner: "Patron",
  admin: "Administrateur",
  site_manager: "Chef de chantier",
  worker: "Ouvrier",
  subcontractor: "Sous-traitant",
  client: "Client",
};

/** Rôles pour lesquels la 2FA est obligatoire. */
export const MFA_REQUIRED_ROLES: Role[] = ["owner", "admin"];
