import type * as T from "three";
import { Pile, type Matter } from "./furniture-3d";
import type { CoverKind, DrawingData } from "@/lib/drawing";
import { houseRoof, type P3 } from "@/lib/roof";
import { storeys } from "@/lib/levels";

/** Matière de chaque couverture : nommée comme sur le serveur d'images (render/scene.py). */
export const COVER: Record<CoverKind, Matter> = { clay: "clay", slate: "slate", dark: "dark" };

/** Toit en pente du dernier niveau : tuiles, sous-face en bois, rives, gouttières, faîtières et pignons. Null si le toit est plat. */
export function roof3d(three: typeof T, d: DrawingData, record = false): Pile | null {
  const made = houseRoof(d);
  if (!made || !d.roof) return null;
  const { shape, heel } = made, top = storeys(d).at(-1)!, p = new Pile(three, undefined, record), tile = COVER[d.roof.cover];
  p.lift = top.z + top.data.height;
  p.at(0, 0, 0, 0);
  /** Polygone convexe. `out` : direction que doit regarder la face. */
  const face = (m: Matter, pts: P3[], out: P3, uv?: [number, number][]) => {
    const v = pts.map(([x, y, z]) => new three.Vector3(x, z, y)), n = new three.Vector3();
    for (let i = 1; i + 1 < v.length && n.lengthSq() < 1e-9; i++) n.crossVectors(v[i].clone().sub(v[0]), v[i + 1].clone().sub(v[0]));
    const flip = n.dot(new three.Vector3(out[0], out[2], out[1])) < 0, order: number[] = [];
    for (let i = 1; i + 1 < v.length; i++) order.push(0, ...(flip ? [i + 1, i] : [i, i + 1]));
    n.normalize().multiplyScalar(flip ? -1 : 1);
    const g = new three.BufferGeometry();
    g.setAttribute("position", new three.Float32BufferAttribute(order.flatMap((i) => v[i].toArray()), 3));
    g.setAttribute("normal", new three.Float32BufferAttribute(order.flatMap(() => n.toArray()), 3));
    if (uv) g.setAttribute("uv", new three.Float32BufferAttribute(order.flatMap((i) => uv[i]), 2));
    p.add(m, g, !!uv);
  };
  const rod = (m: Matter, a: P3, b: P3, r: number, sides = 14, more = 0) => {
    const from = new three.Vector3(a[0], a[2], a[1]), to = new three.Vector3(b[0], b[2], b[1]), dir = to.clone().sub(from), l = dir.length();
    if (l < 0.02) return;
    const g = new three.CylinderGeometry(r, r, l + more, sides);
    // Motif de la tuile dans le sens du faîtage.
    const uv = g.getAttribute("uv");
    for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * r * 6, uv.getY(i) * l);
    g.applyQuaternion(new three.Quaternion().setFromUnitVectors(new three.Vector3(0, 1, 0), dir.normalize())).translate((from.x + to.x) / 2, (from.y + to.y) / 2, (from.z + to.z) / 2);
    p.add(m, g, true);
  };
  const low = (q: P3, k = heel): P3 => [q[0], q[1], q[2] - k];
  for (const f of shape.faces) {
    face(tile, f.points, [0, 0, 1], f.uv);
    face("oak", f.points.map((q) => low(q)), [0, 0, -1]);
  }
  for (const e of shape.edges) {
    const k = Math.min(heel, e.drop), [nx, ny] = e.out;
    face("frame", [e.from, e.to, low(e.to, k), low(e.from, k)], [nx, ny, 0]);
    // Au-dessus d'un autre toit : pas de gouttière.
    if (e.drop < Infinity) continue;
    const by = (q: P3, o: number, z: number): P3 => [q[0] + nx * o, q[1] + ny * o, q[2] + z];
    if (e.eave) rod("frame", by(e.from, 0.055, -heel * 0.45), by(e.to, 0.055, -heel * 0.45), 0.062);
    // Tuiles de rive, un peu plus hautes que le toit.
    else rod(tile, by(e.from, 0, 0.005), by(e.to, 0, 0.005), 0.05, 10);
  }
  for (const [a, b] of shape.ridges) rod(tile, [a[0], a[1], a[2] - 0.02], [b[0], b[1], b[2] - 0.02], 0.1, 16, 0.06);
  for (const g of shape.gables) face("render", g.points.map(([x, y, z]) => [x + g.out[0] * 0.002, y + g.out[1] * 0.002, z > 0 ? z - heel : -0.02] as P3), [g.out[0], g.out[1], 0]);
  return p;
}
