import "server-only";
import { readFileSync } from "node:fs";
import path from "node:path";
import fontkit from "@pdf-lib/fontkit";
import { PDFDocument, rgb, type PDFFont, type PDFPage } from "pdf-lib";
import { buildFacturXml, facturxSupported, makeFacturX } from "./facturx";
import type { CompanyLegal, DocLegal } from "../db/schema";
import { exemptText, mentions, reverseText } from "@/lib/legal-mentions";
import { dateFr, euros, roundCents } from "@/lib/format";

export interface BillingPdfInput {
  type: "quote" | "invoice" | "deposit" | "progress" | "final" | "credit_note";
  number: string | null;
  title: string;
  issueDate: string | null;
  validUntil?: string | null;
  dueDate?: string | null;
  creditedNumber?: string | null;
  quoteNumber?: string | null;
  notes?: string | null;
  company: { name: string; address: string | null; phone: string | null; email: string | null; siret: string | null; vatNumber: string | null; legal: CompanyLegal };
  client: { kind: string; name: string; contactName: string | null; address: string | null; postalCode: string | null; city: string | null; email: string | null; siret?: string | null; vatNumber?: string | null };
  siteName?: string | null;
  /** Adresse des travaux. */
  place?: string | null;
  /** Mentions propres au document. */
  doc?: DocLegal | null;
  lines: { section?: string | null; label: string; unit: string; quantity: number; unitPriceCents: number; vatRate: number }[];
  totals: { totalHtCents: number; totalVatCents: number; totalTtcCents: number; vatBreakdown: { rate: number; baseCents: number }[] };
  paidCents?: number;
  /** Sous-traitance : TVA due par le client. */
  reverseCharge?: boolean;
  retentionCents?: number;
  progress?: { number: number; marketHtCents: number; doneHtCents: number } | null;
  /** Acompte demandé à la signature. wait : contrat signé chez le client, rien avant 7 jours. */
  deposit?: { percent: number; cents: number; wait: boolean } | null;
  paymentTermsDays: number;
  draft: boolean;
  /** Exemplaire à signer en ligne. */
  online?: { consumer: boolean };
  /** Avec l'information et le formulaire de rétractation : devis d'un particulier. */
  withdrawal?: boolean;
}
export interface SignBox { page: number; x: number; y: number; w: number; h: number }

const TITLES: Record<BillingPdfInput["type"], string> = { quote: "DEVIS", invoice: "FACTURE", deposit: "FACTURE D'ACOMPTE", progress: "SITUATION DE TRAVAUX", final: "FACTURE DE SOLDE", credit_note: "AVOIR" };

// Les polices standard PDF sont en WinAnsi : on remplace les espaces fines (Intl fr-FR) et tout caractère non encodable.
export const clean = (s: string) =>
  s
    .replace(/[\u202f\u00a0\u2009]/g, " ")
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201c\u201d]/g, '"')
    .replace(/[\u2013\u2014]/g, "-")
    .replace(/\u2026/g, "...")
    .replace(/[^\x20-\x7e\u00a0-\u00ff\u20ac\u0152\u0153\u0178]/g, "");
const money = (c: number) => clean(euros(c));

export const A4 = { w: 595.28, h: 841.89 };
export const M = 42; // marge
const INK = rgb(0.07, 0.07, 0.08);
const MUTED = rgb(0.42, 0.42, 0.45);
const LINE = rgb(0.86, 0.86, 0.88);

export function wrap(text: string, font: PDFFont, size: number, width: number): string[] {
  const out: string[] = [];
  for (const para of text.split(/\r?\n/).map(clean)) {
    let line = "";
    for (const word of para.split(/\s+/)) {
      const test = line ? `${line} ${word}` : word;
      if (font.widthOfTextAtSize(test, size) <= width) line = test;
      else {
        if (line) out.push(line);
        // mot plus long que la colonne : coupe brute
        let w = word;
        while (font.widthOfTextAtSize(w, size) > width && w.length > 1) {
          let i = w.length;
          while (i > 1 && font.widthOfTextAtSize(w.slice(0, i), size) > width) i--;
          out.push(w.slice(0, i));
          w = w.slice(i);
        }
        line = w;
      }
    }
    out.push(line);
  }
  return out;
}

/** Information et formulaire de rétractation (C. conso. L221-5, L221-18 et s., modèles annexés aux art. R221-1 et R221-3). */
function withdrawalNotice(d: BillingPdfInput): [string, string][] {
  const who = [d.company.name, d.company.address?.replace(/\s*\n\s*/g, ", "), d.company.phone, d.company.email].filter(Boolean).join(", ");
  return [
    ["Droit de rétractation du client particulier", "Ce droit vaut si vous signez à distance ou hors des locaux de l'entreprise, par exemple chez vous. Vous avez le droit de vous rétracter du présent contrat sans donner de motif dans un délai de quatorze jours. Le délai expire quatorze jours après le jour de la conclusion du contrat ou, si le contrat porte principalement sur la livraison de biens, quatorze jours après leur réception."],
    ["", `Pour exercer ce droit, vous devez notifier votre décision au moyen d'une déclaration dénuée d'ambiguïté, par lettre ou par courriel, à : ${who}. ${d.online ? "Vous pouvez aussi le faire en ligne avec le bouton « Renoncer au contrat ici », sur la page où vous signez ce devis. " : ""}Vous pouvez utiliser le formulaire ci-dessous, mais ce n'est pas obligatoire. Il suffit d'envoyer votre décision avant la fin du délai.`],
    ["Effets de la rétractation", "En cas de rétractation, tous les paiements reçus de vous vous sont remboursés sans retard excessif et au plus tard quatorze jours après le jour où l'entreprise est informée de votre décision, avec le même moyen de paiement que celui utilisé, sauf accord de votre part, et sans frais pour vous."],
    ["", "Si vous avez demandé que les travaux commencent pendant le délai de rétractation, vous devrez payer un montant proportionnel à ce qui a été fait jusqu'à votre décision. Une fois les travaux entièrement exécutés à votre demande expresse, vous perdez ce droit."],
    ["", "Ce droit ne s'applique pas aux travaux d'entretien ou de réparation à réaliser en urgence à votre domicile et que vous avez expressément demandés, dans la limite des pièces et travaux strictement nécessaires à l'urgence, ni aux biens fabriqués sur mesure."],
    ["Formulaire de rétractation", "(À compléter et à renvoyer seulement si vous souhaitez vous rétracter.)"],
    ["", `À l'attention de ${who} :`],
    ["", `Je vous notifie par la présente ma rétractation du contrat portant sur le devis n° ${d.number}, « ${d.title} ».`],
    ["", "Devis accepté le : ........................................"],
    ["", "Nom du client : ........................................"],
    ["", "Adresse du client : ................................................................................"],
    ["", "Date et signature (seulement si ce formulaire est envoyé sur papier) :"],
  ];
}

const fonts = new Map<string, Uint8Array>();
export function fontFile(name: string) {
  let f = fonts.get(name);
  if (!f) fonts.set(name, (f = new Uint8Array(readFileSync(path.join(process.cwd(), "assets/pdf", name)))));
  return f;
}

export async function renderBillingPdf(d: BillingPdfInput, issuedAt?: Date, onBox?: (b: SignBox) => void): Promise<Uint8Array> {
  const pdf = await PDFDocument.create();
  pdf.setTitle(clean(`${TITLES[d.type]} ${d.number ?? ""} - ${d.company.name}`));
  pdf.setAuthor(clean(d.company.name));
  pdf.setCreator("BTP IA");
  // Polices intégrées (sous-ensemble) : exigé par PDF/A, donc par Factur-X.
  pdf.registerFontkit(fontkit);
  const font = await pdf.embedFont(fontFile("LiberationSans-Regular.ttf"), { subset: true });
  const bold = await pdf.embedFont(fontFile("LiberationSans-Bold.ttf"), { subset: true });

  let page: PDFPage = pdf.addPage([A4.w, A4.h]);
  let y = A4.h - M;
  const footerTop = M + 58;

  const text = (s: string, x: number, yy: number, o: { size?: number; f?: PDFFont; color?: ReturnType<typeof rgb>; right?: boolean } = {}) => {
    const size = o.size ?? 9;
    const f = o.f ?? font;
    const t = clean(s);
    page.drawText(t, { x: o.right ? x - f.widthOfTextAtSize(t, size) : x, y: yy, size, font: f, color: o.color ?? INK });
  };

  // ---------- En-tête ----------
  text(d.company.name, M, y, { size: 14, f: bold });
  let cy = y - 15;
  for (const l of [d.company.address, [d.company.phone, d.company.email].filter(Boolean).join(" · ")].filter(Boolean) as string[]) {
    for (const w of wrap(l, font, 9, 250)) {
      text(w, M, cy, { color: MUTED });
      cy -= 11;
    }
  }
  text(d.progress ? `${TITLES[d.type]} N° ${d.progress.number}` : TITLES[d.type], A4.w - M, y, { size: 16, f: bold, right: true });
  text(d.number ? `N° ${d.number}` : "BROUILLON - non numéroté", A4.w - M, y - 17, { size: 10, right: true, color: d.number ? INK : rgb(0.7, 0.1, 0.1) });
  let ry = y - 31;
  const meta: [string, string | null | undefined][] = [
    ["Date", d.issueDate ? dateFr(d.issueDate) : null],
    [d.type === "quote" ? "Valable jusqu'au" : "Échéance", d.type === "quote" ? (d.validUntil ? dateFr(d.validUntil) : null) : d.type === "credit_note" ? null : d.dueDate ? dateFr(d.dueDate) : null],
    ["Devis de référence", d.type !== "quote" ? d.quoteNumber : null],
    ["Facture d'origine", d.type === "credit_note" ? d.creditedNumber : null],
  ];
  for (const [k, v] of meta) {
    if (!v) continue;
    text(`${k} : ${v}`, A4.w - M, ry, { right: true, color: MUTED });
    ry -= 11;
  }
  y = Math.min(cy, ry) - 14;

  // ---------- Client ----------
  const boxX = A4.w / 2 + 10;
  const clientLines = [d.client.name, d.client.contactName && d.client.kind === "company" ? `À l'attention de ${d.client.contactName}` : null, d.client.address, [d.client.postalCode, d.client.city].filter(Boolean).join(" ") || null, d.client.siret ? `SIREN ${d.client.siret.replace(/\s/g, "").slice(0, 9)}` : null, d.client.vatNumber ? `TVA ${d.client.vatNumber}` : null].filter(Boolean) as string[];
  const boxH = 18 + clientLines.length * 12;
  page.drawRectangle({ x: boxX, y: y - boxH, width: A4.w - M - boxX, height: boxH, borderColor: LINE, borderWidth: 1 });
  text("CLIENT", boxX + 10, y - 13, { size: 7, f: bold, color: MUTED });
  clientLines.forEach((l, i) => text(l, boxX + 10, y - 26 - i * 12, { f: i === 0 ? bold : font }));
  text("Objet", M, y - 13, { size: 7, f: bold, color: MUTED });
  let oy = y - 26;
  for (const w of wrap(d.title, bold, 10, boxX - M - 20)) {
    text(w, M, oy, { size: 10, f: bold });
    oy -= 13;
  }
  if (d.siteName) {
    text(`Chantier : ${d.siteName}`, M, oy, { color: MUTED });
    oy -= 12;
  }
  if (d.place) for (const w of wrap(`Lieu des travaux : ${d.place}`, font, 9, boxX - M - 20)) {
    text(w, M, oy, { color: MUTED });
    oy -= 12;
  }
  y = Math.min(y - boxH, oy) - 30;

  // ---------- Tableau ----------
  const cols = { label: M, qty: 336, unit: 344, pu: 436, vat: 454, total: A4.w - M };
  const header = () => {
    page.drawRectangle({ x: M, y: y - 6, width: A4.w - 2 * M, height: 18, color: rgb(0.96, 0.96, 0.97) });
    text("Désignation", cols.label + 4, y, { size: 8, f: bold });
    text("Qté", cols.qty, y, { size: 8, f: bold, right: true });
    text("Unité", cols.unit, y, { size: 8, f: bold });
    text("PU HT", cols.pu, y, { size: 8, f: bold, right: true });
    text("TVA", cols.vat + 18, y, { size: 8, f: bold, right: true });
    text("Total HT", cols.total - 4, y, { size: 8, f: bold, right: true });
    y -= 20;
  };
  const blankPage = () => {
    page = pdf.addPage([A4.w, A4.h]);
    y = A4.h - M;
  };
  const newPage = () => {
    blankPage();
    header();
  };
  header();
  let lastSection: string | null = null;
  for (const l of d.lines) {
    if (l.section && l.section !== lastSection) {
      if (y < footerTop + 40) newPage();
      text(l.section.toUpperCase(), cols.label + 4, y, { size: 8, f: bold, color: MUTED });
      y -= 14;
      lastSection = l.section;
    }
    const rows = wrap(l.label, font, 9, cols.qty - cols.label - 40);
    const h = rows.length * 11 + 6;
    if (y - h < footerTop + 10) newPage();
    rows.forEach((r, i) => text(r, cols.label + 4, y - i * 11));
    const qty = clean(l.quantity.toLocaleString("fr-FR", { maximumFractionDigits: 3 }));
    text(qty, cols.qty, y, { right: true });
    text(l.unit, cols.unit, y);
    text(money(l.unitPriceCents), cols.pu, y, { right: true });
    text(`${clean(l.vatRate.toLocaleString("fr-FR"))} %`, cols.vat + 18, y, { right: true });
    text(money(roundCents(l.quantity * l.unitPriceCents)), cols.total - 4, y, { right: true });
    y -= h;
    page.drawLine({ start: { x: M, y: y + 8 }, end: { x: A4.w - M, y: y + 8 }, thickness: 0.5, color: LINE });
  }

  // ---------- Totaux ----------
  const exempt = !!d.company.legal.vatExempt;
  const totalRows: [string, string, boolean?][] = [["Total HT", money(d.totals.totalHtCents)]];
  if (!exempt) {
    for (const v of d.totals.vatBreakdown.filter((b) => b.rate > 0)) totalRows.push([`TVA ${clean(v.rate.toLocaleString("fr-FR"))} % sur ${money(v.baseCents)}`, money(roundCents((v.baseCents * v.rate) / 100))]);
    if (d.reverseCharge) totalRows.push(["TVA due par le client", money(0)]);
    totalRows.push(["Total TTC", money(d.totals.totalTtcCents), true]);
  }
  if (d.paidCents) {
    totalRows.push(["Déjà réglé", money(d.paidCents)]);
    if (!d.retentionCents) totalRows.push(["Reste à payer", money((exempt ? d.totals.totalHtCents : d.totals.totalTtcCents) - d.paidCents), true]);
  }
  if (d.retentionCents) {
    totalRows.push(["Retenue de garantie", money(-d.retentionCents)]);
    totalRows.push(["À payer maintenant", money((exempt ? d.totals.totalHtCents : d.totals.totalTtcCents) - d.retentionCents - (d.paidCents ?? 0)), true]);
  }
  if (y - totalRows.length * 15 - 20 < footerTop) blankPage();
  y -= 8;
  for (const [k, v, strong] of totalRows) {
    text(k, cols.pu - 60, y, { f: strong ? bold : font, size: strong ? 10 : 9, right: false });
    text(v, cols.total - 4, y, { f: strong ? bold : font, size: strong ? 10 : 9, right: true });
    y -= 15;
  }
  if (exempt) {
    text(exemptText(d.issueDate), cols.total - 4, y, { size: 8, color: MUTED, right: true });
    y -= 13;
  }

  // ---------- Conditions ----------
  const L = d.company.legal;
  const cond: string[] = [];
  if (d.reverseCharge) cond.push(reverseText(d.issueDate));
  if (d.progress) cond.push(`Marché : ${money(d.progress.marketHtCents)} HT. Travaux faits à ce jour : ${money(d.progress.doneHtCents)} HT, soit ${clean((d.progress.marketHtCents ? (d.progress.doneHtCents / d.progress.marketHtCents) * 100 : 0).toLocaleString("fr-FR", { maximumFractionDigits: 1 }))} %. Cette situation facture la part qui ne l'était pas encore.`);
  if (d.retentionCents) cond.push(`Retenue de garantie de ${money(d.retentionCents)}, comprise dans le total TTC : à verser un an après la réception des travaux, sauf opposition motivée du client (loi n° 71-584 du 16 juillet 1971).`);
  if (d.notes) cond.push(d.notes);
  if (d.type === "quote") {
    cond.push(`Devis valable ${d.validUntil ? `jusqu'au ${dateFr(d.validUntil)}` : "30 jours"}. Conditions de paiement : ${d.paymentTermsDays} jours à réception de facture.`);
    if (d.deposit) cond.push(`Acompte de ${d.deposit.percent} % à la signature, soit ${money(d.deposit.cents)} TTC.${d.deposit.wait ? " Aucun paiement n'est demandé avant la fin du délai légal de 7 jours après la signature." : ""}`);
  } else if (d.type !== "credit_note") {
    cond.push(`Paiement à ${d.paymentTermsDays} jours${d.dueDate ? `, au plus tard le ${dateFr(d.dueDate)}` : ""}. Pas d'escompte pour paiement anticipé.`);
    cond.push(`En cas de retard : pénalités au taux de ${L.latePenaltyRate || "trois fois le taux d'intérêt légal"}, et pour les clients professionnels une indemnité forfaitaire pour frais de recouvrement de 40 € (art. L441-10 et D441-5 du Code de commerce).`);
    if (L.iban) cond.push(`Règlement par virement : IBAN ${L.iban}`);
  }
  cond.push(...mentions({ type: d.type, company: d.company, client: d.client, place: d.place ?? null, doc: d.doc ?? {}, lines: d.lines, totalHtCents: d.totals.totalHtCents, reverseCharge: !!d.reverseCharge }));
  if (L.insurer) cond.push(`Assurance décennale : ${L.insurer}${L.insurancePolicy ? `, contrat n° ${L.insurancePolicy}` : ""}${L.insuranceCoverage ? `, couverture : ${L.insuranceCoverage}` : ""}.`);
  y -= 6;
  for (const c of cond) {
    for (const w of wrap(c, font, 8, A4.w - 2 * M)) {
      if (y < footerTop) blankPage();
      text(w, M, y, { size: 8, color: MUTED });
      y -= 10;
    }
    y -= 3;
  }

  // ---------- Bon pour accord (devis) ----------
  if (d.type === "quote") {
    const bh = 92;
    if (y - bh - 10 < footerTop) blankPage();
    y -= 8;
    const bx = A4.w / 2 + 10;
    page.drawRectangle({ x: bx, y: y - bh, width: A4.w - M - bx, height: bh, borderColor: LINE, borderWidth: 1 });
    onBox?.({ page: pdf.getPageCount() - 1, x: bx, y: y - bh, w: A4.w - M - bx, h: bh });
    text("Bon pour accord", bx + 10, y - 14, { f: bold });
    text("Date, nom et signature du client", bx + 10, y - 27, { size: 8, color: MUTED });
  }
  if (d.withdrawal || d.online?.consumer) {
    blankPage();
    for (const [title, body] of withdrawalNotice(d)) {
      if (title) { text(title, M, y, { size: 11, f: bold }); y -= 17; }
      for (const w of wrap(body, font, 9, A4.w - 2 * M)) { text(w, M, y); y -= 12.5; }
      y -= 9;
    }
  }

  // ---------- Pied de page légal, sur chaque page ----------
  const legalLine = [
    d.company.name,
    L.legalForm,
    L.capital ? `capital ${L.capital}` : null,
    d.company.siret ? `SIRET ${d.company.siret}` : null,
    L.rcs,
    d.company.vatNumber && !exempt ? `TVA ${d.company.vatNumber}` : null,
  ]
    .filter(Boolean)
    .join(" · ");
  const pages = pdf.getPages();
  pages.forEach((p, i) => {
    page = p;
    if (d.draft) p.drawText("BROUILLON", { x: (A4.w - bold.widthOfTextAtSize("BROUILLON", 64)) / 2, y: A4.h / 2, size: 64, font: bold, color: rgb(0.8, 0.8, 0.82), opacity: 0.35 });
    p.drawLine({ start: { x: M, y: M + 22 }, end: { x: A4.w - M, y: M + 22 }, thickness: 0.5, color: LINE });
    wrap(legalLine, font, 7, A4.w - 2 * M - 40).forEach((w, j) => text(w, M, M + 12 - j * 9, { size: 7, color: MUTED }));
    text(`${i + 1} / ${pages.length}`, A4.w - M, M + 12, { size: 7, color: MUTED, right: true });
  });

  // Factures émises : Factur-X EN 16931 (XML joint, PDF/A-3B).
  if (facturxSupported(d)) await makeFacturX(pdf, buildFacturXml(d), { title: clean(`${TITLES[d.type]} ${d.number} - ${d.company.name}`), author: clean(d.company.name), date: issuedAt ?? new Date() });

  return pdf.save();
}
