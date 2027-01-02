import { TASK_STATUS, dateFr, euros } from "./format";

/** Fiche affichée dans la conversation : ce que l'assistant a vraiment créé ou modifié, champ par champ. */
export interface ShownCard {
  kind: string;
  title: string;
  changed: boolean;
  href?: string;
  /** Suite logique, envoyée telle quelle à l'assistant. */
  next?: { label: string; ask: string };
  fields: { label: string; value: string }[];
  lines?: { label: string; quantity: string; totalCents: number }[];
  totalCents?: number;
}
export type FormField = { label: string; value: string };

type Row = Record<string, unknown>;
type Def = { kind: string; path?: string; changed?: true; from?: string; next?: ShownCard["next"] };
const SEND_QUOTE = { label: "Envoyer au client", ask: "Envoie ce devis au client." };
const DEFS: Record<string, Def> = {
  create_client: { kind: "Client", path: "/clients/", next: { label: "Faire un devis", ask: "Prépare un devis pour ce client." } },
  update_client: { kind: "Client", path: "/clients/", changed: true },
  create_site: { kind: "Chantier", path: "/sites/", next: { label: "Organiser les tâches", ask: "Propose les tâches et l'équipe de ce chantier." } },
  update_site: { kind: "Chantier", path: "/sites/", changed: true },
  shift_site: { kind: "Chantier", path: "/sites/", changed: true },
  create_site_from_quote: { kind: "Chantier", path: "/sites/", from: "site" },
  create_quote: { kind: "Devis", path: "/quotes/", next: SEND_QUOTE },
  update_quote: { kind: "Devis", path: "/quotes/", changed: true, next: SEND_QUOTE },
  quote_from_template: { kind: "Devis", path: "/quotes/", next: SEND_QUOTE },
  quote_from_takeoff: { kind: "Devis", path: "/quotes/", next: SEND_QUOTE },
  create_quote_variant: { kind: "Devis", path: "/quotes/" },
  create_invoice: { kind: "Facture", path: "/invoices/", next: { label: "Émettre la facture", ask: "Émets cette facture." } },
  create_invoice_from_quote: { kind: "Facture", path: "/invoices/", next: { label: "Émettre la facture", ask: "Émets cette facture." } },
  create_task: { kind: "Tâche", path: "/planning/tasks/" },
  update_task: { kind: "Tâche", path: "/planning/tasks/", changed: true },
  create_appointment: { kind: "Rendez-vous" },
  update_appointment: { kind: "Rendez-vous", changed: true },
  create_worker: { kind: "Équipe", path: "/team/" },
  update_worker: { kind: "Équipe", path: "/team/", changed: true },
  record_absence: { kind: "Absence" },
  record_time: { kind: "Heures" },
  create_purchase_order: { kind: "Commande", path: "/purchases/" },
  prepare_restock: { kind: "Commande", path: "/purchases/" },
  create_expense: { kind: "Dépense" },
  create_drawing: { kind: "Plan", path: "/sites/drawings/" },
  change_drawing: { kind: "Plan", path: "/sites/drawings/", changed: true },
  report_site_event: { kind: "Incident" },
  create_prospect: { kind: "Prospect" },
  save_company_profile: { kind: "Entreprise", changed: true },
};
const LABELS: Record<string, string> = {
  number: "Numéro", contactName: "Contact", companyName: "Entreprise", legalName: "Raison sociale", email: "Email", phone: "Téléphone", address: "Adresse", postalCode: "Code postal", city: "Ville", workType: "Travaux", description: "Description", instructions: "Consignes", accessInfo: "Accès",
  startDate: "Début", endDate: "Fin", dueDate: "Pour le", date: "Date", workDate: "Jour", startsAt: "Début", endsAt: "Fin", validUntil: "Valable jusqu'au", expectedDate: "Livraison", budgetCents: "Budget", amountCents: "Montant", totalHtCents: "Total HT", progress: "Avancement", status: "État", priority: "Priorité",
  trade: "Métier", jobTitle: "Poste", hourlyCostCents: "Coût horaire", hours: "Heures", quantity: "Quantité", supplierName: "Fournisseur", location: "Lieu", reason: "Raison", severity: "Gravité", siret: "SIRET", vatNumber: "N° TVA", notes: "Notes", category: "Catégorie", source: "Origine",
};
const STATUS: Record<string, string> = { draft: "Brouillon", planned: "Prévu", in_progress: "En cours", paused: "En pause", delayed: "En retard", completed: "Terminé", archived: "Archivé", sent: "Envoyé", requested: "À valider", approved: "Validé", ordered: "Commandé", pending: "À valider", active: "Actif", ...Object.fromEntries(Object.entries(TASK_STATUS).map(([k, v]) => [k, typeof v === "string" ? v : String((v as { label?: string }).label ?? k)])) };

const text = (k: string, v: unknown): string | null => {
  if (v == null || v === "" || typeof v === "object" && !(v instanceof Date)) return null;
  if (k.endsWith("Cents")) return euros(Number(v));
  if (k === "progress") return `${v} %`;
  if (k === "status") return STATUS[String(v)] ?? null;
  const s = v instanceof Date ? v.toISOString() : String(v);
  if (/^\d{4}-\d\d-\d\dT/.test(s)) return new Date(s).toLocaleString("fr-FR", { dateStyle: "medium", timeStyle: "short", timeZone: "Europe/Paris" });
  if (/^\d{4}-\d\d-\d\d$/.test(s)) return dateFr(s);
  return s.length > 220 ? `${s.slice(0, 220)}…` : s;
};
const row = (v: unknown): Row => (v && typeof v === "object" ? (v as Row) : {});

/** Rien d'inventé : seulement ce qui a été envoyé à l'outil et ce que le serveur a répondu. */
export function cardOf(tool: string, input: unknown, result: unknown): ShownCard | null {
  const d = DEFS[tool];
  if (!d) return null;
  const i = row(input), whole = row(result), r = d.from ? row(whole[d.from]) : row(whole.quote ?? whole.site ?? whole.task ?? whole.invoice ?? whole.client ?? whole.worker ?? whole.appointment ?? whole);
  const all: Row = { ...r, ...Object.fromEntries(Object.entries(i).filter(([, v]) => v != null && v !== "")) };
  const name = [i.name, r.name, i.title, r.title, [all.firstName, all.lastName].filter(Boolean).join(" "), i.companyName, r.number, i.label, i.description].find((v) => typeof v === "string" && v.trim()) as string | undefined;
  // Fiche créée : tout ce qui est rempli. Fiche modifiée : seulement ce qui vient de changer.
  const from = d.changed ? i : all;
  const seen = new Set<string>();
  const fields = Object.keys(LABELS).flatMap((k) => {
    const value = text(k, from[k]);
    if (!value || value === name || seen.has(LABELS[k])) return [];
    seen.add(LABELS[k]);
    return [{ label: LABELS[k], value }];
  }).slice(0, 10);
  const raw = Array.isArray(i.lines) ? i.lines : Array.isArray(whole.lines) ? whole.lines : [];
  const lines = raw.map(row).filter((l) => l.label && l.kind !== "section" && l.kind !== "text").map((l) => ({ label: String(l.label), quantity: `${Number(l.quantity ?? 1).toLocaleString("fr-FR")} ${l.unit ?? ""}`.trim(), totalCents: Math.round(Number(l.quantity ?? 1) * Number(l.unitPriceCents ?? 0)) }));
  const id = r.id ?? whole.id ?? i[`${{ Client: "client", Chantier: "site", Devis: "quote", Tâche: "task", Équipe: "worker", Plan: "drawing" }[d.kind] ?? ""}Id`];
  const href = typeof whole.url === "string" ? whole.url : d.path && typeof id === "string" ? d.path + id : undefined;
  return {
    kind: d.kind, title: name ?? d.kind, changed: !!d.changed, href: href?.startsWith("/") ? href : undefined, next: d.next, fields,
    ...(lines.length ? { lines: lines.slice(0, 60), totalCents: typeof r.totalHtCents === "number" ? r.totalHtCents : lines.reduce((s, l) => s + l.totalCents, 0) } : {}),
  };
}

/** Ce que l'assistant est en train de faire, dit simplement. */
const STEPS: Record<string, string> = {
  dashboard_overview: "Je regarde où en est l'entreprise", search_clients: "Je cherche le client", get_client: "J'ouvre la fiche du client", client_history: "Je relis l'historique du client", search_sites: "Je cherche le chantier", get_site: "J'ouvre le chantier", site_report: "Je fais le point du chantier",
  list_workers: "Je regarde l'équipe", check_availability: "Je vérifie qui est disponible", list_tasks: "Je lis les tâches", search_prices: "Je cherche vos prix", list_quotes: "Je lis vos devis", get_quote: "J'ouvre le devis", list_invoices: "Je lis vos factures", site_profitability: "Je calcule la rentabilité",
  period_summary: "Je fais les comptes", cash_forecast: "Je regarde la trésorerie", list_documents: "Je cherche le document", view_document: "J'ouvre le document", list_stock: "Je regarde le stock", list_suppliers: "Je lis vos fournisseurs", compute_takeoff: "Je calcule les surfaces", get_drawing: "J'ouvre le plan",
  list_alerts: "Je lis les alertes", list_risks: "Je regarde ce qui peut arriver", list_inbox: "Je lis vos messages", get_inbox_message: "J'ouvre le message", list_appointments: "Je regarde l'agenda", propose_slots: "Je cherche un créneau", app_guide: "Je relis le mode d'emploi", simulate_finances: "Je simule", simulate_quote: "Je simule",
  search_company_memory: "Je cherche dans vos anciens chantiers", onboarding_status: "Je regarde ce qui est déjà réglé", fill_open_form: "Je remplis le formulaire",
  setup_status: "Je regarde ce qui est déjà réglé", offer_connection: "Je prépare le bouton pour relier", offer_setting: "Je prépare le réglage", show_page: "J'ouvre la page", show_3d: "J'affiche la 3D",
  simulate_hire: "Je simule l'embauche", simulate_equipment: "Je simule l'achat", simulate_new_site: "Je simule le chantier", check_capacity: "Je vérifie la place dans le planning",
};
export const stepLabel = (tool: string, summary?: string) => STEPS[tool] ?? (summary && summary !== tool ? summary : "Je consulte vos données");
