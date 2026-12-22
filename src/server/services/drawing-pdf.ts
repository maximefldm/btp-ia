import "server-only";
import { PDFDocument, StandardFonts, rgb, type PDFPage } from "pdf-lib";
import { NETWORKS, bounds, drawingIssues, openingRect, roomQuantities, routeNetwork, wallBoxes, type DrawingData } from "@/lib/drawing";

const MM = 72 / 25.4;
const A3 = [420 * MM, 297 * MM] as const;
const SCALES = [20, 50, 100, 200, 500, 1000];
const hex = (c: string) => rgb(...([1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16) / 255) as [number, number, number]));
/** Les polices PDF standard ne connaissent que l'alphabet latin : le reste est remplacé au lieu de faire échouer le plan. */
const latin = (s: string) => s.replace(/[\u202f\u00a0]/g, " ").replace(/[^\x20-\x7e\u00a1-\u00ff€’–œŒ…]/g, "?");
const m = (n: number) => n.toFixed(2).replace(".", ",");

/** Plan coté sur une page A3, à la plus grande échelle usuelle qui tient. */
export async function renderDrawingPdf(d: DrawingData, info: { title: string; company: string }) {
  const pdf = await PDFDocument.create();
  pdf.setTitle(info.title);
  const page: PDFPage = pdf.addPage([A3[0], A3[1]]);
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const b = bounds(d);
  const pad = 1; // place des cotes extérieures, en mètres
  const area = { x: 12 * MM, y: 32 * MM, w: 396 * MM, h: 253 * MM };
  const scale = SCALES.find((s) => ((b.x1 - b.x0 + 2 * pad) * 1000 * MM) / s <= area.w && ((b.y1 - b.y0 + 2 * pad) * 1000 * MM) / s <= area.h) ?? 2000;
  const k = (1000 * MM) / scale;
  const ox = area.x + (area.w - (b.x1 - b.x0) * k) / 2, oy = area.y + (area.h + (b.y1 - b.y0) * k) / 2;
  const X = (x: number) => ox + (x - b.x0) * k, Y = (y: number) => oy - (y - b.y0) * k;
  const text = (s: string, x: number, y: number, size = 8, f = font, center = true, color = rgb(0.04, 0.04, 0.05)) => {
    const t = latin(s);
    page.drawText(t, { x: center ? x - f.widthOfTextAtSize(t, size) / 2 : x, y, size, font: f, color });
  };
  const ink = rgb(0.17, 0.17, 0.18), grey = rgb(0.42, 0.42, 0.45);

  for (const w of wallBoxes({ ...d, openings: [] })) page.drawRectangle({ x: X(w.x0), y: Y(w.y1), width: (w.x1 - w.x0) * k, height: (w.y1 - w.y0) * k, color: ink });
  for (const o of d.openings) {
    const r = openingRect(d, o);
    if (!r) continue;
    page.drawRectangle({ x: X(r.x0), y: Y(r.y1), width: (r.x1 - r.x0) * k, height: (r.y1 - r.y0) * k, color: rgb(1, 1, 1), borderColor: ink, borderWidth: 0.4 });
    const flat = o.side === "n" || o.side === "s";
    if (o.kind === "window") {
      const mid = flat ? (r.y0 + r.y1) / 2 : (r.x0 + r.x1) / 2;
      page.drawLine(flat ? { start: { x: X(r.x0), y: Y(mid) }, end: { x: X(r.x1), y: Y(mid) }, thickness: 0.6, color: ink } : { start: { x: X(mid), y: Y(r.y0) }, end: { x: X(mid), y: Y(r.y1) }, thickness: 0.6, color: ink });
    }
  }
  for (const r of d.rooms) {
    const cx = X(r.x + r.w / 2), cy = Y(r.y + r.d / 2);
    const size = Math.max(5, Math.min(10, (r.w * k) / 9));
    text(r.name, cx, cy + size * 0.6, size, bold);
    text(`${m(roomQuantities(d, r).floor)} m²`, cx, cy - size * 0.7, size * 0.85);
    text(`${m(r.w)} × ${m(r.d)}`, cx, cy - size * 1.9, size * 0.75, font, true, grey);
  }
  const outer = d.rooms.reduce((o, r) => ({ x0: Math.min(o.x0, r.x - d.wall), y0: Math.min(o.y0, r.y - d.wall), x1: Math.max(o.x1, r.x + r.w + d.wall), y1: Math.max(o.y1, r.y + r.d + d.wall) }), { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity });
  const top = Y(b.y0) + 14, left = X(b.x0) - 14;
  page.drawLine({ start: { x: X(outer.x0), y: top }, end: { x: X(outer.x1), y: top }, thickness: 0.5, color: grey });
  text(m(outer.x1 - outer.x0), (X(outer.x0) + X(outer.x1)) / 2, top + 3);
  page.drawLine({ start: { x: left, y: Y(outer.y0) }, end: { x: left, y: Y(outer.y1) }, thickness: 0.5, color: grey });
  text(m(outer.y1 - outer.y0), left - 14, (Y(outer.y0) + Y(outer.y1)) / 2);

  let legend = area.x;
  for (const n of d.networks) {
    const color = hex(NETWORKS[n.kind].color);
    const route = routeNetwork(d, n);
    for (const s of route?.segments ?? []) page.drawLine({ start: { x: X(s.x0), y: Y(s.y0) }, end: { x: X(s.x1), y: Y(s.y1) }, thickness: 1.4, color });
    for (const p of n.points) {
      page.drawCircle({ x: X(p.x), y: Y(p.y), size: 2.6, color });
      text(p.label, X(p.x), Y(p.y) + 4, 6);
    }
    if (n.source) page.drawRectangle({ x: X(n.source.x) - 3.5, y: Y(n.source.y) - 3.5, width: 7, height: 7, color });
    if (route) {
      const t = `${NETWORKS[n.kind].label} : ${m(route.length)} m`;
      page.drawRectangle({ x: legend, y: 25 * MM, width: 8, height: 3, color });
      text(t, legend + 12, 24.5 * MM, 7, font, false);
      legend += 24 + font.widthOfTextAtSize(latin(t), 7);
    }
  }
  page.drawLine({ start: { x: area.x, y: 22 * MM }, end: { x: area.x + area.w, y: 22 * MM }, thickness: 0.6, color: grey });
  text(info.title, area.x, 16 * MM, 12, bold, false);
  text(`${info.company} · échelle 1/${scale} sur A3 · hauteur sous plafond ${m(d.height)} m · cotes intérieures en mètres`, area.x, 11 * MM, 8, font, false, grey);
  text(`Plan de principe, à vérifier sur place. Ne vaut ni plan d'exécution ni étude de structure.${drawingIssues(d).length ? " Attention : ce plan contient des incohérences signalées dans l'application." : ""}`, area.x, 7 * MM, 7, font, false, grey);
  return pdf.save();
}
