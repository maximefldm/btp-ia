import type * as T from "three";
import { FLOOR, PAINT } from "./finishes-3d";
import { Pile, furnish3d, type Matter, type Matters } from "./furniture-3d";
import { isWall, openingRect, wallBoxes, type DrawingData, type Room } from "@/lib/drawing";
import { def, doorSwings, finishes, footprint, isStairs, stairStart, roomGaps, roomUses, type Item, type Swing } from "@/lib/furniture";
import { SLAB, storeys } from "@/lib/levels";
import { cells, openSky } from "@/lib/roof";
import { stairSolids, stairs3d, wellGuards } from "./stairs-3d";

type V2 = [number, number];
type V3 = [number, number, number];
type Box = { x0: number; x1: number; y0: number; y1: number; z0: number; z1: number };
/** Sol, plafond ou pan de mur. Coins en mètres (x, profondeur, hauteur), motif en mètres. */
export interface Panel { matter: Matter | `paint:${string}`; corners: V3[]; uv: V2[]; ao: V2[]; room: string; roof: boolean; /** Ombre de contact simple, en attendant la vraie lumière. */ shade?: { w: number; h: number; at: (u: number, v: number) => number } }

type Flat = { x0: number; x1: number; y0: number; y1: number };
/** Place d'un niveau dans la maison. */
export interface Place {
  /** Hauteur du sol. */
  z: number;
  /** Un niveau au-dessous, un au-dessus. */
  below: boolean; above: boolean;
  /** Parties de ce niveau posées sur rien : leur dessous se voit. */
  hang: Flat[];
  /** Parties qui reçoivent un toit plat, et ce qui les borde plus haut. */
  flat: Flat[]; next: Flat[];
}
const outline = (d: DrawingData, r: Room): Flat => ({ x0: r.x - d.wall, x1: r.x + r.w + d.wall, y0: r.y - d.wall, y1: r.y + r.d + d.wall });
/** Tous les niveaux d'une maison, du plus bas au plus haut, avec ce qu'il faut pour les poser. */
export function places(d: DrawingData) {
  const all = storeys(d), sky = openSky(d);
  return all.map((s, k) => ({ ...s, place: {
    z: s.z, below: k > 0, above: k + 1 < all.length,
    hang: k ? cells(s.data.rooms.map((r) => outline(d, r)), all[k - 1].data.rooms.filter((r) => !roomUses(r.name).includes("outside")).map((r) => outline(d, r))) : [],
    // Le toit en pente couvre le dernier niveau.
    flat: d.roof && k === all.length - 1 ? [] : sky[k],
    next: all.slice(k + 1).flatMap((x) => x.data.rooms.map((r) => outline(d, r))),
  } satisfies Place }));
}
/** Sols où l'on marche, et terrain autour de la maison : 9 nombres par triangle. */
export function ground(d: DrawingData): number[] {
  const all = storeys(d), out: number[] = [], add = (r: Flat, z: number) => out.push(r.x0, z, r.y0, r.x0, z, r.y1, r.x1, z, r.y1, r.x0, z, r.y0, r.x1, z, r.y1, r.x1, z, r.y0);
  for (const s of all) for (const r of cells(s.data.rooms.map((r) => outline(d, r)), s.data.wells ?? [])) add(r, s.z);
  const home = all.filter((s) => s.z < 0.01).flatMap((s) => s.data.rooms.map((r) => outline(d, r)));
  for (const r of cells([{ x0: -300, x1: 300, y0: -300, y1: 300 }], home)) add(r, 0);
  // Terrain au-dessus d'un sous-sol qui dépasse du rez-de-chaussée.
  const low = all.filter((s) => s.z < -0.01).flatMap((s) => s.data.rooms.map((r) => outline(d, r))), first = all.filter((s) => Math.abs(s.z) < 0.01).flatMap((s) => s.data.rooms.map((r) => outline(d, r)));
  for (const r of low.length ? cells(low, first) : []) add(r, 0);
  return out;
}

/**
 * Volumes d'un niveau meublé, sans lumière : sert à la vue 3D et au calcul d'images sur serveur.
 * `record` : les modèles détaillés sont notés dans `placed` au lieu d'être recopiés.
 * `shut` : portes à un battant à dessiner fermées.
 */
export function assemble(THREE: typeof T, d: DrawingData, models: Matters["models"], record = false, shut: (s: Swing) => boolean = () => false, at: Place = { z: 0, below: false, above: false, hang: [], next: [], flat: d.rooms.filter((r) => !roomUses(r.name).includes("outside")).map((r) => outline(d, r)) }) {
  const own = new Map(d.rooms.map((r) => [r.id, new Pile(THREE, models, record)]));
  const all = new Pile(THREE, undefined, record), outside = new Pile(THREE, undefined, record), onFoot = new Pile(THREE, models, record), mask = new Pile(THREE), slab = new Pile(THREE), cover = new Pile(THREE, undefined, record), gate = new Pile(THREE, undefined, record);
  for (const p of [...own.values(), all, outside, onFoot, mask, slab, cover, gate]) p.lift = at.z;
  const wells = d.wells ?? [], rise = d.height + SLAB;
  // Vides au-dessus des escaliers de ce niveau.
  const voids = at.above ? d.items.filter((i) => isStairs(i.kind)).flatMap((i) => { const r = d.rooms.find((x) => x.id === i.roomId), f = footprint(i); return r ? [{ x0: r.x + f.x0, x1: r.x + f.x1, y0: r.y + f.y0, y1: r.y + f.y1 }] : []; }) : [];
  const solid: number[] = [], dark: V3[][] = [];
  const box = (p: Pile, m: Matter, b: Box, r = 0) => {
    p.at(0, 0, 0, 0);
    p.box(m, (b.x0 + b.x1) / 2, (b.y0 + b.y1) / 2, b.z0, b.x1 - b.x0, b.y1 - b.y0, b.z1 - b.z0, r);
  };
  const stops = (b: Box) => {
    const g = new THREE.BoxGeometry(b.x1 - b.x0, b.z1 - b.z0, b.y1 - b.y0).translate((b.x0 + b.x1) / 2, at.z + (b.z0 + b.z1) / 2, (b.y0 + b.y1) / 2).toNonIndexed();
    solid.push(...(g.getAttribute("position").array as Float32Array));
  };

  // Murs. 1 mm de recouvrement : sans lui, un trait clair apparaît entre deux blocs.
  const mm = 0.001;
  // Au-dessus d'un autre niveau, les murs descendent jusqu'à lui : ils cachent la tranche du plancher.
  const blocks = joined(wallBoxes(d).map((w) => (at.below && w.z0 < 0.01 ? { ...w, z0: -SLAB - mm } : w)));
  if (at.below) for (const o of d.openings) { const r = o.sill < 0.01 ? openingRect(d, o) : null; if (r) blocks.push({ ...r, z0: -SLAB, z1: -0.06 }); }
  for (const w of blocks) {
    const b = { ...w, x0: w.x0 - mm, x1: w.x1 + mm, y0: w.y0 - mm, y1: w.y1 + mm };
    all.at(0, 0, 0, 0);
    all.add("render", wallGeometry(THREE, b, blocks.filter((o) => o !== w), { top: w.z1 < d.height - 0.01, bottom: w.z0 > 0.01 }, d.wall * 0.6));
    stops(b);
    // Volume invisible, un peu plus grand : le soleil ne passe pas par les raccords.
    box(mask, "cut", { ...b, z0: w.z0 < 0.01 ? Math.min(w.z0, -0.2) : w.z0, z1: w.z1 });
    if (w.z1 > d.height - 0.01) box(outside, "cut", { ...b, z0: d.height, z1: d.height + 0.012 });
  }

  // Dessous d'un étage qui avance sur le jardin.
  for (const h of at.hang) box(all, "render", { x0: h.x0 + 0.03, x1: h.x1 - 0.03, y0: h.y0 + 0.03, y1: h.y1 - 0.03, z0: -SLAB + 0.006, z1: -0.04 });
  // Tranche du plancher autour de chaque vide.
  for (const w of wells) for (const [x0, x1, y0, y1] of [[w.x0, w.x1, w.y0, w.y0 + 0.012], [w.x0, w.x1, w.y1 - 0.012, w.y1], [w.x0, w.x0 + 0.012, w.y0, w.y1], [w.x1 - 0.012, w.x1, w.y0, w.y1]]) box(all, "white", { x0, x1, y0, y1, z0: -SLAB - 0.004, z1: 0.004 });

  const panels: Panel[] = [];
  const plane = (matter: Panel["matter"], corners: V3[], uv: V2[], ao: V2[], room: string, more: Partial<Panel> = {}) => panels.push({ matter, corners: corners.map(([x, y, z]) => [x, y, z + at.z]), uv, ao, room, roof: false, ...more });

  for (const r of d.rooms) {
    const { floor, wall } = finishes(r);
    const x1 = r.x + r.w, y1 = r.y + r.d;
    const items = d.items.filter((i) => i.roomId === r.id);
    // Sol, avec l'ombre de contact des murs et des meubles.
    const feet = items.filter((i) => !def(i.kind).layer && (def(i.kind).z ?? 0) < 0.4).map((i) => footprint(i));
    const n = Math.max(8, Math.min(192, Math.round(r.w * 24))), m = Math.max(8, Math.min(192, Math.round(r.d * 24)));
    const soft = (a: number) => 1 / (1 + Math.exp(-a / 0.045));
    const sides = { w: isWall(d, r.x - d.wall / 2, r.y + r.d / 2), e: isWall(d, x1 + d.wall / 2, r.y + r.d / 2), n: isWall(d, r.x + r.w / 2, r.y - d.wall / 2), s: isWall(d, r.x + r.w / 2, y1 + d.wall / 2) };
    const shade: Panel["shade"] = { w: n, h: m, at: (u, w) => {
      const x = u * r.w, y = w * r.d;
      let k = 1;
      for (const [on, far] of [[sides.w, x], [sides.e, r.w - x], [sides.n, y], [sides.s, r.d - y]] as const) if (on) k *= 1 - 0.35 * Math.exp(-far / 0.28);
      for (const f of feet) k *= 1 - 0.65 * soft(x - f.x0) * soft(f.x1 - x) * soft(y - f.y0) * soft(f.y1 - y);
      return k;
    } };
    // Lames dans la longueur de la pièce.
    const along = r.w >= r.d;
    const uv = ([x, y]: [number, number]): [number, number] => (along ? [x, y] : [y, x]);
    const whole = { x0: r.x, x1, y0: r.y, y1 }, part = (x: number, y: number): V2 => [(x - r.x) / r.w, (y - r.y) / r.d];
    // Percé là où passe un escalier.
    for (const q of cells([whole], wells)) {
      const pts: V2[] = [[q.x0, q.y0], [q.x0, q.y1], [q.x1, q.y1], [q.x1, q.y0]];
      plane(FLOOR[floor], pts.map(([x, y]) => [x, y, 0]), pts.map(([x, y]) => uv([x - r.x, y - r.y])), pts.map(([x, y]) => part(x, y)), r.id, { shade });
    }
    if (!roomUses(r.name).includes("outside")) {
      const h = d.height, e = d.wall;
      for (const q of cells([whole], voids)) {
        const pts: V2[] = [[q.x0, q.y0], [q.x1, q.y0], [q.x1, q.y1], [q.x0, q.y1]];
        plane("ceiling", pts.map(([x, y]) => [x, y, h]), pts.map(([x, y]) => part(x, y)), pts.map(([x, y]) => part(x, y)), r.id, { roof: true });
      }
      for (const q of cells([{ x0: r.x - e, x1: x1 + e, y0: r.y - e, y1: y1 + e }], voids)) box(slab, "cut", { ...q, z0: h, z1: h + 0.2 });
    }
    const mine = own.get(r.id)!;
    // Dessous du sol : noir, sinon la lumière du jour remonte sous les meubles.
    const wide = at.below ? d.wall : 1, under = at.z - 0.03;
    for (const q of cells([{ x0: r.x - wide, x1: x1 + wide, y0: r.y - wide, y1: y1 + wide }], wells)) dark.push([[q.x0, under, q.y0], [q.x0, under, q.y1], [q.x1, under, q.y1], [q.x1, under, q.y0]]);

    if (["living", "dining", "bedroom", "office"].some((u) => roomUses(r.name).includes(u as never))) curtains(mine, d, r, items);

    // Peinture ou faïence de chaque mur, percée par les ouvertures, et plinthes.
    const gaps = roomGaps(d, r);
    for (const s of ["n", "s", "w", "e"] as const) {
      const flat = s === "n" || s === "s", len = flat ? r.w : r.d;
      const line = s === "n" ? r.y : s === "s" ? y1 : s === "w" ? r.x : x1, inward = s === "n" || s === "w" ? 1 : -1;
      const start = flat ? r.x : r.y;
      const near = d.rooms.filter((o) => o.id !== r.id).flatMap((o) => (flat ? [o.x, o.x + o.w] : [o.y, o.y + o.d]).map((c) => c - start));
      const solidAt = (u: number) => { const m = start + u, probe = line - (inward * d.wall) / 2; return isWall(d, flat ? m : probe, flat ? probe : m); };
      const cuts = [...new Set([0, len, ...near, ...gaps.filter((g) => g.side === s).flatMap((g) => [g.a0, g.a1])].filter((c) => c >= 0 && c <= len))].sort((a, b) => a - b)
        // Une pièce voisine ne coupe le panneau que si le mur s'y arrête vraiment.
        .filter((c) => c === 0 || c === len || gaps.some((g) => g.side === s && (g.a0 === c || g.a1 === c)) || solidAt(c - 0.01) !== solidAt(c + 0.01));
      for (let k = 0; k + 1 < cuts.length; k++) {
        const [a, b] = [cuts[k], cuts[k + 1]];
        if (b - a < 0.002) continue;
        if (!solidAt((a + b) / 2)) continue;
        const o = d.openings.find((q) => gaps.some((g) => g.id === q.id && g.side === s && g.a0 < (a + b) / 2 && g.a1 > (a + b) / 2));
        const spans = o ? [[0, o.sill], [Math.min(d.height, o.sill + o.height), d.height]] : [[0, d.height]];
        for (const [z0, z1] of spans) {
          if (z1 - z0 < 0.002) continue;
          const at = (u: number, z: number): [number, number, number] => (flat ? [start + u, line + inward * 0.006, z] : [line + inward * 0.006, start + u, z]);
          // 1 mm de recouvrement entre deux panneaux, pour la même raison que les murs.
          // Sauf sur le serveur d'images, où deux surfaces confondues donnent un trait noir.
          const lap = record ? 0 : mm, [p, q] = [Math.max(0, a - lap), Math.min(len, b + lap)];
          const order: [number, number][] = s === "n" || s === "e" ? [[p, z0], [q, z0], [q, z1], [p, z1]] : [[q, z0], [p, z0], [p, z1], [q, z1]];
          plane(wall === "tile" ? "faience" : `paint:${PAINT[wall]}`, order.map(([u, z]) => at(u, z)), order, order.map(([u, z]) => [u / len, z / d.height]), r.id);
        }
        if (wall !== "tile" && !(o && o.sill < 0.08) && floor !== "concrete" && floor !== "deck") {
          const q = line + inward * 0.013;
          box(mine, "white", { x0: flat ? start + a : Math.min(line, q), x1: flat ? start + b : Math.max(line, q), y0: flat ? Math.min(line, q) : start + a, y1: flat ? Math.max(line, q) : start + b, z0: 0, z1: 0.08 });
        }
      }
    }

    for (const i of items) {
      const f = footprint(i);
      if (isStairs(i.kind)) {
        // Côté sans mur : il faut un garde-corps.
        const free = { n: f.y0 > 0.05, s: r.d - f.y1 > 0.05, w: f.x0 > 0.05, e: r.w - f.x1 > 0.05 }, turned = ({ 0: "nesw", 90: "eswn", 180: "swne", 270: "wnes" } as const)[i.angle];
        const [back, right, front, left] = [...turned].map((k) => free[k as "n"]);
        mine.at(r.x + i.x, r.y + i.y, 0, i.angle);
        stairs3d(mine, i, rise, { back, right, front, left });
        for (const b of stairSolids(i, r, rise, wells.some((w) => w.x0 < r.x + f.x1 - 0.05 && w.x1 > r.x + f.x0 + 0.05 && w.y0 < r.y + f.y1 - 0.05 && w.y1 > r.y + f.y0 + 0.05))) stops(b);
        continue;
      }
      const sidesOf = { 0: [f.x0, r.w - f.x1], 90: [f.y0, r.d - f.y1], 180: [r.w - f.x1, f.x0], 270: [r.d - f.y1, f.y0] }[i.angle];
      const wallSide = { 0: "n", 90: "e", 180: "s", 270: "w" }[i.angle];
      const [a0, a1] = i.angle % 180 ? [f.y0, f.y1] : [f.x0, f.x1];
      furnish3d(mine, onFoot, r, i, { left: sidesOf[0] < 0.05, right: sidesOf[1] < 0.05, window: gaps.some((g) => g.kind === "window" && g.side === wallSide && Math.min(a1, g.a1) - Math.max(a0, g.a0) > 0.03), ceiling: d.height });
      // Un meuble arrête la personne sur toute sa hauteur : on ne monte pas sur une table basse.
      if (!def(i.kind).layer && f.x1 - f.x0 > 0.15 && f.y1 - f.y0 > 0.15 && (def(i.kind).z ?? 0) < 1) stops({ x0: r.x + f.x0, x1: r.x + f.x1, y0: r.y + f.y0, y1: r.y + f.y1, z0: 0, z1: 1.9 });
    }
  }

  // Toit-terrasse : sous-face en bois, bandeau sombre. Seulement à pied, pour garder la vue d'ensemble ouverte.
  const decks = joined(cells(at.flat.map((r) => ({ x0: r.x0 - 0.4, x1: r.x1 + 0.4, y0: r.y0 - 0.4, y1: r.y1 + 0.4 })), at.next).map((r) => ({ ...r, z0: 0, z1: 1 })));
  for (const [m, z0, z1] of [["oak", 0.004, 0.03], ["frame", 0.03, 0.42]] as const) {
    const layer = decks.map((r) => ({ ...r, z0: d.height + z0, z1: d.height + z1 }));
    cover.at(0, 0, 0, 0);
    for (const b of layer) cover.add(m, wallGeometry(THREE, b, layer.filter((o) => o !== b)));
  }
  // Garde-corps à l'étage, autour du vide.
  const starts = d.items.filter((i) => isStairs(i.kind)).flatMap((i) => { const r = d.rooms.find((x) => x.id === i.roomId), q = stairStart(i); return r ? [{ x0: q.x0 + r.x, x1: q.x1 + r.x, y0: q.y0 + r.y, y1: q.y1 + r.y }] : []; });
  for (const w of wells) for (const g of wellGuards(all, w, (x, y) => isWall(d, x, y), starts)) stops({ ...g, z0: 0, z1: 1.1 });

  // Portes et fenêtres.
  for (const o of d.openings) {
    const r = openingRect(d, o);
    if (!r) continue;
    const flat = o.side === "n" || o.side === "s", top = Math.min(o.sill + o.height, d.height);
    const [cx, cy] = [(r.x0 + r.x1) / 2, (r.y0 + r.y1) / 2];
    // Boîte de l'ouverture : a le long du mur, t de part et d'autre de son axe.
    const part = (p: Pile, m: Matter, a0: number, a1: number, t0: number, t1: number, z0: number, z1: number, rd = 0) => box(p, m, flat ? { x0: r.x0 + a0, x1: r.x0 + a1, y0: cy + t0, y1: cy + t1, z0, z1 } : { x0: cx + t0, x1: cx + t1, y0: r.y0 + a0, y1: r.y0 + a1, z0, z1 }, rd);
    const len = flat ? r.x1 - r.x0 : r.y1 - r.y0, half = d.wall / 2;
    if (o.kind === "window") {
      // Dormant, ouvrants un peu en avant côté pièce, joints noirs et poignée.
      const inw = o.side === "n" || o.side === "w" ? 1 : -1, n = Math.max(1, Math.round((len - 0.08) / 0.95)), w = (len - 0.08) / n, f = 0.058;
      const ring = (m: Matter, a0: number, a1: number, z0: number, z1: number, k: number, t0: number, t1: number, rd = 0) => {
        const [u, v] = [Math.min(t0 * inw, t1 * inw), Math.max(t0 * inw, t1 * inw)];
        part(all, m, a0, a1, u, v, z0, z0 + k, rd), part(all, m, a0, a1, u, v, z1 - k, z1, rd);
        part(all, m, a0, a0 + k, u, v, z0 + k, z1 - k, rd), part(all, m, a1 - k, a1, u, v, z0 + k, z1 - k, rd);
      };
      ring("frame", 0, len, o.sill, top, 0.045, -0.035, 0.03);
      for (let k = 0; k < n; k++) {
        const [a0, a1, z0, z1] = [0.04 + k * w + 0.0015, 0.04 + (k + 1) * w - 0.0015, o.sill + 0.04, top - 0.04];
        ring("frame", a0, a1, z0, z1, f, -0.02, 0.048, 0.004);
        ring("black", a0 + f, a1 - f, z0 + f, z1 - f, 0.004, 0, 0.024);
        part(all, "glass", a0 + f, a1 - f, 0.006, 0.018, z0 + f, z1 - f);
      }
      const at = 0.04 + w * (n > 1 ? Math.floor(n / 2) : 1) + (n > 1 ? f / 2 : -f / 2), mid = o.sill + (top - o.sill) * 0.45;
      const grip = (a: number, t0: number, t1: number, z0: number, z1: number) => part(all, "black", at - a, at + a, Math.min(t0 * inw, t1 * inw), Math.max(t0 * inw, t1 * inw), z0, z1, 0.004);
      grip(0.013, 0.048, 0.057, mid - 0.035, mid + 0.035), grip(0.007, 0.057, 0.088, mid - 0.007, mid + 0.007), grip(0.008, 0.08, 0.094, mid - 0.115, mid + 0.008);
      if (o.sill > 0.2) part(all, "white", -0.03, len + 0.03, -half - 0.03, half + 0.03, o.sill - 0.012, o.sill + 0.012);
      stops({ ...r, z0: 0, z1: d.height });
    } else {
      const host = d.rooms.find((x) => x.id === o.roomId)!;
      part(all, finishes(host).floor === "parquet" ? "oak" : "worktop", 0, len, -half, half, -0.05, 0.002);
      for (const [a0, a1] of [[-0.05, 0.02], [len - 0.02, len + 0.05]]) part(all, "white", a0, a1, -half - 0.012, half + 0.012, 0, top - 0.02);
      part(all, "white", -0.05, len + 0.05, -half - 0.012, half + 0.012, top - 0.02, top + 0.05);
      // Interrupteur et prise du côté de la poignée, sur chaque face d'un vrai mur.
      const hinge = doorSwings(d).find((q) => q.id === o.id)?.hinge, first = hinge ? Math.abs((flat ? hinge[0] - r.x0 : hinge[1] - r.y0)) < 0.01 : false, a = first ? len + 0.15 : -0.15;
      if (hinge && o.width <= 1.2 && [-0.06, 0.06].every((k) => isWall(d, flat ? r.x0 + a + k : cx, flat ? cy : r.y0 + a + k))) for (const t of [-1, 1]) for (const [z, m] of [[1.05, "ceramic"], [0.25, "cut"]] as const) {
        const side = (m: Matter, w: number, t0: number, t1: number, z0: number, z1: number, rd: number) => part(all, m, a - w, a + w, t > 0 ? half + t0 : -half - t1, t > 0 ? half + t1 : -half - t0, z0, z1, rd);
        side("white", 0.041, 0.004, 0.015, z, z + 0.082, 0.003);
        if (m === "ceramic") side(m, 0.03, 0.014, 0.018, z + 0.011, z + 0.071, 0.002);
        else side(m, 0.018, 0.0145, 0.0155, z + 0.023, z + 0.059, 0);
      }
      if (o.width > 2) for (let k = 0; k < 4; k++) part(gate, "white", 0.02, len - 0.02, -0.03, 0.03, (k * top) / 4, ((k + 1) * top) / 4 - 0.012, 0.004);
    }
  }
  for (const s of doorSwings(d)) {
    const o = d.openings.find((x) => x.id === s.id)!, h = Math.min(o.height, d.height) - 0.03;
    const closed = o.width <= 1.2 && shut(s), end = closed ? s.closed : s.open, [dx, dy] = [end[0] - s.hinge[0], end[1] - s.hinge[1]];
    // Fermée, elle rentre de son épaisseur dans le mur.
    const [ix, iy] = closed ? [s.open[0] - s.hinge[0], s.open[1] - s.hinge[1]].map((v) => (v / s.leaf) * 0.022) : [0, 0];
    all.at(s.hinge[0] + dx / 2 - ix, s.hinge[1] + dy / 2 - iy, 0, (Math.atan2(dy, dx) * 180) / Math.PI);
    // Porte à peindre lisse, béquille noire sur rosace et paumelles.
    const w = s.leaf - 0.03;
    all.box("white", 0, 0, 0.01, w, 0.04, h, 0.002);
    for (const t of [-1, 1]) {
      all.rod("black", w / 2 - 0.055, t * 0.024, 1.03, 0.026, 0.008, "y", 24);
      all.rod("black", w / 2 - 0.055, t * 0.045, 1.03, 0.009, 0.05, "y", 14);
      all.rod("black", w / 2 - 0.11, t * 0.066, 1.03, 0.0095, 0.13, "x", 14);
    }
    for (const z of [0.2, h - 0.25]) all.tube("black", -w / 2 - 0.006, 0.02, z, 0.008, 0.1, 0.008, 1, 10);
  }
  return { own, all, outside, gate, onFoot, mask, slab, cover, panels, solid, dark };
}

/** Rideaux de chaque côté des fenêtres d'une pièce. Ils s'arrêtent au-dessus d'un meuble bas ou d'un radiateur, et laissent la place à un meuble haut. */
export function curtains(p: Pile, d: DrawingData, r: Room, items: Item[]) {
  const top = Math.min(d.height - 0.06, 2.42);
  const things = items.filter((i) => !["rug", "light", "socket", "switch"].includes(i.kind)).map((i) => ({ ...footprint(i), z: def(i.kind).z ?? 0, h: (def(i.kind).z ?? 0) + def(i.kind).h }));
  for (const g of roomGaps(d, r)) {
    if (g.kind !== "window") continue;
    const o = d.openings.find((x) => x.id === g.id)!, flat = g.side === "n" || g.side === "s", len = flat ? r.w : r.d, head = Math.min(d.height, o.sill + o.height);
    if (head > top - 0.05) continue;
    const wide = Math.min(0.42, 0.16 + (g.a1 - g.a0) * 0.14), a = Math.max(0.02, g.a0 - wide * 0.62), b = Math.min(len - 0.02, g.a1 + wide * 0.62);
    // Place prise au ras du mur : a le long du mur, t depuis le mur.
    const near = things.map((t) => (g.side === "n" ? [t.x0, t.x1, t.y0] : g.side === "s" ? [t.x0, t.x1, r.d - t.y1] : g.side === "w" ? [t.y0, t.y1, t.x0] : [t.y0, t.y1, r.w - t.x1]).concat(t.h, t.z)).filter((t) => t[2] < 0.15);
    const other = roomGaps(d, r).filter((q) => q.side === g.side && q.id !== g.id);
    const [x, y, turn] = g.side === "n" ? [r.x, r.y, 0] : g.side === "s" ? [r.x + r.w, r.y + r.d, 180] : g.side === "w" ? [r.x, r.y + r.d, 270] : [r.x + r.w, r.y, 90];
    // Dos au mur, x va de gauche à droite en regardant le mur depuis la pièce : on retourne la mesure pour deux côtés.
    const flip = g.side === "s" || g.side === "w", at = (u: number) => (flip ? len - u : u);
    p.at(x, y, 0, turn);
    let hung = 0;
    for (const [u0, u1] of [[a, a + wide], [b - wide, b]]) {
      const under = near.filter((t) => t[0] < u1 && t[1] > u0), high = Math.max(0, ...under.map((t) => t[3]));
      if (high > 1.3 || other.some((q) => q.a0 < u1 && q.a1 > u0)) continue;
      const from = high ? Math.max(high + 0.03, Math.min(o.sill - 0.08, 1.1)) : 0.015;
      p.drape("curtain", Math.min(at(u0), at(u1)), Math.max(at(u0), at(u1)), 0.075, from, top, u0 * 7);
      hung++;
    }
    if (!hung) continue;
    p.rod("black", (at(a) + at(b)) / 2, 0.075, top + 0.012, 0.011, b - a + 0.1, "x", 12);
    for (const u of [a - 0.05, b + 0.05]) p.rod("black", at(u), 0.075, top + 0.012, 0.02, 0.03, "x", 14);
  }
}

/** Blocs de mur alignés réunis en un seul : moins de raccords, moins de volumes. */
function joined(list: Box[]): Box[] {
  const out: Box[] = [];
  for (const w of list) {
    const up = out.find((o) => o.x0 === w.x0 && o.x1 === w.x1 && o.z0 === w.z0 && o.z1 === w.z1 && Math.abs(o.y1 - w.y0) < 1e-6);
    if (up) up.y1 = w.y1;
    else out.push({ x0: w.x0, x1: w.x1, y0: w.y0, y1: w.y1, z0: w.z0, z1: w.z1 });
  }
  return out;
}
/**
 * Bloc de mur sans ses faces cachées contre un autre bloc : elles feraient un trait clair au raccord.
 * Chaque côté est coupé en hauteur là où un voisin commence ou finit : sous une fenêtre, seule la partie visible reste.
 */
function wallGeometry(three: typeof T, b: Box, others: Box[], /** Dessus et dessous : inutiles entre deux niveaux, leur bord ferait un trait sur la façade. */ show = { top: true, bottom: true }, back = 0.02) {
  const e = 0.01, position: number[] = [], normal: number[] = [];
  const quad = (n: V3, ...[p, q, r, s]: V3[]) => { for (const v of [p, q, r, p, r, s]) { position.push(...v); normal.push(...n); } };
  const touching = others.filter((o) => o.x0 < b.x1 + e && o.x1 > b.x0 - e && o.y0 < b.y1 + e && o.y1 > b.y0 - e);
  const zs = [...new Set([b.z0, b.z1, ...touching.flatMap((o) => [o.z0, o.z1]).filter((z) => z > b.z0 + 1e-6 && z < b.z1 - 1e-6)])].sort((u, v) => u - v);
  for (let k = 0; k + 1 < zs.length; k++) {
    const [z0, z1] = [zs[k], zs[k + 1]], z = (z0 + z1) / 2;
    const buried = (x: number, y: number) => touching.some((o) => x > o.x0 && x < o.x1 && y > o.y0 && y < o.y1 && z > o.z0 && z < o.z1);
    for (const [nx, ny] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const line = nx ? (nx > 0 ? b.x1 : b.x0) : ny > 0 ? b.y1 : b.y0, [from, to] = nx ? [b.y0, b.y1] : [b.x0, b.x1], out = line + (nx + ny) * e;
      const [first, last] = [from + e, to - e].map((u) => (nx ? buried(out, u) : buried(u, out)));
      if (first && last) continue;
      // Le bord pris dans un autre bloc recule : resté au ras de la façade, il ressort en trait sombre vu de loin.
      const [u, v] = [first ? from + back : from, last ? to - back : to], at = (w: number, h: number): V3 => (nx ? [line, h, w] : [w, h, line]);
      const [p, q] = nx > 0 || ny < 0 ? [v, u] : [u, v];
      quad([nx, 0, ny], at(p, z0), at(q, z0), at(q, z1), at(p, z1));
    }
  }
  if (show.top) quad([0, 1, 0], [b.x0, b.z1, b.y1], [b.x1, b.z1, b.y1], [b.x1, b.z1, b.y0], [b.x0, b.z1, b.y0]);
  if (show.bottom) quad([0, -1, 0], [b.x0, b.z0, b.y0], [b.x1, b.z0, b.y0], [b.x1, b.z0, b.y1], [b.x0, b.z0, b.y1]);
  const g = new three.BufferGeometry();
  g.setAttribute("position", new three.Float32BufferAttribute(position, 3));
  g.setAttribute("normal", new three.Float32BufferAttribute(normal, 3));
  return g;
}
