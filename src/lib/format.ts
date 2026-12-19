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
  sent: { label: "Envoyé", tone: "blue" },
  accepted: { label: "Accepté", tone: "green" },
  refused: { label: "Refusé", tone: "red" },
  expired: { label: "Expiré", tone: "gray" },
};
export const INVOICE_STATUS: Record<string, { label: string; tone: Tone }> = {
  draft: { label: "Brouillon", tone: "gray" },
  issued: { label: "Émise", tone: "blue" },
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
