import type { IDxf, IEntity } from "dxf-parser";

/** Fichier DXF mis à plat : des lignes et des textes par calque, en unités du dessin, Y vers le haut. */
export interface DxfPath { layer: string; color: string; /** x, y, x, y… */ points: number[]; fill?: boolean }
export interface DxfText { layer: string; color: string; x: number; y: number; height: number; /** Radians. */ angle: number; text: string; align: "left" | "center" | "right"; base: "alphabetic" | "middle" | "top" }
export interface DxfPlan { paths: DxfPath[]; texts: DxfText[]; layers: string[]; box: { x0: number; y0: number; x1: number; y1: number }; /** Mètres par unité, et vrai si le fichier le dit lui-même. */ unit: number; unitKnown: boolean; /** Vrai si le dessin est trop lourd pour être affiché en entier. */ cut: boolean }

export const DXF_UNITS: { value: number; label: string }[] = [{ value: 0.001, label: "millimètres" }, { value: 0.01, label: "centimètres" }, { value: 1, label: "mètres" }, { value: 0.0254, label: "pouces" }, { value: 0.3048, label: "pieds" }];
const INSUNITS: Record<number, number> = { 1: 0.0254, 2: 0.3048, 4: 0.001, 5: 0.01, 6: 1 };
const MAX_POINTS = 3_000_000;

/** Les anciens fichiers AutoCAD sont en Windows-1252, les récents en UTF-8. */
export function dxfText(bytes: ArrayBuffer | Uint8Array): string {
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    return new TextDecoder("windows-1252").decode(bytes);
  }
}

type M = [number, number, number, number, number, number];
const ONE: M = [1, 0, 0, 1, 0, 0];
const mul = (a: M, b: M): M => [a[0] * b[0] + a[2] * b[1], a[1] * b[0] + a[3] * b[1], a[0] * b[2] + a[2] * b[3], a[1] * b[2] + a[3] * b[3], a[0] * b[4] + a[2] * b[5] + a[4], a[1] * b[4] + a[3] * b[5] + a[5]];
const at = (m: M, x: number, y: number): [number, number] => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];

/** Couleur lisible sur fond blanc : le blanc d'AutoCAD devient noir, les teintes trop claires sont foncées. */
function ink(color: number | undefined): string {
  if (color == null) return "#1f2328";
  let [r, g, b] = [(color >> 16) & 255, (color >> 8) & 255, color & 255];
  const light = 0.299 * r + 0.587 * g + 0.114 * b;
  if (light > 215 && Math.max(r, g, b) - Math.min(r, g, b) < 40) return "#1f2328";
  if (light > 140) [r, g, b] = [r, g, b].map((v) => Math.round((v * 140) / light));
  return `rgb(${r},${g},${b})`;
}

/** Mise en forme MTEXT et codes AutoCAD retirés. */
const plain = (s: string) => s
  .replace(/\\U\+([0-9A-Fa-f]{4})/g, (_, h: string) => String.fromCharCode(parseInt(h, 16)))
  .replace(/%%c/gi, "Ø").replace(/%%d/gi, "°").replace(/%%p/gi, "±").replace(/%%[uo]/gi, "")
  .replace(/\\S([^;^#/]*)[\^#/]([^;]*);/g, "$1/$2").replace(/\\[ACFHQTWfpc][^;\\]*;/g, "").replace(/\\[LlOoKk]/g, "").replace(/\\~/g, " ").replace(/[{}]/g, "");

function arc(out: number[], cx: number, cy: number, rx: number, ry: number, turn: number, a0: number, a1: number) {
  const n = Math.max(2, Math.ceil(Math.abs(a1 - a0) / (Math.PI / 24))), c = Math.cos(turn), s = Math.sin(turn);
  for (let i = 0; i <= n; i++) {
    const a = a0 + ((a1 - a0) * i) / n, x = rx * Math.cos(a), y = ry * Math.sin(a);
    out.push(cx + x * c - y * s, cy + x * s + y * c);
  }
}

type P = { x: number; y: number; bulge?: number };
function poly(vertices: P[], closed: boolean): number[] {
  const out: number[] = [];
  const n = vertices.length;
  for (let i = 0; i < (closed ? n : n - 1); i++) {
    const a = vertices[i], b = vertices[(i + 1) % n];
    const chord = Math.hypot(b.x - a.x, b.y - a.y);
    if (!a.bulge || chord < 1e-9) { out.push(a.x, a.y); continue; }
    // « bulge » : tangente du quart de l'angle de l'arc.
    const angle = 4 * Math.atan(a.bulge), r = chord / (2 * Math.sin(angle / 2)), h = r * Math.cos(angle / 2);
    const cx = (a.x + b.x) / 2 - (h * (b.y - a.y)) / chord, cy = (a.y + b.y) / 2 + (h * (b.x - a.x)) / chord;
    const from = Math.atan2(a.y - cy, a.x - cx);
    arc(out, cx, cy, Math.abs(r), Math.abs(r), 0, from, from + angle);
  }
  const last = closed ? vertices[0] : vertices[n - 1];
  if (last) out.push(last.x, last.y);
  return out;
}

/** Courbe B-spline (algorithme de De Boor). */
function spline(control: P[], knots: number[], degree: number): number[] {
  const n = control.length - 1;
  if (degree < 1 || knots.length < n + degree + 2) return control.flatMap((p) => [p.x, p.y]);
  const out: number[] = [], [u0, u1] = [knots[degree], knots[n + 1]], steps = Math.min(200, Math.max(8, n * 8));
  for (let i = 0; i <= steps; i++) {
    const u = u0 + ((u1 - u0) * i) / steps;
    let k = degree;
    while (k < n && u >= knots[k + 1]) k++;
    const d = Array.from({ length: degree + 1 }, (_, j) => ({ x: control[j + k - degree].x, y: control[j + k - degree].y }));
    for (let r = 1; r <= degree; r++) for (let j = degree; j >= r; j--) {
      const lo = knots[j + k - degree], span = knots[j + 1 + k - r] - lo, t = span ? (u - lo) / span : 0;
      d[j] = { x: d[j - 1].x * (1 - t) + d[j].x * t, y: d[j - 1].y * (1 - t) + d[j].y * t };
    }
    out.push(d[degree].x, d[degree].y);
  }
  return out;
}

export function flattenDxf(dxf: IDxf): DxfPlan {
  const paths: DxfPath[] = [], texts: DxfText[] = [], used = new Set<string>();
  const table = dxf.tables?.layer?.layers ?? {}, blocks = dxf.blocks ?? {};
  let total = 0, cut = false;

  const walk = (list: IEntity[], m: M, parent: { layer: string; color?: number } | null, depth: number) => {
    for (const raw of list) {
      if (total > MAX_POINTS) { cut = true; return; }
      const e = raw as IEntity & Record<string, never>;
      if (e.visible === false || (depth === 0 && e.inPaperSpace)) continue;
      const layer = parent && (!e.layer || e.layer === "0") ? parent.layer : e.layer || "0", l = table[layer];
      if (l && (l.visible === false || l.frozen)) continue;
      // 0 : couleur du bloc, 256 ou absente : couleur du calque.
      const own = e.colorIndex === 0 ? parent?.color : e.colorIndex === 256 ? undefined : e.color;
      const color = own ?? l?.color;
      const flip = ((e as unknown as { extrusionDirectionZ?: number }).extrusionDirectionZ ?? (e as unknown as { extrusionDirection?: { z: number } }).extrusionDirection?.z ?? 1) < 0;
      const t = flip ? mul(m, [-1, 0, 0, 1, 0, 0]) : m;
      const add = (pts: number[], fill = false) => {
        if (pts.length < 4 || !pts.every(Number.isFinite)) return;
        const points = new Array<number>(pts.length);
        for (let i = 0; i < pts.length; i += 2) [points[i], points[i + 1]] = at(t, pts[i], pts[i + 1]);
        total += points.length / 2;
        used.add(layer);
        paths.push({ layer, color: ink(color), points, ...(fill && { fill }) });
      };
      const write = (p: P | undefined, height: number, angle: number, text: string, align: DxfText["align"], base: DxfText["base"]) => {
        const clean = plain(text).trim();
        if (!p || !clean || !(height > 0)) return;
        const [x, y] = at(t, p.x, p.y), size = Math.hypot(t[2], t[3]);
        if (![x, y, size].every(Number.isFinite)) return;
        used.add(layer);
        texts.push({ layer, color: ink(color), x, y, height: height * size, angle: angle + Math.atan2(t[1], t[0]), text: clean.slice(0, 500), align, base });
      };
      const g = raw as unknown as { vertices: P[]; shape: boolean; center: P; radius: number; startAngle: number; endAngle: number; majorAxisEndPoint: P; axisRatio: number; controlPoints?: P[]; fitPoints?: P[]; knotValues: number[]; degreeOfSplineCurve: number; points: P[]; block: string; name: string; position?: P; xScale?: number; yScale?: number; rotation?: number; columnCount?: number; rowCount?: number; columnSpacing?: number; rowSpacing?: number; startPoint: P; endPoint?: P; textHeight: number; halign?: number; valign?: number; text: string; height: number; attachmentPoint?: number; directionVector?: P; isPolyfaceMesh?: boolean };
      switch (e.type as string) {
        case "LINE": add(g.vertices.flatMap((p) => [p.x, p.y])); break;
        case "LWPOLYLINE":
        case "POLYLINE": if (g.vertices?.length && !g.isPolyfaceMesh) add(poly(g.vertices, !!g.shape)); break;
        case "3DFACE": if (g.vertices?.length) add(poly(g.vertices, true)); break;
        case "SOLID": if (g.points?.length >= 3) add((g.points.length > 3 ? [g.points[0], g.points[1], g.points[3], g.points[2]] : g.points).flatMap((p) => [p.x, p.y]), true); break;
        case "CIRCLE":
        case "ARC": {
          const out: number[] = [], a0 = e.type === "ARC" ? g.startAngle : 0;
          let a1 = e.type === "ARC" ? g.endAngle : 2 * Math.PI;
          if (a1 <= a0) a1 += 2 * Math.PI;
          arc(out, g.center.x, g.center.y, g.radius, g.radius, 0, a0, a1);
          add(out);
          break;
        }
        case "ELLIPSE": {
          const out: number[] = [], r = Math.hypot(g.majorAxisEndPoint.x, g.majorAxisEndPoint.y);
          arc(out, g.center.x, g.center.y, r, r * g.axisRatio, Math.atan2(g.majorAxisEndPoint.y, g.majorAxisEndPoint.x), g.startAngle, g.endAngle <= g.startAngle ? g.endAngle + 2 * Math.PI : g.endAngle);
          add(out);
          break;
        }
        case "SPLINE": add(g.controlPoints?.length ? spline(g.controlPoints, g.knotValues ?? [], g.degreeOfSplineCurve) : (g.fitPoints ?? []).flatMap((p) => [p.x, p.y])); break;
        case "TEXT": {
          const moved = (g.halign || g.valign) && g.endPoint;
          write(moved ? g.endPoint : g.startPoint, g.textHeight, ((g.rotation ?? 0) * Math.PI) / 180, g.text ?? "", g.halign === 1 || g.halign === 4 ? "center" : g.halign === 2 ? "right" : "left", g.valign === 3 ? "top" : g.valign === 2 || g.halign === 4 ? "middle" : "alphabetic");
          break;
        }
        case "MTEXT": {
          const a = (g.attachmentPoint ?? 1) - 1, angle = g.directionVector ? Math.atan2(g.directionVector.y, g.directionVector.x) : ((g.rotation ?? 0) * Math.PI) / 180;
          const lines = (g.text ?? "").split(/\\P|\n/), step = g.height * 1.6, up = [0, (lines.length - 1) / 2, lines.length - 1][Math.floor(a / 3)] ?? 0;
          if (g.position) lines.forEach((line, i) => write({ x: g.position!.x - Math.sin(angle) * (up - i) * step, y: g.position!.y + Math.cos(angle) * (up - i) * step }, g.height, angle, line, (["left", "center", "right"] as const)[a % 3] ?? "left", (["top", "middle", "alphabetic"] as const)[Math.floor(a / 3)] ?? "top"));
          break;
        }
        // Une cote est dessinée dans un bloc à elle, déjà à sa place.
        case "DIMENSION": if (blocks[g.block]?.entities && depth < 8) walk(blocks[g.block].entities, m, { layer, color }, depth + 1); break;
        case "INSERT": {
          const b = blocks[g.name];
          if (!b?.entities || depth >= 8) break;
          const r = ((g.rotation ?? 0) * Math.PI) / 180, [sx, sy] = [g.xScale || 1, g.yScale || 1], [c, s] = [Math.cos(r), Math.sin(r)];
          const cols = Math.min(g.columnCount || 1, 200), rows = Math.min(g.rowCount || 1, 200);
          for (let i = 0; i < cols; i++) for (let j = 0; j < rows; j++) {
            const [dx, dy] = [i * (g.columnSpacing || 0), j * (g.rowSpacing || 0)];
            const place: M = [c * sx, s * sx, -s * sy, c * sy, (g.position?.x ?? 0) + dx * c - dy * s, (g.position?.y ?? 0) + dx * s + dy * c];
            walk(b.entities, mul(mul(t, place), [1, 0, 0, 1, -(b.position?.x ?? 0), -(b.position?.y ?? 0)]), { layer, color }, depth + 1);
          }
          break;
        }
      }
    }
  };
  walk(dxf.entities ?? [], ONE, null, 0);

  const xs: number[] = [], ys: number[] = [];
  for (const p of paths) for (let i = 0; i < p.points.length; i += 2) { xs.push(p.points[i]); ys.push(p.points[i + 1]); }
  for (const t of texts) { xs.push(t.x); ys.push(t.y); }
  const span = (list: number[]): [number, number] => {
    if (!list.length) return [0, 1];
    list.sort((a, b) => a - b);
    // Un trait oublié très loin du plan ne doit pas réduire tout le reste à un point.
    const at = (q: number) => list[Math.round((list.length - 1) * q)], a = at(0.05), b = at(0.95), room = (b - a) * 3;
    const kept = room > 0 ? list.filter((v) => v >= a - room && v <= b + room) : list, [lo, hi] = [kept[0], kept[kept.length - 1]];
    return [lo, hi > lo ? hi : lo + 1];
  };
  const [x0, x1] = span(xs), [y0, y1] = span(ys);
  const said = INSUNITS[Number(dxf.header?.$INSUNITS)], size = Math.max(x1 - x0, y1 - y0);
  return { paths, texts, layers: [...used].sort((a, b) => a.localeCompare(b, "fr")), box: { x0, y0, x1, y1 }, unit: said ?? (size > 2000 ? 0.001 : size > 300 ? 0.01 : 1), unitKnown: !!said, cut };
}
