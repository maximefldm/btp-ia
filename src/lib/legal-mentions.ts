import type { CompanyLegal, DocLegal } from "@/server/db/schema";

/** Mentions obligatoires des devis et factures. Fonctions pures, textes et sources dans BTP_Project/LEGAL_CHECKLIST.md. */

/** Le Code des impositions sur les biens et services remplace le CGI pour la TVA au 1er janvier 2027. La date du document décide. */
const cibs = (day: string | null | undefined) => (day ?? new Date().toISOString()).slice(0, 10) >= "2027-01-01";
export const exemptText = (day?: string | null) => `TVA non applicable, art. ${cibs(day) ? "L. 233-3 du CIBS" : "293 B du CGI"}`;
export const reverseText = (day?: string | null) => `Autoliquidation : TVA due par le preneur, art. ${cibs(day) ? "L. 231-38 du CIBS" : "283-2 nonies du CGI"} (travaux de sous-traitance).`;

const reduced = (rate: number) => rate === 5.5 || rate === 10;
type Kind = "quote" | "invoice" | "deposit" | "progress" | "final" | "credit_note";
type Line = { vatRate: number; quantity: number; unitPriceCents: number };
export interface MentionInput {
  type: Kind;
  company: { siret: string | null; address: string | null; vatNumber: string | null; legal: CompanyLegal };
  client: { kind: string; address: string | null; city: string | null; siret?: string | null };
  place: string | null;
  doc: DocLegal;
  lines: Line[];
  totalHtCents: number;
  reverseCharge: boolean;
}

/** Travaux d'énergie : dit par l'entreprise, sinon déduit du taux de 5,5 %. */
export const isEnergy = (d: Pick<MentionInput, "doc" | "lines">) => d.doc.energy ?? (d.doc.vatCase !== "other" && d.lines.some((l) => l.vatRate === 5.5));

/** Certification du client pour la TVA réduite (CGI, art. 278-0 bis A et 279-0 bis) : elle remplace l'attestation Cerfa. */
function vatCertificate(d: MentionInput) {
  if (d.company.legal.vatExempt || d.reverseCharge || d.type === "credit_note") return null;
  const rates = [...new Set(d.lines.map((l) => l.vatRate).filter(reduced))].sort((a, b) => b - a);
  if (!rates.length) return null;
  const list = rates.map((r) => `${String(r).replace(".", ",")} %`).join(" et ");
  if (d.doc.vatCase === "other") return d.doc.vatReason ? `TVA à ${list} : ${d.doc.vatReason}` : null;
  const how = d.type === "quote" ? "En signant ce devis" : "Par le règlement de cette facture";
  return `TVA à ${list}. ${how}, le client, en qualité de preneur de la prestation, certifie que les travaux portent sur des locaux à usage d'habitation achevés depuis plus de deux ans, et que, sur une période de deux ans au plus, ils ne concourent pas à la production d'un immeuble neuf (fondations, éléments hors fondations qui déterminent la résistance et la rigidité de l'ouvrage, façades hors ravalement, ou ensemble des éléments de second œuvre au-delà des deux tiers de chacun) et n'augmentent pas la surface de plancher de plus de 10 %.${rates.includes(5.5) ? " Pour les lignes à 5,5 %, il certifie que ce sont des travaux de rénovation énergétique, ou des travaux qui leur sont indissociablement liés." : ""} Il garde ce document avec les factures jusqu'au 31 décembre de la cinquième année qui suit la dernière facture. Si une de ces déclarations est inexacte de son fait, il doit le complément de taxe.`;
}

/** Paragraphes ajoutés au document, dans l'ordre d'impression. */
export function mentions(d: MentionInput): string[] {
  const L = d.company.legal, q = d.type === "quote", consumer = d.client.kind === "individual", out: (string | null | undefined | false)[] = [];
  if (q) {
    out.push(d.doc.schedule && `Début et durée des travaux : ${d.doc.schedule}`);
    out.push(L.quoteFee ? `Prix du devis : ${L.quoteFee}` : "Devis gratuit.");
  } else if (d.type !== "credit_note") {
    if (d.doc.serviceDate) out.push(`Travaux terminés le ${d.doc.serviceDate.split("-").reverse().join("/")}.`);
    out.push(`Catégorie de l'opération : ${{ services: "prestation de services", goods: "livraison de biens", mixed: "livraison de biens et prestation de services" }[d.doc.category ?? "services"]}.`);
    if (L.vatOnDebits && !L.vatExempt && !d.reverseCharge) out.push("Option pour le paiement de la taxe d'après les débits.");
  }
  out.push(vatCertificate(d));
  if (q) {
    const w = [d.doc.wasteQuantity && `quantité estimée : ${d.doc.wasteQuantity}`, L.wasteMethod && `tri et enlèvement : ${L.wasteMethod}`, L.wasteSite && `point de collecte : ${L.wasteSite}`, d.doc.wasteCost && `coût estimé : ${d.doc.wasteCost}`].filter(Boolean);
    if (w.length && d.doc.wasteQuantity) out.push(`Déchets du chantier. ${w.join(" ; ").replace(/^./, (c) => c.toUpperCase())}.`);
    if (isEnergy(d)) {
      out.push(L.rge ? `Travaux de rénovation énergétique. Entreprise reconnue garante de l'environnement (RGE) : ${L.rge}. La preuve du label est jointe au devis.` : "Travaux de rénovation énergétique. L'entreprise n'a pas le label RGE pour ces travaux : le client ne peut pas obtenir les aides publiques qui l'exigent (MaPrimeRénov', certificats d'économies d'énergie, éco-prêt à taux zéro).");
      out.push(d.doc.subcontractors ? `Sous-traitance : ${d.doc.subcontractors}` : d.doc.energy ? "Sous-traitance : aucune pour ces travaux." : null);
      if (L.rge) out.push("Un auditeur chargé de contrôler la qualification de l'entreprise peut contacter le client et visiter les travaux.");
    } else out.push(d.doc.subcontractors && `Sous-traitance : ${d.doc.subcontractors}`);
  }
  if (consumer && d.type !== "credit_note" && L.mediator) out.push(`En cas de litige, après une réclamation écrite restée sans solution, le client particulier peut saisir gratuitement le médiateur de la consommation : ${L.mediator}`);
  return out.filter((x): x is string => !!x);
}

export interface Missing { text: string; where: "settings" | "client" | "document"; /** La facture ne peut pas partir sans. */ blocks: boolean }

/** Ce qui manque sur le document. Seul ce que la loi exige sur toute facture bloque l'émission. */
export function missingMentions(d: MentionInput): Missing[] {
  const L = d.company.legal, q = d.type === "quote", consumer = d.client.kind === "individual", inv = !q, credit = d.type === "credit_note";
  const out: Missing[] = [];
  const need = (bad: unknown, text: string, where: Missing["where"], blocks = false) => { if (bad) out.push({ text, where, blocks }); };
  need(!d.company.siret, "Votre SIRET", "settings", inv);
  need(!d.company.address, "L'adresse de votre entreprise", "settings", inv);
  need(!L.vatExempt && !d.company.vatNumber && (inv ? Math.abs(d.totalHtCents) > 15000 : false), `Votre n° de TVA${d.company.siret ? ` (sans doute ${vatFromSiret(d.company.siret)})` : ""}, ou la case « franchise en base »`, "settings", inv);
  need(!d.client.address || !d.client.city, "L'adresse du client", "client", inv);
  if (credit) return out;
  need(inv && !consumer && !d.client.siret, "Le SIRET du client professionnel, exigé avec la facture électronique", "client");
  need(!L.insurer, "Votre assurance décennale : assureur, contrat et zone couverte", "settings");
  need(!L.legalForm, "Votre forme juridique", "settings");
  need(consumer && !L.mediator, "Votre médiateur de la consommation", "settings");
  const low = d.lines.some((l) => reduced(l.vatRate)) && !L.vatExempt && !d.reverseCharge;
  need(low && !d.doc.vatCase, "TVA réduite : confirmez que le logement a plus de deux ans", "document");
  need(low && d.doc.vatCase === "other" && !d.doc.vatReason, "La raison de la TVA réduite", "document");
  if (q) {
    need(!d.place, "L'adresse des travaux", "document");
    need(!d.doc.wasteQuantity, "La quantité de déchets prévue et son coût", "document");
    need(d.doc.wasteQuantity && !L.wasteSite, "Le point de collecte de vos déchets", "settings");
    need(consumer && !d.doc.schedule, "La date de début et la durée des travaux", "document");
    need(isEnergy(d) && d.doc.energy === undefined, "Rénovation énergétique : confirmez-la et citez vos sous-traitants", "document");
  } else need(!d.doc.serviceDate && d.type !== "deposit" && d.type !== "progress", "La date de fin des travaux", "document");
  return out;
}

/** N° de TVA français calculé depuis le SIREN : à proposer, jamais à imprimer sans l'accord de l'entreprise. */
export function vatFromSiret(siret: string) {
  const siren = siret.replace(/\D/g, "").slice(0, 9);
  return `FR${String((12 + 3 * (Number(siren) % 97)) % 97).padStart(2, "0")}${siren}`;
}

/** Entrepreneur individuel : « EI » suit le nom sur tous les documents (C. com. L526-22, R526-27). */
export function tradeName(name: string, form: string | null | undefined) {
  const solo = /^(e\.?\s?i\.?$|entrepr\w+ individuel|micro|auto)/i.test((form ?? "").trim());
  return solo && !/\bEI\b|entrepreneur individuel/i.test(name) ? `${name} EI` : name;
}

/** Dernière échéance permise entre professionnels : 60 jours, ou 45 jours fin de mois si c'est plus long (C. com. L441-10). */
export function maxDueDate(issue: string) {
  const day = (t: number) => new Date(t).toISOString().slice(0, 10);
  const t = Date.parse(`${issue}T12:00:00Z`), D = 86_400_000;
  const end = (x: number) => { const d = new Date(x); return Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0, 12); };
  return day(Math.max(t + 60 * D, end(t) + 45 * D, end(t + 45 * D)));
}
