import { COVERS, drawingTakeoff, type DrawingData, type Roof } from "./drawing";
import type { TakeoffItem } from "./takeoff";
import { roomUses } from "./furniture";
import { levelCount, storeys } from "./levels";

/**
 * Toit en pente posé sur n'importe quel contour à angles droits. Le contour est découpé en corps de bâtiment, chacun reçoit deux ou quatre pans,
 * et seule la partie la plus haute de l'ensemble est gardée : les noues et les croupes en découlent. Mètres, z depuis le haut des murs.
 */
type Rect = { x0: number; y0: number; x1: number; y1: number };
export type P2 = [number, number];
export type P3 = [number, number, number];
/** Pan : hauteur = c + a·x + b·y sur un polygone convexe vu de dessus. */
interface Plane { a: number; b: number; c: number; poly: P2[]; eave: boolean }
export interface RoofShape {
  /** Pans visibles, avec leur repère : `u` le long de l'égout, `v` dans la pente. */
  faces: { points: P3[]; uv: P2[]; area: number }[];
  /** Bords du toit : égout (gouttière) ou rive. */
  edges: { from: P3; to: P3; eave: boolean; /** Hauteur de la rive jusqu'au toit d'à côté, plus bas. */ drop: number; /** Vers l'extérieur. */ out: P2 }[];
  /** Faîtages et arêtiers, à couvrir de tuiles demi-rondes. */
  ridges: [P3, P3][];
  /** Pignons : triangle de mur au-dessus de la façade. */
  gables: { points: P3[]; out: P2 }[];
  /** Parties non couvertes par ce toit. */
  left: Rect[];
}
export const OVER = 0.45;
const EPS = 1e-6;

const clip = (poly: P2[], a: number, b: number, c: number): P2[] => {
  // Garde a·x + b·y + c >= 0.
  const out: P2[] = [];
  poly.forEach((p, i) => {
    const q = poly[(i + 1) % poly.length], dp = a * p[0] + b * p[1] + c, dq = a * q[0] + b * q[1] + c;
    if (dp >= -EPS) out.push(p);
    if ((dp > EPS && dq < -EPS) || (dp < -EPS && dq > EPS)) { const k = dp / (dp - dq); out.push([p[0] + k * (q[0] - p[0]), p[1] + k * (q[1] - p[1])]); }
  });
  return out;
};
const size = (poly: P2[]) => Math.abs(poly.reduce((s, p, i) => { const q = poly[(i + 1) % poly.length]; return s + p[0] * q[1] - q[0] * p[1]; }, 0)) / 2;
const rectPoly = (r: Rect): P2[] => [[r.x0, r.y0], [r.x1, r.y0], [r.x1, r.y1], [r.x0, r.y1]];
/** Polygone privé d'un autre, tous deux convexes : morceaux convexes. */
function minus(poly: P2[], cut: P2[]): P2[][] {
  const out: P2[][] = [], turn = Math.sign(cut.reduce((s, p, i) => { const q = cut[(i + 1) % cut.length]; return s + p[0] * q[1] - q[0] * p[1]; }, 0)) || 1;
  let rest = poly;
  cut.forEach((p, i) => {
    if (rest.length < 3) return;
    // Demi-plan intérieur de ce côté.
    const q = cut[(i + 1) % cut.length], a = -(q[1] - p[1]) * turn, b = (q[0] - p[0]) * turn, c = -(a * p[0] + b * p[1]), l = Math.hypot(a, b) || 1;
    const outside = clip(rest, -a / l, -b / l, -c / l);
    if (outside.length > 2 && size(outside) > 1e-5) out.push(outside);
    rest = clip(rest, a / l, b / l, c / l);
  });
  return size(poly) - out.reduce((s, o) => s + size(o), 0) > 1e-5 ? out : [poly];
}

/** Partie couverte de chaque niveau qui voit le ciel : tout le dernier niveau, et ce qui dépasse sous les autres. Blocs sans chevauchement. */
export function openSky(d: DrawingData): Rect[][] {
  const all = storeys(d).map((s) => s.data.rooms.map((r) => ({ open: roomUses(r.name).includes("outside"), x0: r.x - d.wall, y0: r.y - d.wall, x1: r.x + r.w + d.wall, y1: r.y + r.d + d.wall })));
  return all.map((own, k) => cells(own.filter((r) => !r.open), all.slice(k + 1).flat()));
}
const sorted = (v: number[]) => [...v].sort((a, b) => a - b).filter((x, i, l) => !i || x - l[i - 1] > 0.001);
/** Réunion de `add` privée de `sub`, en blocs. */
export function cells(add: Rect[], sub: Rect[]): Rect[] {
  const xs = sorted([...add, ...sub].flatMap((r) => [r.x0, r.x1])), ys = sorted([...add, ...sub].flatMap((r) => [r.y0, r.y1])), out: Rect[] = [];
  const has = (l: Rect[], x: number, y: number) => l.some((r) => x > r.x0 && x < r.x1 && y > r.y0 && y < r.y1);
  for (let j = 0; j + 1 < ys.length; j++) {
    const row: Rect[] = [];
    for (let i = 0; i + 1 < xs.length; i++) {
      const x = (xs[i] + xs[i + 1]) / 2, y = (ys[j] + ys[j + 1]) / 2;
      if (!has(add, x, y) || has(sub, x, y)) continue;
      const last = row.at(-1);
      if (last && Math.abs(last.x1 - xs[i]) < 0.002) last.x1 = xs[i + 1];
      else row.push({ x0: xs[i], x1: xs[i + 1], y0: ys[j], y1: ys[j + 1] });
    }
    for (const r of row) {
      const up = out.find((o) => Math.abs(o.x0 - r.x0) < 0.002 && Math.abs(o.x1 - r.x1) < 0.002 && Math.abs(o.y1 - r.y0) < 0.002);
      if (up) up.y1 = r.y1;
      else out.push(r);
    }
  }
  return out;
}

interface Body { r: Rect; axis: "x" | "y"; /** Bout pris dans un corps plus grand : ni débord ni pignon. */ joined: [boolean, boolean] }
/** Corps de bâtiment d'un contour, du plus large au plus étroit. Un corps secondaire s'arrête dans la pente du principal. */
function bodies(blocks: Rect[], along?: Roof["along"]): { list: Body[]; left: Rect[] } {
  const xs = sorted(blocks.flatMap((r) => [r.x0, r.x1])), ys = sorted(blocks.flatMap((r) => [r.y0, r.y1]));
  const full = (r: Rect) => cells([r], blocks).every((c) => Math.min(c.x1 - c.x0, c.y1 - c.y0) < 0.01);
  const all: Rect[] = [];
  for (let i = 0; i < xs.length; i++) for (let k = i + 1; k < xs.length; k++) for (let j = 0; j < ys.length; j++) for (let l = ys.length - 1; l > j; l--) {
    const r = { x0: xs[i], x1: xs[k], y0: ys[j], y1: ys[l] };
    if (all.some((o) => o.x0 <= r.x0 && o.x1 >= r.x1 && o.y0 <= r.y0 && o.y1 >= r.y1)) break;
    if (full(r)) { all.push(r); break; }
  }
  const big = all.filter((r) => !all.some((o) => o !== r && o.x0 <= r.x0 && o.x1 >= r.x1 && o.y0 <= r.y0 && o.y1 >= r.y1));
  const short = (r: Rect) => Math.min(r.x1 - r.x0, r.y1 - r.y0), area = (r: Rect) => (r.x1 - r.x0) * (r.y1 - r.y0);
  big.sort((a, b) => short(b) - short(a) || area(b) - area(a));
  const list: Body[] = [], used: Rect[] = [];
  for (const r of big) {
    const fresh = cells([r], used);
    if (fresh.reduce((s, c) => s + area(c), 0) < 1.5) continue;
    const n = { x0: Math.min(...fresh.map((c) => c.x0)), x1: Math.max(...fresh.map((c) => c.x1)), y0: Math.min(...fresh.map((c) => c.y0)), y1: Math.max(...fresh.map((c) => c.y1)) };
    const [w, e, s, t] = [n.x0 - r.x0 > 0.01, r.x1 - n.x1 > 0.01, n.y0 - r.y0 > 0.01, r.y1 - n.y1 > 0.01];
    const axis = (w || e) !== (s || t) ? (w || e ? "x" : "y") : !list.length && along ? along : n.x1 - n.x0 >= n.y1 - n.y0 ? "x" : "y";
    const joined: [boolean, boolean] = axis === "x" ? [w, e] : [s, t], half = (axis === "x" ? n.y1 - n.y0 : n.x1 - n.x0) / 2;
    // Prolongé dans la pente du corps principal, sauf contre un pignon.
    const host = used.length ? list.find((b) => (axis === "x" ? Math.abs(b.r.x1 - n.x0) < 0.02 || Math.abs(b.r.x0 - n.x1) < 0.02 : Math.abs(b.r.y1 - n.y0) < 0.02 || Math.abs(b.r.y0 - n.y1) < 0.02)) : null, reach = host && host.axis === axis ? 0 : half + 0.02;
    list.push({ r: axis === "x" ? { ...n, x0: n.x0 - (joined[0] ? reach : 0), x1: n.x1 + (joined[1] ? reach : 0) } : { ...n, y0: n.y0 - (joined[0] ? reach : 0), y1: n.y1 + (joined[1] ? reach : 0) }, axis, joined });
    used.push(r);
  }
  return { list, left: cells(blocks, used).filter((c) => Math.min(c.x1 - c.x0, c.y1 - c.y0) > 0.02) };
}

/** Toit posé sur des blocs dont le haut est à z = 0. `heel` : hauteur du dessus du toit à l'aplomb du mur. */
export function shapeRoof(blocks: Rect[], roof: Roof, heel: number): RoofShape {
  const { list, left } = bodies(blocks, roof.along), t = Math.tan((roof.pitch * Math.PI) / 180), k = Math.hypot(1, t);
  const planes: (Plane & { body: number; out: P2 })[] = [], ridges: [P3, P3][] = [], gables: RoofShape["gables"] = [];
  list.forEach(({ r, axis, joined }, body) => {
    // Repère du corps : s le long du faîtage, q en travers.
    const [s0, s1, q0, q1] = axis === "x" ? [r.x0, r.x1, r.y0, r.y1] : [r.y0, r.y1, r.x0, r.x1], mid = (q0 + q1) / 2, half = (q1 - q0) / 2, top = heel + half * t;
    const at = (s: number, q: number): P2 => (axis === "x" ? [s, q] : [q, s]), hip = roof.kind === "hip";
    const [e0, e1] = [s0 - (joined[0] ? 0 : OVER), s1 + (joined[1] ? 0 : OVER)], [h0, h1] = [hip && !joined[0], hip && !joined[1]];
    // Bout en croupe : le faîtage recule d'une demi-largeur. Corps presque carré : les croupes se rejoignent.
    const a = h0 ? Math.min(s0 + half, (s0 + s1) / 2) : e0, b = h1 ? Math.max(s1 - half, (s0 + s1) / 2) : e1;
    const plane = (poly: P2[], out: P2, ref: P2) => {
      // Hauteur `heel` au droit du mur `ref`, qui baisse vers `out`.
      planes.push({ a: -out[0] * t, b: -out[1] * t, c: heel + t * (out[0] * ref[0] + out[1] * ref[1]), poly, eave: true, body, out });
    };
    const lo = q0 - OVER, hi = q1 + OVER, dir = (s: number, q: number): P2 => (axis === "x" ? [s, q] : [q, s]);
    const region = (test: (s: number, q: number) => [number, number, number][]) => {
      let p = rectPoly(axis === "x" ? { x0: e0, x1: e1, y0: lo, y1: hi } : { x0: lo, x1: hi, y0: e0, y1: e1 });
      for (const [cs, cq, c] of test(0, 0)) p = axis === "x" ? clip(p, cs, cq, c) : clip(p, cq, cs, c);
      return p;
    };
    // Distance à chaque bord : un pan gagne là où son bord est le plus proche.
    const D = { lo: [0, 1, -q0], hi: [0, -1, q1], h0: [1, 0, -s0], h1: [-1, 0, s1] } as const, on = (["lo", "hi", ...(h0 ? ["h0" as const] : []), ...(h1 ? ["h1" as const] : [])] as const);
    for (const me of on) {
      const p = region(() => on.filter((o) => o !== me).map((o): [number, number, number] => [D[o][0] - D[me][0], D[o][1] - D[me][1], D[o][2] - D[me][2]]));
      if (p.length < 3 || size(p) < 1e-4) continue;
      if (me === "lo") plane(p, dir(0, -1), at(0, q0));
      else if (me === "hi") plane(p, dir(0, 1), at(0, q1));
      else if (me === "h0") plane(p, dir(-1, 0), at(s0, 0));
      else plane(p, dir(1, 0), at(s1, 0));
    }
    const peak = (s: number): P3 => [...at(s, mid), Math.min(top, heel + t * Math.min(h0 ? s - s0 : Infinity, h1 ? s1 - s : Infinity, half))] as P3;
    if (b - a > 0.02) ridges.push([peak(a), peak(b)]);
    for (const [on, s, dirS, from] of [[h0, s0, -1, a], [h1, s1, 1, b]] as const) if (on) for (const [q, dirQ] of [[q0, -1], [q1, 1]] as const) ridges.push([[...at(s + dirS * OVER, q + dirQ * OVER), heel - t * OVER] as P3, [...at(from, q + (-dirQ) * Math.abs(from - s)), heel + t * Math.abs(from - s)] as P3]);
    if (!hip) for (const [skip, s, o] of [[joined[0], s0, -1], [joined[1], s1, 1]] as const) if (!skip) gables.push({ points: [[...at(s, q0), 0] as P3, [...at(s, q1), 0] as P3, [...at(s, q1), heel] as P3, [...at(s, mid), top] as P3, [...at(s, q0), heel] as P3], out: dir(o, 0) });
  });

  const z = (p: Plane, x: number, y: number) => p.c + p.a * x + p.b * y;
  const within = (poly: P2[], x: number, y: number, slack = 1e-4) => {
    let left = false, right = false;
    poly.forEach((p, i) => { const q = poly[(i + 1) % poly.length], s = ((q[0] - p[0]) * (y - p[1]) - (q[1] - p[1]) * (x - p[0])) / (Math.hypot(q[0] - p[0], q[1] - p[1]) || 1); if (s > slack) left = true; else if (s < -slack) right = true; });
    return !(left && right);
  };
  /** Hauteur du toit au-dessus d'un point, ou -Infinity. */
  const height = (x: number, y: number) => planes.reduce((m, p) => (within(p.poly, x, y) ? Math.max(m, z(p, x, y)) : m), -Infinity);

  const faces: RoofShape["faces"] = [], edges: RoofShape["edges"] = [];
  planes.forEach((p, i) => {
    let parts = [p.poly];
    planes.forEach((o, j) => {
      if (o.body === p.body) return;
      const same = Math.abs(o.a - p.a) + Math.abs(o.b - p.b) + Math.abs(o.c - p.c) < 1e-4;
      if (same && j > i) return;
      // Zone où l'autre pan passe au-dessus.
      const over = same ? o.poly : clip(o.poly, o.a - p.a, o.b - p.b, o.c - p.c);
      if (over.length > 2 && size(over) > 1e-4) parts = parts.flatMap((q) => minus(q, over));
    });
    for (const poly of parts) {
      if (poly.length < 3 || size(poly) < 1e-4) continue;
      faces.push({ points: poly.map(([x, y]) => [x, y, z(p, x, y)]), uv: poly.map(([x, y]) => [x * -p.out[1] + y * p.out[0], (-x * p.out[0] - y * p.out[1]) * k]), area: size(poly) * k });
      poly.forEach((q, n) => {
        const r = poly[(n + 1) % poly.length], l = Math.hypot(r[0] - q[0], r[1] - q[1]);
        if (l < 0.01) return;
        const [mx, my] = [(q[0] + r[0]) / 2, (q[1] + r[1]) / 2];
        let [nx, ny] = [(r[1] - q[1]) / l, -(r[0] - q[0]) / l];
        if (within(poly, mx + nx * 0.02, my + ny * 0.02, 1e-3)) [nx, ny] = [-nx, -ny];
        const drop = z(p, mx + nx * 0.02, my + ny * 0.02) - height(mx + nx * 0.02, my + ny * 0.02);
        if (drop > 0.06) edges.push({ from: [...q, z(p, ...q)], to: [...r, z(p, ...r)], eave: Math.abs(nx * p.out[0] + ny * p.out[1]) > 0.99, drop, out: [nx, ny] });
      });
    }
  });
  // Un faîtage passé sous un autre pan ne se voit pas.
  const seen: [P3, P3][] = ridges.flatMap(([a, b]) => {
    const l = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]), n = Math.max(2, Math.ceil(l / 0.1)), at = (i: number): P3 => [0, 1, 2].map((c) => a[c] + ((b[c] - a[c]) * i) / n) as P3, out: [P3, P3][] = [];
    let from = -1;
    for (let i = 0; i <= n; i++) {
      const p = at(i), ok = height(p[0], p[1]) <= p[2] + 0.02;
      if (ok && from < 0) from = i;
      if ((!ok || i === n) && from >= 0) { const end = ok ? i : i - 1; if (end > from) out.push([at(from), at(end)]); from = -1; }
    }
    return out;
  });
  return { faces, edges, ridges: seen, gables, left };
}

/** Épaisseur du toit, tuiles comprises, mesurée à la verticale. */
export const thickness = (roof: Roof) => 0.2 / Math.cos((roof.pitch * Math.PI) / 180);
/** Toit du dernier niveau, et parties plus basses laissées en toit plat. */
export function houseRoof(d: DrawingData): { shape: RoofShape; heel: number } | null {
  const top = openSky(d).at(-1)!;
  if (!d.roof || !top.length) return null;
  const heel = thickness(d.roof);
  return { shape: shapeRoof(top, d.roof, heel), heel };
}
/** Surface des pans et longueurs, débords compris. */
export function roofQuantities(d: DrawingData): { area: number; ridge: number; gutter: number; verge: number } | null {
  const r = houseRoof(d);
  if (!r) return null;
  const len = ([a, b]: [P3, P3]) => Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]), sum = (l: number[]) => Math.round(l.reduce((s, v) => s + v, 0) * 100) / 100, { shape } = r;
  return { area: sum(shape.faces.map((f) => f.area)), ridge: sum(shape.ridges.map(len)), gutter: sum(shape.edges.filter((e) => e.eave).map((e) => len([e.from, e.to]))), verge: sum(shape.edges.filter((e) => !e.eave).map((e) => len([e.from, e.to]))) };
}

/** Métré de toute la maison : sols et murs niveau par niveau, ouvertures et équipements additionnés, toit en pente. */
export function houseTakeoff(d: DrawingData): TakeoffItem[] {
  const many = levelCount(d) > 1, out: TakeoffItem[] = [];
  for (const s of storeys(d)) for (const i of drawingTakeoff(s.data)) {
    const same = i.kind === "count" ? out.find((o) => o.kind === "count" && o.label === i.label && o.unit === i.unit) : null;
    if (same) same.values = { quantity: Math.round((same.values.quantity + i.values.quantity) * 100) / 100 };
    else out.push({ ...i, label: many && i.kind !== "count" ? `${i.label} (${s.name})`.slice(0, 200) : i.label });
  }
  const roof = d.roof && roofQuantities(d);
  if (roof) for (const [label, quantity, unit] of [[`Couverture ${COVERS[d.roof!.cover].toLowerCase()}`, roof.area, "m²"], ["Faîtage et arêtiers", roof.ridge, "ml"], ["Gouttières", roof.gutter, "ml"], ["Rives", roof.verge, "ml"]] as const) {
    if (quantity > 0) out.push({ id: "", kind: "count", label, values: { quantity }, unit, check: `Calculé d'après la pente de ${d.roof!.pitch}° et un débord de ${Math.round(OVER * 100)} cm : confirmez avec le plan de charpente` });
  }
  return out.map((i, n) => ({ ...i, id: `dessin-${n + 1}` }));
}
