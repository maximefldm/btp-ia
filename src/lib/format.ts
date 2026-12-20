export const euros = (cents: number | null | undefined) =>
  cents == null ? "—" : (cents / 100).toLocaleString("fr-FR", { style: "currency", currency: "EUR" });

export const dateFr = (d: string | Date | null | undefined, opts: Intl.DateTimeFormatOptions = { day: "2-digit", month: "2-digit", year: "numeric" }) => {
  if (!d) return "—";
  const date = typeof d === "string" ? new Date(d.length === 10 ? d + "T12:00:00" : d) : d;
  return date.toLocaleDateString("fr-FR", { timeZone: "Europe/Paris", ...opts });
};
export const dateTimeFr = (d: string | Date | null | undefined) =>
  d ? new Date(d).toLocaleString("fr-FR", { timeZone: "Europe/Paris", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }) : "—";

export const SITE_STATUS: Record<string, { label: string; tone: Tone }> = {
  draft: { label: "Brouillon", tone: "gray" },
  planned: { label: "Planifié", tone: "blue" },
  in_progress: { label: "En cours", tone: "green" },
  paused: { label: "En pause", tone: "gray" },
  delayed: { label: "En retard", tone: "red" },
  completed: { label: "Terminé", tone: "gray" },
  archived: { label: "Archivé", tone: "gray" },
};
export const TASK_STATUS: Record<string, { label: string; tone: Tone }> = {
  todo: { label: "À faire", tone: "gray" },
  in_progress: { label: "En cours", tone: "blue" },
  blocked: { label: "Bloquée", tone: "red" },
  done: { label: "Terminée", tone: "green" },
  validated: { label: "Validée", tone: "green" },
  cancelled: { label: "Annulée", tone: "gray" },
};
export const QUOTE_STATUS: Record<string, { label: string; tone: Tone }> = {
  draft: { label: "Brouillon", tone: "gray" },
  sent: { label: "Envoyé", tone: "amber" },
  accepted: { label: "Accepté", tone: "green" },
  refused: { label: "Refusé", tone: "red" },
  expired: { label: "Expiré", tone: "gray" },
};
export const INVOICE_STATUS: Record<string, { label: string; tone: Tone }> = {
  draft: { label: "Brouillon", tone: "gray" },
  issued: { label: "Émise", tone: "amber" },
  partially_paid: { label: "Partiellement payée", tone: "amber" },
  paid: { label: "Payée", tone: "green" },
  cancelled: { label: "Annulée", tone: "gray" },
};
export const INVOICE_KIND: Record<string, string> = { invoice: "Facture", deposit: "Acompte", final: "Facture finale", credit_note: "Avoir" };
export const ABSENCE_TYPE: Record<string, string> = { absence: "Absence", leave: "Congé", sick: "Maladie", training: "Formation" };
export type Tone = "gray" | "blue" | "green" | "red" | "amber";

export const PO_STATUS_LABEL: Record<string, { label: string; tone: Tone }> = {
  draft: { label: "Brouillon", tone: "gray" },
  requested: { label: "Demandée", tone: "amber" },
  approved: { label: "Validée", tone: "blue" },
  ordered: { label: "Commandée", tone: "blue" },
  partially_delivered: { label: "Livrée en partie", tone: "amber" },
  delivered: { label: "Livrée", tone: "green" },
  cancelled: { label: "Annulée", tone: "gray" },
};

export const bytesFr = (n: number) =>
  n < 1024 * 1024 ? `${Math.round(n / 1024)} Ko` : n < 1024 ** 3 ? `${(n / 1024 / 1024).toFixed(1).replace(".", ",")} Mo` : `${(n / 1024 ** 3).toFixed(2).replace(".", ",")} Go`;
export const intFr = (n: number) => new Intl.NumberFormat("fr-FR").format(n);
export const SUB_STATUS: Record<string, { label: string; tone: Tone }> = {
  trialing: { label: "Essai", tone: "blue" },
  active: { label: "Active", tone: "green" },
  past_due: { label: "Impayé", tone: "amber" },
  cancelled: { label: "Résiliée", tone: "gray" },
};
export const TICKET_STATUS: Record<string, { label: string; tone: Tone }> = {
  open: { label: "Ouvert", tone: "amber" },
  answered: { label: "Répondu", tone: "blue" },
  closed: { label: "Fermé", tone: "gray" },
};
/** État d'une demande d'accès support. */
export function grantState(g: { approvedAt: Date | null; refusedAt: Date | null; revokedAt: Date | null; expiresAt: Date | null }): { label: string; tone: Tone; active: boolean; pending: boolean } {
  if (g.refusedAt) return { label: "Refusé", tone: "gray", active: false, pending: false };
  if (g.revokedAt) return { label: "Révoqué", tone: "gray", active: false, pending: false };
  if (!g.approvedAt) return { label: "En attente", tone: "amber", active: false, pending: true };
  if (g.expiresAt && g.expiresAt > new Date()) return { label: "En cours", tone: "green", active: true, pending: false };
  return { label: "Expiré", tone: "gray", active: false, pending: false };
}
export const PROSPECT_STATUS: Record<string, { label: string; tone: Tone }> = {
  new: { label: "Nouveau", tone: "gray" },
  contacted: { label: "Contacté", tone: "blue" },
  replied: { label: "A répondu", tone: "amber" },
  meeting: { label: "Rendez-vous", tone: "amber" },
  converted: { label: "Client", tone: "green" },
  refused: { label: "Refus", tone: "gray" },
  unsubscribed: { label: "Opposition", tone: "red" },
};
export const TOUCH_CHANNEL: Record<string, string> = { email: "Email", phone: "Appel", linkedin: "LinkedIn", whatsapp: "WhatsApp", meeting: "Rendez-vous", note: "Note" };

/** Valeur d'une simulation selon son unité. */
export const fmtMetric = (m: { value: number; unit: string }) =>
  m.unit === "cents"
    ? new Intl.NumberFormat("fr-FR", { style: "currency", currency: "EUR", maximumFractionDigits: 0 }).format(m.value / 100)
    : m.unit === "percent"
      ? `${String(m.value).replace(".", ",")} %`
      : m.unit === "months"
        ? m.value ? `${m.value} mois` : "—"
        : m.unit === "hours"
          ? `${m.value} h`
          : String(m.value);
