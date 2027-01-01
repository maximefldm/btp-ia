import type * as T from "three";
import type { Matter, Pile } from "./furniture-3d";
import type { Well } from "@/lib/drawing";
import { turn, type Item } from "@/lib/furniture";

type P3 = [number, number, number];
/** Hauteur de marche visée : 17,5 cm, confortable et courante en maison. */
const RISER = 0.175;

/** Marches d'un escalier, dans son repère : emprise et dessus de chaque marche. `flight` : volée, 0 pour le palier du demi-tour. */
export function treads(i: Pick<Item, "kind" | "w" | "d">, rise: number): { x0: number; x1: number; y0: number; y1: number; z: number; flight: 0 | 1 | 2 }[] {
  const n = Math.max(3, Math.round(rise / RISER)), h = rise / n, L = -i.w / 2, T = -i.d / 2;
  if (i.kind === "stairs") return Array.from({ length: n - 1 }, (_, k) => ({ x0: L + (k * i.w) / (n - 1), x1: L + ((k + 1) * i.w) / (n - 1), y0: T, y1: -T, z: (k + 1) * h, flight: 1 as const }));
  const a = Math.ceil(n / 2), b = n - a, land = Math.min(i.w / 2, i.d - 1), run = i.d - land, gap = 0.05;
  return [
    ...Array.from({ length: a - 1 }, (_, k) => ({ x0: L, x1: -gap, y0: -T - ((k + 1) * run) / (a - 1), y1: -T - (k * run) / (a - 1), z: (k + 1) * h, flight: 1 as const })),
    { x0: L, x1: -L, y0: T, y1: T + land, z: a * h, flight: 0 as const },
    ...Array.from({ length: b - 1 }, (_, k) => ({ x0: gap, x1: -L, y0: T + land + (k * run) / (b - 1), y1: T + land + ((k + 1) * run) / (b - 1), z: (a + k + 1) * h, flight: 2 as const })),
  ];
}

/** Barre ou limon entre deux points : `w` d'épaisseur, `h` de hauteur ; ronde si `h` est absent. */
function bar(p: Pile, m: Matter, a: P3, b: P3, w: number, h?: number) {
  const { three } = p, from = new three.Vector3(a[0], a[2], a[1]), to = new three.Vector3(b[0], b[2], b[1]), dir = to.clone().sub(from), l = dir.length();
  if (l < 0.01) return;
  dir.divideScalar(l);
  const side = new three.Vector3(-dir.z, 0, dir.x);
  if (side.lengthSq() < 1e-6) side.set(0, 0, 1);
  side.normalize();
  const g: T.BufferGeometry = h == null ? new three.CylinderGeometry(w / 2, w / 2, l, 12).rotateZ(-Math.PI / 2) : new three.BoxGeometry(l, h, w);
  g.applyMatrix4(new three.Matrix4().makeBasis(dir, new three.Vector3().crossVectors(side, dir), side).setPosition(from.add(to).multiplyScalar(0.5)));
  p.add(m, g);
}
/** Garde-corps le long d'une ligne : main courante en chêne, barreaux noirs à moins de 11 cm. */
function guard(p: Pile, a: P3, b: P3, high = 1) {
  const up = (q: P3, z: number): P3 => [q[0], q[1], q[2] + z], l = Math.hypot(b[0] - a[0], b[1] - a[1]), n = Math.max(1, Math.ceil(l / 0.11));
  bar(p, "oak", up(a, high), up(b, high), 0.045, 0.04);
  bar(p, "black", up(a, 0.08), up(b, 0.08), 0.014, 0.02);
  for (let k = 0; k <= n; k++) {
    const q = a.map((v, c) => v + ((b[c] - v) * k) / n) as P3, post = k === 0 || k === n;
    bar(p, "black", up(q, post ? 0 : 0.08), up(q, high - 0.02), post ? 0.032 : 0.012, post ? 0.032 : undefined);
  }
}

/** Escalier à limons métalliques et marches en chêne. `open` : côtés sans mur (gauche, droite, dans le repère de l'escalier). */
export function stairs3d(p: Pile, i: Item, rise: number, open: { back: boolean; front: boolean; left: boolean; right: boolean }) {
  const steps = treads(i, rise), t = 0.045, h = steps[0].z;
  for (const s of steps) p.box("oak", (s.x0 + s.x1) / 2, (s.y0 + s.y1) / 2, s.z - t, s.x1 - s.x0 + (i.kind === "stairs" ? 0.03 : 0) - 0.004, s.y1 - s.y0 + (i.kind === "stairs2" && s.flight ? 0.03 : 0) - 0.004, t, 0.004);
  const L = -i.w / 2, R = i.w / 2, B = -i.d / 2, F = i.d / 2, thick = 0.014, tall = 0.24;
  /** Limon : suit la pente, juste sous le dessus des marches. */
  const string = (a: P3, b: P3) => bar(p, "black", [a[0], a[1], a[2] - 0.1], [b[0], b[1], b[2] - 0.1], thick, tall);
  if (i.kind === "stairs") {
    for (const y of [B + thick, F - thick]) string([L + 0.06, y, h * 0.6], [R - 0.01, y, rise - h * 0.5]);
    for (const [on, y] of [[open.back, B + 0.03], [open.front, F - 0.03]] as const) if (on) guard(p, [L + 0.05, y, h], [R - 0.05, y, rise], 0.92);
    return;
  }
  const mid = steps.find((s) => !s.flight)!, last = steps.at(-1)!;
  for (const x of [L + thick, -0.05 - thick]) string([x, F - 0.05, h * 0.6], [x, mid.y1, mid.z]);
  for (const x of [0.05 + thick, R - thick]) string([x, mid.y1, mid.z + h * 0.4], [x, F - 0.01, rise - h * 0.5]);
  for (const [a, b] of [[[L, mid.y1 - thick, mid.z], [R, mid.y1 - thick, mid.z]], [[L, B + thick, mid.z], [R, B + thick, mid.z]], [[L + thick, B, mid.z], [L + thick, mid.y1, mid.z]], [[R - thick, B, mid.z], [R - thick, mid.y1, mid.z]]] as [P3, P3][]) bar(p, "black", [a[0], a[1], a[2] - t - 0.06], [b[0], b[1], b[2] - t - 0.06], thick, 0.12);
  guard(p, [-0.07, F - 0.06, h], [-0.07, mid.y1, mid.z], 0.92);
  guard(p, [0.07, mid.y1, mid.z], [0.07, last.y1 - 0.05, rise], 0.92);
  if (open.left) { guard(p, [L + 0.03, F - 0.06, h], [L + 0.03, mid.y1, mid.z], 0.92); guard(p, [L + 0.03, mid.y1, mid.z], [L + 0.03, B + 0.03, mid.z], 0.92); }
  if (open.back) guard(p, [L + 0.03, B + 0.03, mid.z], [R - 0.03, B + 0.03, mid.z], 0.92);
  if (open.right) { guard(p, [R - 0.03, B + 0.03, mid.z], [R - 0.03, mid.y1, mid.z], 0.92); guard(p, [R - 0.03, mid.y1, mid.z], [R - 0.03, last.y1 - 0.05, rise], 0.92); }
}

/** Bords d'un vide à protéger : ni contre un mur, ni là où l'on arrive, ni devant le départ d'un autre escalier (`starts`). Rend chaque garde-corps posé, pour arrêter la personne. */
export function wellGuards(p: Pile, w: Well, wall: (x: number, y: number) => boolean, starts: { x0: number; x1: number; y0: number; y1: number }[] = []): { x0: number; x1: number; y0: number; y1: number }[] {
  const out: { x0: number; x1: number; y0: number; y1: number }[] = [], e = 0.04;
  for (const side of ["n", "s", "w", "e"] as const) {
    const flat = side === "n" || side === "s", [a0, a1] = flat ? [w.x0, w.x1] : [w.y0, w.y1], line = side === "n" ? w.y0 - e : side === "s" ? w.y1 + e : side === "w" ? w.x0 - e : w.x1 + e, beyond = side === "n" || side === "w" ? -0.1 : 0.1;
    if ([0.2, 0.5, 0.8].every((k) => { const u = a0 + (a1 - a0) * k; return flat ? wall(u, line + beyond) : wall(line + beyond, u); })) continue;
    let parts: [number, number][] = side === w.open.side ? [[a0 - e, w.open.a0], [w.open.a1, a1 + e]] : [[a0 - e, a1 + e]];
    for (const s of starts) {
      const [u0, u1, v0, v1] = flat ? [s.x0, s.x1, s.y0, s.y1] : [s.y0, s.y1, s.x0, s.x1];
      if (v0 - 0.1 < line && v1 + 0.1 > line) parts = parts.flatMap(([p, q]): [number, number][] => (u1 <= p || u0 >= q ? [[p, q]] : [[p, u0], [u1, q]]));
    }
    for (const [u0, u1] of parts) {
      if (u1 - u0 < 0.12) continue;
      p.at(0, 0, 0, 0);
      guard(p, flat ? [u0, line, 0] : [line, u0, 0], flat ? [u1, line, 0] : [line, u1, 0]);
      out.push(flat ? { x0: u0, x1: u1, y0: line - 0.02, y1: line + 0.02 } : { x0: line - 0.02, x1: line + 0.02, y0: u0, y1: u1 });
    }
  }
  return out;
}

/** Volumes qui portent la personne : chaque marche, pleine jusqu'au sol pour qu'on ne passe pas dessous, sauf si un autre escalier descend dessous (`over`). */
export function stairSolids(i: Item, room: { x: number; y: number }, rise: number, over = false) {
  return treads(i, rise).map((s) => {
    const [ax, ay] = turn(i, s.x0, s.y0), [bx, by] = turn(i, s.x1, s.y1);
    return { x0: room.x + Math.min(ax, bx), x1: room.x + Math.max(ax, bx), y0: room.y + Math.min(ay, by), y1: room.y + Math.max(ay, by), z0: over ? s.z - 0.2 : 0, z1: s.z };
  });
}
