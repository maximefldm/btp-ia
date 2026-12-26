import "server-only";
import fontkit from "@pdf-lib/fontkit";
import { PDFDocument, rgb, type PDFFont } from "pdf-lib";
import { dateFr, euros } from "@/lib/format";
import type { NoticeLetter } from "../db/schema";
import { A4, M, clean, fontFile, wrap, type BillingPdfInput } from "./billing-pdf";

type Party = Pick<BillingPdfInput, "company" | "client">;
export interface InvoiceRef { number: string; title: string; issueDate: string | null; dueDate: string | null; totalTtcCents: number; siteName: string | null }

async function sheet(title: string, party: Party) {
  const pdf = await PDFDocument.create();
  pdf.setTitle(clean(title));
  pdf.setAuthor(clean(party.company.name));
  pdf.setCreator("BTP IA");
  pdf.registerFontkit(fontkit);
  const font = await pdf.embedFont(fontFile("LiberationSans-Regular.ttf"), { subset: true });
  const bold = await pdf.embedFont(fontFile("LiberationSans-Bold.ttf"), { subset: true });
  let page = pdf.addPage([A4.w, A4.h]);
  const c = { y: A4.h - 56 };
  const L = 62, R = A4.w - 62;
  const put = (s: string, x: number, o: { size?: number; f?: PDFFont; right?: boolean; y?: number } = {}) => {
    const f = o.f ?? font, size = o.size ?? 10.5, t = clean(s);
    page.drawText(t, { x: o.right ? x - f.widthOfTextAtSize(t, size) : x, y: o.y ?? c.y, size, font: f, color: rgb(0.07, 0.07, 0.08) });
  };
  const room = (h: number) => { if (c.y - h < M + 40) { page = pdf.addPage([A4.w, A4.h]); c.y = A4.h - 56; } };
  const para = (s: string, o: { f?: PDFFont; size?: number; gap?: number; indent?: number } = {}) => {
    const size = o.size ?? 10.5;
    for (const l of wrap(s, o.f ?? font, size, R - L - (o.indent ?? 0))) { room(size * 1.45); put(l, L + (o.indent ?? 0), { f: o.f, size }); c.y -= size * 1.45; }
    c.y -= o.gap ?? 8;
  };
  const rows = (list: [string, string, boolean?][]) => {
    for (const [k, v, strong] of list) {
      const lines = wrap(k, strong ? bold : font, 10.5, R - L - 130);
      room(lines.length * 15 + 8);
      lines.forEach((l, i) => put(l, L + 8, { f: strong ? bold : font, y: c.y - i * 15 }));
      put(v, R - 8, { f: strong ? bold : font, right: true });
      c.y -= lines.length * 15;
      page.drawLine({ start: { x: L, y: c.y + 9 }, end: { x: R, y: c.y + 9 }, thickness: 0.5, color: rgb(0.8, 0.8, 0.82) });
      c.y -= 5;
    }
    c.y -= 8;
  };
  const co = party.company;
  const foot = async () => {
    const line = [co.name, co.legal.legalForm, co.legal.capital ? `capital ${co.legal.capital}` : null, co.siret ? `SIRET ${co.siret}` : null, co.legal.rcs].filter(Boolean).join(" · ");
    for (const p of pdf.getPages()) wrap(line, font, 7.5, R - L).forEach((l, i) => p.drawText(l, { x: L, y: M - 4 - i * 9, size: 7.5, font, color: rgb(0.42, 0.42, 0.45) }));
    return pdf.save();
  };
  return { c, put, para, rows, room, bold, L, R, foot };
}

/** Mise en demeure de payer. Fond du droit : lib/recovery. */
export async function renderNotice(party: Party, inv: InvoiceRef, l: NoticeLetter) {
  const s = await sheet(`Mise en demeure - facture ${inv.number}`, party);
  const { company: co, client: cl } = party;
  s.put(co.name, s.L, { f: s.bold, size: 12 });
  s.c.y -= 15;
  for (const x of [co.address, co.phone, co.email].filter(Boolean) as string[]) for (const w of wrap(x, s.bold, 9.5, 220)) { s.put(w, s.L, { size: 9.5 }); s.c.y -= 13; }
  // Adresse du client à la place de la fenêtre d'une enveloppe à droite.
  let y = A4.h - 150;
  for (const x of [cl.name, cl.kind === "company" && cl.contactName ? `À l'attention de ${cl.contactName}` : null, cl.address, [cl.postalCode, cl.city].filter(Boolean).join(" ")].filter(Boolean) as string[]) for (const w of wrap(x, s.bold, 10.5, 215)) { s.put(w, 318, { y }); y -= 14; }
  s.c.y = Math.min(s.c.y, y) - 24;
  s.put(`Le ${dateFr(l.date, { day: "numeric", month: "long", year: "numeric" })}`, s.R, { right: true });
  s.c.y -= 26;
  s.para({ registered: "Lettre recommandée avec accusé de réception", hand: "Lettre remise en main propre contre décharge", email: "Envoyée par email" }[l.channel], { size: 9.5, gap: 10 });
  s.para(`Objet : mise en demeure de payer la facture ${inv.number}`, { f: s.bold, gap: 14 });
  s.para("Madame, Monsieur,");
  const past = l.reminders.length ? `Malgré ${l.reminders.length > 1 ? "nos relances des" : "notre relance du"} ${l.reminders.map((d) => dateFr(d)).join(" et ")}, la` : "La";
  s.para(`${past} facture ${inv.number}${inv.issueDate ? ` du ${dateFr(inv.issueDate)}` : ""} (${inv.title}${inv.siteName && inv.siteName !== inv.title ? `, chantier « ${inv.siteName} »` : ""}), d'un montant de ${euros(inv.totalTtcCents)} TTC, reste à payer. ${l.claim.remainingCents < inv.totalTtcCents ? `Il reste dû ${euros(l.claim.remainingCents)}, exigibles` : "Cette somme est exigible"} depuis le ${dateFr(l.since)}. Vous en trouverez une copie ci-jointe.`);
  s.para(`Par la présente, nous vous mettons en demeure de nous payer la somme de ${euros(l.claim.totalCents)} dans un délai de ${l.deadlineDays} jours à compter de la réception de cette lettre.`, { f: s.bold, gap: 14 });
  if (l.claim.penaltyCents || l.claim.feeCents) {
    s.rows([
      ["Reste dû sur la facture", euros(l.claim.remainingCents)],
      ...(l.claim.penaltyCents ? [[`Pénalités de retard : ${l.claim.lateDays} jours au taux annuel de ${l.claim.rate!.toLocaleString("fr-FR")} %`, euros(l.claim.penaltyCents)] as [string, string]] : []),
      ...(l.claim.feeCents ? [["Indemnité forfaitaire pour frais de recouvrement", euros(l.claim.feeCents)] as [string, string]] : []),
      ["Total à payer", euros(l.claim.totalCents), true],
    ]);
    s.para("Les pénalités de retard et l'indemnité forfaitaire sont dues de plein droit, en application des articles L441-10 et D441-5 du Code de commerce. Les pénalités continuent de courir jusqu'au paiement complet.");
  } else s.para("Conformément à l'article 1231-6 du Code civil, cette somme produit des intérêts au taux légal à compter de la présente mise en demeure.");
  if (co.legal.iban) s.para(`Règlement par virement : IBAN ${co.legal.iban}, référence ${inv.number}.`);
  if (l.extra) s.para(l.extra);
  s.para("Sans paiement de votre part dans ce délai, nous nous réservons le droit de saisir la juridiction compétente pour obtenir le règlement de cette somme.");
  s.para("Si vous avez déjà payé, ou si vous contestez cette facture, merci de nous le faire savoir par écrit avant la fin de ce délai.");
  s.para("Cette lettre vaut mise en demeure au sens de l'article 1344 du Code civil.", { gap: 12 });
  s.para("Veuillez agréer, Madame, Monsieur, nos salutations distinguées.", { gap: 22 });
  s.room(60);
  s.put(l.signer, 318, { f: s.bold });
  s.c.y -= 14;
  s.put(co.name, 318);
  return s.foot();
}

/** Première page du dossier remis au commissaire de justice, à l'avocat ou au tribunal. */
export async function renderCaseCover(party: Party, inv: InvoiceRef, o: { claim: NoticeLetter["claim"]; on: string; facts: { on: string; text: string }[]; pieces: string[]; limit: string }) {
  const s = await sheet(`Dossier de recouvrement - facture ${inv.number}`, party);
  const { company: co, client: cl } = party;
  s.para("Dossier de recouvrement", { f: s.bold, size: 18, gap: 4 });
  s.para(`Facture ${inv.number}, situation au ${dateFr(o.on)}`, { gap: 14 });
  const who = (p: { name: string; address?: string | null; siret?: string | null; email?: string | null; phone?: string | null }, town = "") => [p.name, [p.address, town].filter(Boolean).join(", "), p.siret ? `SIRET ${p.siret}` : "", p.email, p.phone].filter(Boolean).join(" · ");
  s.para("Créancier", { f: s.bold, gap: 0 });
  s.para(who(co));
  s.para("Débiteur", { f: s.bold, gap: 0 });
  s.para(who(cl, [cl.postalCode, cl.city].filter(Boolean).join(" ")), { gap: 14 });
  s.rows([
    ["Reste dû sur la facture", euros(o.claim.remainingCents)],
    ...(o.claim.penaltyCents ? [[`Pénalités de retard : ${o.claim.lateDays} jours au taux annuel de ${o.claim.rate!.toLocaleString("fr-FR")} %`, euros(o.claim.penaltyCents)] as [string, string]] : []),
    ...(o.claim.feeCents ? [["Indemnité forfaitaire de recouvrement", euros(o.claim.feeCents)] as [string, string]] : []),
    ["Total", euros(o.claim.totalCents), true],
  ]);
  s.para("Déroulé", { f: s.bold, gap: 4 });
  s.rows(o.facts.map((f) => [f.text, dateFr(f.on)]));
  s.para("Pièces jointes à la suite", { f: s.bold, gap: 2 });
  s.para(o.pieces.map((p, i) => `${i + 1}. ${p}`).join("\n"));
  s.para(`À titre indicatif, date limite pour agir en justice : ${dateFr(o.limit)}. À faire confirmer par un professionnel du droit.`, { size: 9 });
  return s.foot();
}

export async function mergePdf(parts: Uint8Array[], title: string) {
  const out = await PDFDocument.create();
  out.setTitle(clean(title));
  out.setCreator("BTP IA");
  for (const p of parts) {
    const src = await PDFDocument.load(p);
    (await out.copyPages(src, src.getPageIndices())).forEach((x) => out.addPage(x));
  }
  return out.save();
}
