import "server-only";
import fontkit from "@pdf-lib/fontkit";
import { PDFDocument, rgb, type PDFFont } from "pdf-lib";
import type { SignEvent } from "../db/schema";
import { SIGN_CHANNEL, SIGN_EVENT } from "@/lib/signing";
import { dateFr } from "@/lib/format";
import { A4, M, clean, fontFile, wrap, type SignBox } from "./billing-pdf";

const INK = rgb(0.07, 0.07, 0.08), MUTED = rgb(0.42, 0.42, 0.45), LINE = rgb(0.86, 0.86, 0.88);
/** Heure de Paris et heure UTC : aucune ambiguïté possible. */
export const stamp = (d: Date | string) => {
  const t = new Date(d);
  return `${t.toLocaleString("fr-FR", { timeZone: "Europe/Paris", dateStyle: "short", timeStyle: "medium" })}, heure de Paris (${t.toISOString().slice(0, 19).replace("T", " ")} UTC)`;
};

async function writer(pdf: PDFDocument) {
  pdf.registerFontkit(fontkit);
  const font = await pdf.embedFont(fontFile("LiberationSans-Regular.ttf"), { subset: true });
  const bold = await pdf.embedFont(fontFile("LiberationSans-Bold.ttf"), { subset: true });
  let page = pdf.addPage([A4.w, A4.h]), y = A4.h - 56;
  const room = (h: number) => { if (y - h < 50) { page = pdf.addPage([A4.w, A4.h]); y = A4.h - 56; } };
  const put = (s: string, x: number, size: number, f: PDFFont, color = INK) => page.drawText(clean(s), { x, y, size, font: f, color });
  return {
    font, bold,
    title(s: string) { room(40); put(s, M, 16, bold); y -= 26; },
    head(s: string) { room(50); y -= 8; put(s, M, 11, bold); y -= 17; },
    para(s: string, color = INK) { for (const l of wrap(s, font, 9, A4.w - 2 * M)) { room(13); put(l, M, 9, font, color); y -= 13; } y -= 5; },
    row(k: string, v: string) {
      const lines = wrap(v, font, 9, A4.w - 2 * M - 160);
      room(lines.length * 12.5 + 6);
      put(k, M, 9, bold);
      for (const l of lines) { put(l, M + 160, 9, font); y -= 12.5; }
      page.drawLine({ start: { x: M, y: y + 7 }, end: { x: A4.w - M, y: y + 7 }, thickness: 0.5, color: LINE });
      y -= 5;
    },
  };
}

export interface SignatureFacts {
  number: string; title: string; company: string; client: string;
  signerName: string; channel: string; contact: string | null; signedAt: Date;
  ip: string | null; userAgent: string | null; presentedSha256: string; earlyStart: boolean; withdrawalUntil: string | null;
}

/** Devis présenté + signature dans le cadre « Bon pour accord » + page de certificat. Le cachet est posé ensuite. */
export async function addSignature(presented: Uint8Array, box: SignBox, drawing: Uint8Array | null, f: SignatureFacts): Promise<PDFDocument> {
  const pdf = await PDFDocument.load(presented, { updateMetadata: false });
  const w = await writer(pdf);
  const page = pdf.getPage(box.page);
  // Le libellé « Date, nom et signature du client » laisse la place à la signature.
  page.drawRectangle({ x: box.x + 1, y: box.y + 1, width: box.w - 2, height: box.h - 20, color: rgb(1, 1, 1) });
  const text = (s: string, yy: number, size: number, font: PDFFont, color = INK) => page.drawText(clean(s), { x: box.x + 10, y: box.y + yy, size, font, color });
  if (drawing) {
    const img = await pdf.embedPng(drawing);
    const k = Math.min((box.w - 20) / img.width, 40 / img.height);
    page.drawImage(img, { x: box.x + 10, y: box.y + 30, width: img.width * k, height: img.height * k });
  }
  const name = wrap(f.signerName, w.bold, 9, box.w - 20)[0];
  text(name, drawing ? 19 : 40, 9, w.bold);
  text(`Signé en ligne le ${f.signedAt.toLocaleString("fr-FR", { timeZone: "Europe/Paris", dateStyle: "short", timeStyle: "short" })}`, drawing ? 8 : 26, 7.5, w.font, MUTED);

  w.title("Certificat de signature en ligne");
  w.para(`Ce document a été signé en ligne par le client. Il est verrouillé : toute modification faite après la signature est signalée par un lecteur PDF comme Adobe Acrobat.`);
  w.head("Document");
  w.row("Devis", `n° ${f.number}, ${f.title}`);
  w.row("Entreprise", f.company);
  w.row("Client", f.client);
  w.row("Empreinte du devis présenté", f.presentedSha256);
  w.head("Signature");
  w.row("Signataire", f.signerName);
  w.row("Accord donné", "« Bon pour accord : j'accepte ce devis et ses conditions. »");
  w.row("Date et heure", stamp(f.signedAt));
  w.row("Identification", `${SIGN_CHANNEL[f.channel]}${f.contact ? ` : ${f.contact}` : ""}`);
  w.row("Adresse IP", f.ip ?? "non connue");
  w.row("Appareil", f.userAgent ?? "non connu");
  if (f.withdrawalUntil) {
    w.head("Droit de rétractation");
    w.row("Possible jusqu'au", `${dateFr(f.withdrawalUntil)} inclus`);
    w.row("Début des travaux", f.earlyStart ? "Le client a demandé expressément que les travaux commencent avant la fin du délai." : "Le client n'a pas demandé que les travaux commencent avant la fin du délai.");
  }
  w.head("Portée");
  w.para("Signature électronique simple au sens du règlement (UE) n° 910/2014 (eIDAS), admise comme preuve par les articles 1366 et 1367 du Code civil. Elle n'est pas certifiée par un organisme extérieur.");
  return pdf;
}

/** Dossier de preuve de l'entreprise : le déroulé complet, avec les deux documents en pièces jointes. */
export async function renderProof(f: SignatureFacts, events: SignEvent[], o: { signedSha256: string; seal: string; signed: Uint8Array; presented: Uint8Array; withdrawal: { at: Date; name: string; email: string } | null; printedAt: Date }) {
  const pdf = await PDFDocument.create();
  pdf.setTitle(clean(`Dossier de preuve - devis ${f.number}`));
  pdf.setAuthor(clean(f.company));
  pdf.setCreator("BTP IA");
  const w = await writer(pdf);
  w.title(`Dossier de preuve : devis ${f.number}`);
  w.para(`Établi le ${stamp(o.printedAt)}.`, MUTED);
  w.row("Devis", f.title);
  w.row("Entreprise", f.company);
  w.row("Client", f.client);
  w.row("Signataire", f.signerName);
  w.row("Signé le", stamp(f.signedAt));
  w.row("Identification", `${SIGN_CHANNEL[f.channel]}${f.contact ? ` : ${f.contact}` : ""}`);
  w.row("Adresse IP", f.ip ?? "non connue");
  w.row("Appareil", f.userAgent ?? "non connu");
  if (f.withdrawalUntil) {
    w.row("Rétractation possible", `jusqu'au ${dateFr(f.withdrawalUntil)} inclus`);
    w.row("Travaux avant ce délai", f.earlyStart ? "demandés expressément par le client" : "non demandés");
  }
  if (o.withdrawal) w.row("Rétractation reçue", `${stamp(o.withdrawal.at)}, au nom de ${o.withdrawal.name}, accusé de réception demandé à ${o.withdrawal.email}`);
  w.head("Déroulé");
  for (const e of events) w.row(SIGN_EVENT[e.type], [stamp(e.at), e.detail, e.ip && `IP ${e.ip}`, e.userAgent].filter(Boolean).join("\n"));
  w.head("Empreintes SHA-256");
  w.row("Devis présenté", f.presentedSha256);
  w.row("Devis signé", o.signedSha256);
  w.row("Certificat du cachet", o.seal);
  w.para("Une empreinte change entièrement si un seul caractère du fichier change. Pour contrôler un exemplaire, comparez son empreinte à celle du « Devis signé », ou déposez-le sur la page du devis dans BTP IA.");
  w.head("Portée");
  w.para("Signature électronique simple au sens du règlement (UE) n° 910/2014 (eIDAS). En cas de contestation, l'entreprise doit prouver que le procédé identifie le signataire et garantit le lien avec l'acte (articles 1366 et 1367 du Code civil). Ce dossier réunit ces éléments ; il se complète avec vos échanges, l'acompte reçu et le début des travaux. Ce n'est pas un conseil juridique.");
  w.para("Pièces jointes à ce PDF : le devis signé et le devis tel qu'il a été présenté au client.");
  await pdf.attach(o.signed, "devis-signe.pdf", { mimeType: "application/pdf", description: "Devis signé et verrouillé", creationDate: f.signedAt });
  await pdf.attach(o.presented, "devis-presente.pdf", { mimeType: "application/pdf", description: "Devis présenté au client" });
  return pdf;
}
