import { addDays, isWorkday } from "./workdays";

/** Règles de prospection des particuliers (C. conso. L223-1 et s., loi n° 2025-594, en vigueur depuis le 11 août 2026). */

const ENERGY = /isolation|isoler|pompes? a chaleur|\bpac\b|photovolta|panneaux? solaire|chauffe.?eau|chaudiere|poele a (bois|granul)|renovation energetique|economies? d.energie|passoire|maprimerenov|\bcee\b|eco.?ptz|double vitrage|\bvmc\b|adaptation du logement|logement adapte|ma ?prime ?adapt|douche (securisee|de plain|a l.italienne)|baignoire a porte|monte.?escalier|\bpmr\b|perte d.autonomie/;
/** Le sujet (énergie ou logement adapté) interdit tout démarchage de particuliers, même avec leur accord. */
export const bannedTopic = (text: string) => ENERGY.test(text.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase());

export const CALL_HOURS = "du lundi au vendredi, 10 h à 13 h et 14 h à 20 h, 4 appels au plus en 30 jours";

/** Peut-on appeler ce prospect ? Un accord vaut un an, une demande reçue vaut réponse. */
export function phoneRule(p: { kind: string; legalBasis: string; consentAt: Date | null; optedOutAt: Date | null; clientId: string | null; createdAt: Date }, now = new Date()): { ok: boolean; note: string } {
  if (p.optedOutAt) return { ok: false, note: "Ne l'appelez pas : cette personne s'est opposée à la prospection." };
  if (p.kind !== "individual" || p.clientId) return { ok: true, note: "" };
  if (p.legalBasis === "consent" && p.consentAt) {
    const end = new Date(p.consentAt);
    end.setFullYear(end.getFullYear() + 1);
    return end > now
      ? { ok: true, note: `Appel permis ${CALL_HOURS}. Jamais pour vendre des travaux d'énergie ou d'adaptation du logement.` }
      : { ok: false, note: "Ne l'appelez pas : son accord a plus d'un an. Demandez-lui un nouvel accord par écrit." };
  }
  if (p.legalBasis === "request") {
    let last = p.createdAt.toISOString().slice(0, 10);
    for (let n = 0; n < 5; ) if (isWorkday((last = addDays(last, 1)))) n++;
    return { ok: true, note: `Appelez pour répondre à sa demande, rien d'autre. Travaux d'énergie ou d'adaptation du logement : jusqu'au ${last.split("-").reverse().join("/")} seulement.` };
  }
  return { ok: false, note: "Ne l'appelez pas : un particulier doit donner son accord avant. L'amende va jusqu'à 75 000 €, 375 000 € pour une société." };
}
