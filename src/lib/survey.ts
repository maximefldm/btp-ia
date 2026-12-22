/** Mesures sur un relevé de drone : distances, surfaces, cubatures, et lecture des nuages de points LAS. */
export type Pt = { x: number; y: number };

/** Longueur d'un tracé en mètres. `sx` et `sy` : mètres par pixel. */
export const pathLength = (pts: Pt[], sx: number, sy: number, closed = false) =>
  pts.reduce((s, p, i) => {
    const q = i ? pts[i - 1] : closed && pts.length > 2 ? pts[pts.length - 1] : p;
    return s + Math.hypot((p.x - q.x) * sx, (p.y - q.y) * sy);
  }, 0);
export const polygonArea = (pts: Pt[], sx: number, sy: number) => Math.abs(pts.reduce((s, p, i) => s + p.x * pts[(i + 1) % pts.length].y - pts[(i + 1) % pts.length].x * p.y, 0) / 2) * sx * sy;
export function selfCrossing(pts: Pt[]) {
  const side = (a: Pt, b: Pt, c: Pt) => Math.sign((b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x));
  const n = pts.length;
  for (let i = 0; i < n; i++) for (let j = i + 2; j < n; j++) {
    if (i === 0 && j === n - 1) continue;
    const [a, b, c, d] = [pts[i], pts[i + 1], pts[j], pts[(j + 1) % n]];
    if (side(a, b, c) * side(a, b, d) < 0 && side(c, d, a) * side(c, d, b) < 0) return true;
  }
  return false;
}

export interface Grid { width: number; height: number; z: ArrayLike<number>; valid: (v: number) => boolean }
export const elevationAt = (g: Grid, p: Pt) => {
  const v = g.z[Math.min(g.height - 1, Math.max(0, Math.floor(p.y))) * g.width + Math.min(g.width - 1, Math.max(0, Math.floor(p.x)))];
  return g.valid(v) ? v : null;
};

/** Plan z = a·x + b·y + c au plus près des points (moindres carrés). null si les points sont alignés. */
function fitPlane(pts: { x: number; y: number; z: number }[]) {
  const n = pts.length;
  const mx = pts.reduce((s, p) => s + p.x, 0) / n, my = pts.reduce((s, p) => s + p.y, 0) / n, mz = pts.reduce((s, p) => s + p.z, 0) / n;
  let xx = 0, yy = 0, xy = 0, xz = 0, yz = 0;
  for (const p of pts) {
    const [x, y, z] = [p.x - mx, p.y - my, p.z - mz];
    xx += x * x; yy += y * y; xy += x * y; xz += x * z; yz += y * z;
  }
  const det = xx * yy - xy * xy;
  if (Math.abs(det) < 1e-9 * Math.max(xx * yy, 1e-9)) return null;
  const a = (xz * yy - yz * xy) / det, b = (yz * xx - xz * xy) / det;
  return { a, b, c: mz - a * mx - b * my };
}

/**
 * Cubature dans un contour : volume au-dessus de la base (déblai, tas) et au-dessous (remblai, trou).
 * Base : terrain naturel estimé d'après l'altitude du contour, ou niveau imposé.
 */
export function cubature(g: Grid, pts: Pt[], sx: number, sy: number, level?: number) {
  let base: (x: number, y: number) => number;
  if (level != null) base = () => level;
  else {
    const rim: { x: number; y: number; z: number }[] = [];
    pts.forEach((p, i) => {
      const q = pts[(i + 1) % pts.length];
      const steps = Math.max(1, Math.ceil(Math.hypot(q.x - p.x, q.y - p.y)));
      for (let k = 0; k < steps; k++) {
        const at = { x: p.x + ((q.x - p.x) * k) / steps, y: p.y + ((q.y - p.y) * k) / steps };
        const z = elevationAt(g, at);
        if (z != null) rim.push({ ...at, z });
      }
    });
    const plane = rim.length >= 3 ? fitPlane(rim) : null;
    if (!plane) return null;
    base = (x, y) => plane.a * x + plane.b * y + plane.c;
  }
  let above = 0, below = 0, cells = 0, empty = 0;
  const y0 = Math.max(0, Math.floor(Math.min(...pts.map((p) => p.y)))), y1 = Math.min(g.height - 1, Math.ceil(Math.max(...pts.map((p) => p.y))));
  for (let y = y0; y <= y1; y++) {
    const cy = y + 0.5;
    const cuts = pts.flatMap((p, i) => {
      const q = pts[(i + 1) % pts.length];
      return p.y > cy !== q.y > cy ? [p.x + ((cy - p.y) * (q.x - p.x)) / (q.y - p.y)] : [];
    }).sort((a, b) => a - b);
    for (let k = 0; k + 1 < cuts.length; k += 2) for (let x = Math.max(0, Math.ceil(cuts[k] - 0.5)); x <= Math.min(g.width - 1, Math.floor(cuts[k + 1] - 0.5)); x++) {
      const z = g.z[y * g.width + x];
      if (!g.valid(z)) { empty++; continue; }
      const h = z - base(x + 0.5, cy);
      if (h > 0) above += h; else below -= h;
      cells++;
    }
  }
  if (!cells) return null;
  return { above: above * sx * sy, below: below * sx * sy, missing: empty / (cells + empty) };
}

// ---------- Nuages de points ----------

export interface LasHeader { format: number; recordLength: number; count: number; dataOffset: number; compressed: boolean; scale: number[]; offset: number[]; min: number[]; max: number[] }
export function lasHeader(buf: ArrayBuffer): LasHeader {
  const v = new DataView(buf);
  if (buf.byteLength < 227 || v.getUint32(0) !== 0x4c415346) throw new Error("LAS invalide");
  const f = (o: number) => v.getFloat64(o, true);
  const minor = v.getUint8(25);
  const legacy = v.getUint32(107, true);
  const raw = v.getUint8(104);
  return {
    format: raw & 0x3f,
    compressed: (raw & 0x80) !== 0,
    recordLength: v.getUint16(105, true),
    count: minor >= 4 && buf.byteLength >= 375 ? Number(v.getBigUint64(247, true)) || legacy : legacy,
    dataOffset: v.getUint32(96, true),
    scale: [f(131), f(139), f(147)],
    offset: [f(155), f(163), f(171)],
    max: [f(179), f(195), f(211)],
    min: [f(187), f(203), f(219)],
  };
}
const RGB_AT: Record<number, number> = { 2: 20, 3: 28, 5: 28, 7: 30, 8: 30, 10: 30 };

/** Points centrés, axe vertical en Y (convention 3D). Au-delà de `max` points, un sur N est gardé. */
export function readLas(h: LasHeader, record: (i: number) => { view: DataView; at: number }, max = 2_000_000) {
  const step = Math.max(1, Math.ceil(h.count / max));
  const n = Math.floor((h.count - 1) / step) + 1;
  const center = [0, 1, 2].map((k) => (h.min[k] + h.max[k]) / 2);
  const position = new Float32Array(n * 3), color = new Float32Array(n * 3);
  const rgb = RGB_AT[h.format];
  let top = 0, colored = false;
  // Le décodeur LAZ lit dans l'ordre : tous les points sont parcourus, seuls certains sont gardés.
  for (let i = 0, o = 0; i < h.count; i++) {
    if (i % step && !h.compressed) continue;
    const { view, at } = record(i);
    if (i % step) continue;
    const c = [0, 1, 2].map((k) => view.getInt32(at + k * 4, true) * h.scale[k] + h.offset[k] - center[k]);
    position[o] = c[0]; position[o + 1] = c[2]; position[o + 2] = -c[1];
    if (rgb) for (let k = 0; k < 3; k++) {
      const v = view.getUint16(at + rgb + k * 2, true);
      color[o + k] = v;
      if (v > top) top = v;
      if (v) colored = true;
    }
    o += 3;
  }
  // Couleurs sur 16 bits d'après la norme, mais beaucoup de logiciels écrivent sur 8 bits.
  const div = top > 255 ? 65535 : 255;
  const span = Math.max(h.max[2] - h.min[2], 0.01);
  for (let o = 0; o < color.length; o += 3) {
    if (colored) for (let k = 0; k < 3; k++) color[o + k] = (color[o + k] / div) ** 2.2;
    else color.set(ramp((position[o + 1] + span / 2) / span).map((c) => (c / 255) ** 2.2), o);
  }
  return { position, color, colored, kept: n };
}

/** Bas en bleu, haut en rouge brun. */
export function ramp(t: number): [number, number, number] {
  const stops: [number, number, number][] = [[38, 84, 124], [77, 150, 134], [226, 201, 122], [196, 120, 68], [130, 52, 38]];
  const p = Math.min(Math.max(t, 0), 1) * (stops.length - 1), i = Math.min(Math.floor(p), stops.length - 2), k = p - i;
  return stops[i].map((v, c) => Math.round(v + (stops[i + 1][c] - v) * k)) as [number, number, number];
}
