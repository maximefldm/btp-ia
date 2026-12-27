import "server-only";
import fontkit from "@pdf-lib/fontkit";
import { PDFDocument, rgb, type PDFFont, type PDFPage } from "pdf-lib";
import { clean, fontFile, wrap } from "./billing-pdf";

export type ReportInput = {
  company: { name: string; address: string | null; phone: string | null; email: string | null };
  title: string;
  /** Nature du document, « Rapport de chantier » par défaut. */
  kind?: string;
  period: string;
  /** Phrase d'avertissement écrite sous les informations. */
  notice?: string;
  facts: [string, string][];
  progress: number | null; // null : pas de barre d'avancement
  sections: { title: string; empty?: string; rows: { text: string; note?: string; tag?: string; tone?: "red" | "green" | "gray" }[] }[];
  photos: { jpeg: Uint8Array; caption: string }[];
};

const A4 = { w: 595.28, h: 841.89 };
const M = 42;
const W = A4.w - 2 * M;
const INK = rgb(0.07, 0.07, 0.08);
const MUTED = rgb(0.42, 0.42, 0.45);
const LINE = rgb(0.86, 0.86, 0.88);
const TAG = { red: rgb(0.7, 0.16, 0.13), green: rgb(0.08, 0.47, 0.29), gray: MUTED };

/** Rapport de chantier : une synthèse à imprimer ou à envoyer, sans aucun montant. */
export async function renderReportPdf(d: ReportInput): Promise<Uint8Array> {
  const pdf = await PDFDocument.create();
  pdf.setTitle(clean(`${d.kind ?? "Rapport de chantier"} - ${d.title}`));
  pdf.setAuthor(clean(d.company.name));
  pdf.setCreator("BTP IA");
  pdf.registerFontkit(fontkit);
  const font = await pdf.embedFont(fontFile("LiberationSans-Regular.ttf"), { subset: true });
  const bold = await pdf.embedFont(fontFile("LiberationSans-Bold.ttf"), { subset: true });
  let page: PDFPage = pdf.addPage([A4.w, A4.h]);
  let y = A4.h - M;

  const text = (s: string, x: number, o: { size?: number; f?: PDFFont; color?: ReturnType<typeof rgb>; right?: boolean; at?: number } = {}) => {
    const { size = 9.5, f = font } = o;
    const t = clean(s);
    page.drawText(t, { x: o.right ? x - f.widthOfTextAtSize(t, size) : x, y: o.at ?? y, size, font: f, color: o.color ?? INK });
  };
  const room = (h: number) => {
    if (y - h > M + 24) return;
    page = pdf.addPage([A4.w, A4.h]);
    y = A4.h - M;
  };

  text(d.company.name, M, { size: 12, f: bold });
  text([d.company.phone, d.company.email].filter(Boolean).join(" · "), A4.w - M, { right: true, color: MUTED });
  y -= 34;
  text(d.kind ?? "Rapport de chantier", M, { size: 10, color: MUTED });
  y -= 22;
  for (const l of wrap(d.title, bold, 19, W)) {
    text(l, M, { size: 19, f: bold });
    y -= 23;
  }
  text(d.period, M, { size: 10, color: MUTED });
  y -= 24;

  // Avancement
  if (d.progress != null) {
    text("Avancement", M, { f: bold });
    text(`${d.progress} %`, A4.w - M, { f: bold, right: true });
    y -= 13;
    page.drawRectangle({ x: M, y, width: W, height: 7, color: LINE });
    if (d.progress) page.drawRectangle({ x: M, y, width: (W * Math.min(100, d.progress)) / 100, height: 7, color: rgb(0.33, 0.41, 0.94) });
    y -= 24;
  }

  // Informations, sur deux colonnes
  for (let i = 0; i < d.facts.length; i += 2) {
    const cells = d.facts.slice(i, i + 2).map(([k, v]) => ({ k, v: wrap(v, font, 9.5, W / 2 - 14) }));
    const h = Math.max(...cells.map((c) => c.v.length)) * 12 + 18;
    room(h);
    cells.forEach((c, n) => {
      const x = M + n * (W / 2);
      text(c.k, x, { size: 8, color: MUTED });
      c.v.forEach((l, j) => text(l, x, { at: y - 12 - j * 12 }));
    });
    y -= h;
  }

  for (const l of d.notice ? wrap(d.notice, font, 9, W) : []) {
    room(12);
    text(l, M, { size: 9, color: MUTED });
    y -= 12;
  }

  for (const s of d.sections) {
    if (!s.rows.length && !s.empty) continue;
    room(52);
    y -= 12;
    text(s.title, M, { size: 12.5, f: bold });
    y -= 8;
    page.drawLine({ start: { x: M, y }, end: { x: A4.w - M, y }, thickness: 0.8, color: LINE });
    y -= 15;
    if (!s.rows.length) {
      text(s.empty!, M, { color: MUTED });
      y -= 14;
    }
    for (const r of s.rows) {
      const tagW = r.tag ? bold.widthOfTextAtSize(clean(r.tag), 8.5) + 14 : 0;
      const lines = wrap(r.text, font, 9.5, W - tagW);
      const notes = r.note ? wrap(r.note, font, 8.5, W) : [];
      room(Math.min(lines.length * 12 + notes.length * 11 + 6, 300));
      if (r.tag) text(r.tag, A4.w - M, { size: 8.5, f: bold, right: true, color: TAG[r.tone ?? "gray"] });
      for (const l of lines) {
        room(12);
        text(l, M);
        y -= 12;
      }
      for (const l of notes) {
        room(11);
        text(l, M, { size: 8.5, color: MUTED });
        y -= 11;
      }
      y -= 5;
    }
  }

  if (d.photos.length) {
    const cw = (W - 12) / 2;
    room(220);
    y -= 12;
    text("Photos", M, { size: 12.5, f: bold });
    y -= 16;
    for (let i = 0; i < d.photos.length; i += 2) {
      const pair = await Promise.all(d.photos.slice(i, i + 2).map(async (p) => ({ ...p, img: await pdf.embedJpg(p.jpeg) })));
      const sizes = pair.map((p) => p.img.scaleToFit(cw, 190));
      const h = Math.max(...sizes.map((s) => s.height));
      room(h + 26);
      pair.forEach((p, n) => {
        const x = M + n * (cw + 12);
        page.drawImage(p.img, { x, y: y - sizes[n].height, ...sizes[n] });
        text(wrap(p.caption, font, 8, cw)[0], x, { at: y - h - 11, size: 8, color: MUTED });
      });
      y -= h + 26;
    }
  }

  const pages = pdf.getPages();
  pages.forEach((p, i) => {
    page = p;
    text(d.title, M, { at: 26, size: 7.5, color: MUTED });
    text(`${i + 1} / ${pages.length}`, A4.w - M, { at: 26, size: 7.5, color: MUTED, right: true });
  });
  return pdf.save();
}
