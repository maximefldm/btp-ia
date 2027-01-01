import type { TakeoffItem } from "./takeoff";
import { ITEMS, type FloorKind, type Item, type ItemKind, type StyleKind, type WallKind } from "./furniture";

/**
 * Plan simple : pièces rectangulaires, ouvertures et réseaux. Longueurs en mètres, origine en haut à gauche.
 * Les pièces sont décrites par leurs dimensions INTÉRIEURES ; les murs se déduisent autour (épaisseur unique).
 * Une pièce en L = deux pièces qui se touchent (aucun mur entre elles). Calculs partagés par l'écran, le serveur et le PDF.
 */
export type Side = "n" | "s" | "w" | "e";
export interface Room { id: string; name: string; x: number; y: number; w: number; d: number;
  /** Ameublement automatique tant que la personne n'a pas touché aux meubles de la pièce. */
  auto?: boolean;
  /** Finitions choisies ; sinon elles suivent l'usage de la pièce. */
  floor?: FloorKind;
  paint?: WallKind;
}
export interface Opening { id: string; roomId: string; kind: "door" | "window"; side: Side; offset: number; width: number; height: number; sill: number }
export type NetworkKind = "water_cold" | "water_hot" | "drain" | "electric" | "heating" | "vent";
export interface NetPoint { id: string; label: string; x: number; y: number }
export interface Network {
  id: string;
  kind: NetworkKind;
  /** tree : un tronc commun avec des dérivations ; star : un départ par appareil. */
  mode: "tree" | "star";
  /** walls : le long des murs ; direct : sous dalle ou en plafond, au plus court. */
  path: "walls" | "direct";
  /** Montée ou descente à chaque appareil, en mètres. */
  rise: number;
  source: { x: number; y: number } | null;
  points: NetPoint[];
}
/** Plan relevé sur un document : lien vers l'original, et points à contrôler tant qu'une personne ne les a pas confirmés. */
export interface Origin { documentId: string; document: string; /** Niveau lu, quand le document en contient plusieurs. */ level?: string; notes: string[]; checked?: boolean }
/** Toit de la maison. Absent : toit plat. `along` : sens du faîtage, sinon dans la longueur. */
export type RoofKind = "gable" | "hip";
export type CoverKind = "clay" | "slate" | "dark";
export interface Roof { kind: RoofKind; /** Pente en degrés. */ pitch: number; cover: CoverKind; along?: "x" | "y" }
export const ROOFS: Record<RoofKind, string> = { gable: "Deux pans", hip: "Quatre pans" };
export const COVERS: Record<CoverKind, string> = { clay: "Tuiles terre cuite", slate: "Ardoise", dark: "Tuiles anthracite" };
/** Niveau au-dessus du premier, dans le même repère : un mur porteur garde la même position d'un étage à l'autre. */
export interface Level { name: string; height: number; rooms: Room[]; openings: Opening[]; networks: Network[]; items: Item[] }
/** Vide laissé dans un plancher par l'escalier du niveau du dessous. `exit` : place à garder libre à l'arrivée ; `open` : bord par lequel on arrive. */
export interface Well { id: string; x0: number; y0: number; x1: number; y1: number; exit: { x0: number; y0: number; x1: number; y1: number }; open: { side: Side; a0: number; a1: number } }
/** Un plan contient son niveau le plus bas, puis les autres dans `upper` (voir lib/levels.ts). */
export interface DrawingData { levelName?: string; upper?: Level[]; /** Nombre de niveaux enterrés, en partant du bas. */ buried?: number; roof?: Roof; /** Calculé pour un niveau seul, jamais enregistré. */ wells?: Well[]; height: number; wall: number; rooms: Room[]; openings: Opening[]; networks: Network[]; items: Item[]; /** Style des meubles ; absent : contemporain. */ style?: StyleKind; /** La vue 3D s'ouvre le soir, lampes allumées ; absent : de jour. */ evening?: boolean; origin?: Origin }

export const EMPTY_DRAWING: DrawingData = { height: 2.5, wall: 0.2, rooms: [], openings: [], networks: [], items: [] };
const door = (id: string, roomId: string, side: Side, offset: number, width = 0.83): Opening => ({ id, roomId, kind: "door", side, offset, width, height: 2.04, sill: 0 });
const bay = (id: string, roomId: string, side: Side, offset: number, width: number, sill = 0): Opening => ({ id, roomId, kind: "window", side, offset, width, height: 2.3 - sill, sill });
const put = (roomId: string, list: [ItemKind, x: number, y: number, angle: Item["angle"], w: number, d: number][]): Item[] => list.map(([kind, x, y, angle, w, d], i) => ({ id: `${roomId}:${i + 1}`, roomId, kind, x, y, angle, w, d }));
/** Maison contemporaine : grande pièce de vie ouverte sur le jardin, suite parentale, salle d'eau. */
export const EXAMPLE_HOUSE: DrawingData = {
  height: 2.6,
  wall: 0.25,
  style: "metal",
  evening: true,
  rooms: [
    { id: "vie", name: "Séjour et cuisine", x: 0, y: 4.25, w: 11.6, d: 6.2, floor: "parquet", paint: "warm" },
    { id: "suite", name: "Suite parentale", x: 0, y: 0, w: 4.6, d: 4, paint: "warm" },
    { id: "entree", name: "Entrée", x: 4.85, y: 0, w: 3.3, d: 4, auto: true, floor: "parquet" },
    { id: "bain", name: "Salle de bains", x: 8.4, y: 0, w: 3.2, d: 4, auto: true },
  ],
  openings: [
    door("porte", "entree", "n", 0.35, 0.93), door("p1", "entree", "w", 2.7), door("p2", "entree", "e", 2.7), door("p3", "entree", "s", 0.4),
    bay("b1", "vie", "s", 0.6, 2.8), bay("b2", "vie", "s", 4.4, 2.8), bay("b3", "vie", "s", 8.2, 2.8), bay("b4", "vie", "e", 3, 2.4), bay("b5", "suite", "w", 0.8, 2.4), bay("b6", "bain", "n", 0.9, 1.2, 1.1),
  ],
  networks: [],
  items: [
    ...put("vie", [
      ["fridge", 8.2, 0.33, 0, 0.6, 0.66], ["base", 8.8, 0.31, 0, 0.6, 0.62], ["sink", 9.5, 0.31, 0, 0.8, 0.62], ["dishwasher", 10.2, 0.31, 0, 0.6, 0.62], ["hob", 10.8, 0.31, 0, 0.6, 0.62], ["base", 11.35, 0.31, 0, 0.5, 0.62],
      ["upper", 8.8, 0.175, 0, 0.6, 0.35], ["upper", 9.5, 0.175, 0, 0.8, 0.35], ["upper", 10.2, 0.175, 0, 0.6, 0.35], ["hood", 10.8, 0.225, 0, 0.6, 0.45],
      ["island", 9.7, 2.15, 0, 2.4, 1], ["table6", 9.6, 4.6, 0, 2, 1.8],
      ["rug", 2.45, 3.1, 90, 3.3, 2.6], ["corner", 3.7, 3.1, 90, 2.8, 1.75], ["coffee", 1.95, 2.95, 90, 1.15, 0.65], ["armchair", 1.75, 1.2, 0, 0.85, 0.88], ["tv", 0.21, 3.1, 270, 1.7, 0.42],
      ["floorlamp", 2.65, 0.75, 0, 0.35, 0.35], ["plant", 0.42, 0.45, 0, 0.6, 0.6], ["sideboard", 4, 0.26, 0, 1.6, 0.5], ["art", 4, 0.02, 0, 0.58, 0.04], ["plant", 11.2, 5.8, 0, 0.5, 0.5],
      ["art", 1.5, 0.02, 0, 1.2, 0.04], ["art", 11.58, 1.75, 90, 1.2, 0.04], ["pouf", 1.85, 4.3, 0, 0.65, 0.65], ["basket", 0.18, 4.6, 270, 0.75, 0.36],
      ...[[1, 1.4], [2.6, 1.4], [4.2, 1.4], [1, 4.9], [2.6, 4.9], [4.2, 4.9], [8.5, 1.15], [9.7, 1.15], [10.9, 1.15]].map(([x, y]): ["spot", number, number, 0, number, number] => ["spot", x, y, 0, 0.09, 0.09]),
    ]),
    ...put("suite", [
      ["rug", 2.3, 1.95, 90, 1.8, 2.9], ["bed", 2.3, 1.09, 0, 1.7, 2.17], ["bedside", 1.1, 0.23, 0, 0.5, 0.44], ["bedside", 3.5, 0.23, 0, 0.5, 0.44], ["art", 2.3, 0.02, 0, 1.2, 0.04],
      ["wardrobe", 1.5, 3.7, 180, 2.6, 0.6], ["dresser", 4.37, 1.75, 90, 1, 0.45], ["armchair", 0.75, 2.75, 270, 0.82, 0.82],
      ["mirror", 4.58, 1.75, 90, 0.7, 0.04], ["basket", 3.35, 3.82, 180, 0.75, 0.36],
      ...[[1.1, 2.9], [3.5, 2.9]].map(([x, y]): ["spot", number, number, 0, number, number] => ["spot", x, y, 0, 0.09, 0.09]),
    ]),
    { id: "escalier", roomId: "entree", kind: "stairs2", x: 2.32, y: 1.3, angle: 0, w: 1.95, d: 2.6 },
  ],
  upper: [{
    name: "Étage 1",
    height: 2.5,
    rooms: [
      { id: "palier", name: "Palier", x: 4.85, y: 0, w: 3.3, d: 4, auto: true, floor: "parquet", paint: "warm" },
      { id: "chambre2", name: "Chambre 2", x: 0, y: 0, w: 4.6, d: 4, auto: true, floor: "parquet" },
      { id: "chambre3", name: "Chambre 3", x: 0, y: 4.25, w: 6.4, d: 6.2, floor: "parquet", paint: "warm" },
      { id: "bureau", name: "Bureau", x: 6.65, y: 4.25, w: 4.95, d: 6.2, floor: "parquet", paint: "warm" },
      { id: "bain2", name: "Salle de bains 2", x: 8.4, y: 0, w: 3.2, d: 4, auto: true },
    ],
    openings: [
      door("e1", "palier", "w", 2.8), door("e2", "palier", "e", 2.8), door("e3", "palier", "s", 0.4), door("e4", "palier", "s", 2.1), bay("e5", "palier", "n", 0.2, 0.9, 1),
      bay("e6", "chambre2", "w", 1, 1.8, 0.9), bay("e7", "chambre3", "s", 0.8, 1.8, 0.4), bay("e8", "chambre3", "s", 3.8, 1.8, 0.4), bay("e9", "bureau", "s", 1.6, 2.2, 0.4), bay("e10", "bureau", "e", 2.6, 1.8, 0.9), bay("e11", "bain2", "n", 1, 1.2, 1.1),
    ],
    networks: [],
    items: [
      ...put("chambre3", [
        ["rug", 2.1, 3.1, 0, 2.2, 3], ["bed", 1.09, 3.1, 270, 1.7, 2.17], ["bedside", 0.23, 1.95, 270, 0.5, 0.44], ["bedside", 0.23, 4.25, 270, 0.5, 0.44], ["art", 0.02, 3.1, 270, 1.2, 0.04],
        ["wardrobe", 1.6, 0.3, 0, 2.6, 0.6], ["dresser", 4, 0.24, 0, 1.2, 0.45], ["mirror", 4, 0.02, 0, 0.7, 0.04],
        ["rug", 5, 3.5, 90, 2.6, 1.9], ["sofa", 5.9, 3.5, 90, 2.1, 0.92], ["coffee", 4.75, 3.5, 90, 1.1, 0.6], ["art", 6.38, 3.5, 90, 1.2, 0.04], ["floorlamp", 6.05, 5, 0, 0.35, 0.35], ["plant", 0.42, 5.75, 0, 0.6, 0.6], ["pouf", 3.2, 5.6, 0, 0.65, 0.65],
        ...[[1.2, 1.4], [3.2, 1.4], [5.2, 1.4], [1.2, 4.9], [3.2, 4.9], [5.2, 4.9]].map(([x, y]): ["spot", number, number, 0, number, number] => ["spot", x, y, 0, 0.09, 0.09]),
      ]),
      ...put("bureau", [
        ["shelf", 0.17, 2.6, 270, 1, 0.34], ["shelf", 0.17, 3.6, 270, 1, 0.34], ["shelf", 0.17, 4.6, 270, 1, 0.34], ["desk", 4.4, 5.1, 90, 1.5, 1.1],
        ["rug", 2.6, 1.7, 0, 2.8, 2], ["sofa", 2.8, 0.48, 0, 2.1, 0.92], ["coffee", 2.8, 1.75, 0, 1.1, 0.6], ["armchair", 4.35, 1.6, 90, 0.85, 0.88], ["art", 2.8, 0.02, 0, 1.2, 0.04], ["floorlamp", 4.55, 0.4, 0, 0.35, 0.35], ["plant", 0.45, 5.7, 0, 0.6, 0.6], ["pouf", 1.35, 5.4, 0, 0.65, 0.65],
        ...[[1.2, 1.4], [3.6, 1.4], [1.2, 4.6], [3.6, 4.6]].map(([x, y]): ["spot", number, number, 0, number, number] => ["spot", x, y, 0, 0.09, 0.09]),
      ]),
    ],
  }],
  roof: { kind: "gable", pitch: 35, cover: "clay" },
};
export const SIDES: Record<Side, string> = { n: "Haut", s: "Bas", w: "Gauche", e: "Droite" };
export const NETWORKS: Record<NetworkKind, { label: string; source: string; color: string }> = {
  water_cold: { label: "Eau froide", source: "Arrivée d'eau", color: "#2563eb" },
  water_hot: { label: "Eau chaude", source: "Production d'eau chaude", color: "#b91c1c" },
  drain: { label: "Évacuation", source: "Sortie vers l'égout", color: "#7c4a21" },
  electric: { label: "Électricité", source: "Tableau électrique", color: "#b45309" },
  heating: { label: "Chauffage", source: "Chaudière ou collecteur", color: "#a21caf" },
  vent: { label: "Ventilation", source: "Caisson de VMC", color: "#15803d" },
};
export const LIMITS = { rooms: 40, openings: 120, networks: 12, points: 40, items: 400, size: 200, levels: 6 };

const EPS = 0.001;
export const cm = (n: number) => Math.round(n * 100) / 100;
type Rect = { x0: number; y0: number; x1: number; y1: number };
const inside = (r: Rect, x: number, y: number) => x > r.x0 && x < r.x1 && y > r.y0 && y < r.y1;
const roomRect = (r: Room, grow = 0): Rect => ({ x0: r.x - grow, y0: r.y - grow, x1: r.x + r.w + grow, y1: r.y + r.d + grow });
const uniq = (list: number[]) => [...list].sort((a, b) => a - b).filter((v, i, a) => !i || v - a[i - 1] > EPS);

export function isWall(d: DrawingData, x: number, y: number) {
  return d.rooms.some((r) => inside(roomRect(r, d.wall), x, y)) && !d.rooms.some((r) => inside(roomRect(r), x, y));
}

/** Emprise d'une ouverture dans l'épaisseur du mur. null si la pièce n'existe plus. */
export function openingRect(d: DrawingData, o: Opening): Rect | null {
  const r = d.rooms.find((x) => x.id === o.roomId);
  if (!r) return null;
  const along = o.side === "n" || o.side === "s";
  const a = (along ? r.x : r.y) + o.offset;
  if (along) return o.side === "n" ? { x0: a, x1: a + o.width, y0: r.y - d.wall, y1: r.y } : { x0: a, x1: a + o.width, y0: r.y + r.d, y1: r.y + r.d + d.wall };
  return o.side === "w" ? { y0: a, y1: a + o.width, x0: r.x - d.wall, x1: r.x } : { y0: a, y1: a + o.width, x0: r.x + r.w, x1: r.x + r.w + d.wall };
}

export interface Box extends Rect { z0: number; z1: number }
/** Murs découpés en blocs, ouvertures comprises (allège dessous, linteau dessus). */
export function wallBoxes(d: DrawingData): Box[] {
  const holes = d.openings.flatMap((o) => {
    const r = openingRect(d, o);
    return r ? [{ r, o }] : [];
  });
  const xs = uniq([...d.rooms.flatMap((r) => [r.x - d.wall, r.x, r.x + r.w, r.x + r.w + d.wall]), ...holes.flatMap((h) => [h.r.x0, h.r.x1])]);
  const ys = uniq([...d.rooms.flatMap((r) => [r.y - d.wall, r.y, r.y + r.d, r.y + r.d + d.wall]), ...holes.flatMap((h) => [h.r.y0, h.r.y1])]);
  const out: Box[] = [];
  for (let j = 0; j + 1 < ys.length; j++) {
    let run: { x0: number; x1: number; key: string; holes: typeof holes } | null = null;
    const flush = () => {
      if (!run) return;
      const base = { x0: run.x0, x1: run.x1, y0: ys[j], y1: ys[j + 1] };
      if (!run.holes.length) out.push({ ...base, z0: 0, z1: d.height });
      else {
        const sill = Math.min(...run.holes.map((h) => h.o.sill));
        const top = Math.max(...run.holes.map((h) => h.o.sill + h.o.height));
        if (sill > EPS) out.push({ ...base, z0: 0, z1: sill });
        if (top < d.height - EPS) out.push({ ...base, z0: top, z1: d.height });
      }
      run = null;
    };
    for (let i = 0; i + 1 < xs.length; i++) {
      const x = (xs[i] + xs[i + 1]) / 2, y = (ys[j] + ys[j + 1]) / 2;
      if (!isWall(d, x, y)) { flush(); continue; }
      const here = holes.filter((h) => inside(h.r, x, y));
      const key = here.map((h) => h.o.id).join();
      if (run && run.key === key) run.x1 = xs[i + 1];
      else { flush(); run = { x0: xs[i], x1: xs[i + 1], key, holes: here }; }
    }
    flush();
  }
  return out;
}

export interface RoomQuantities { id: string; name: string; floor: number; walls: number; wallLength: number; openings: number }
/** Surface au sol, longueur de murs et surface de murs nette d'une pièce. Une porte entre deux pièces est déduite des deux côtés. */
export function roomQuantities(d: DrawingData, r: Room): RoomQuantities {
  const probe = Math.min(d.wall / 2, 0.02);
  const box = roomRect(r);
  const sides: { line: number; from: number; to: number; along: "x" | "y"; out: number }[] = [
    { line: box.y0, from: box.x0, to: box.x1, along: "x", out: -probe },
    { line: box.y1, from: box.x0, to: box.x1, along: "x", out: probe },
    { line: box.x0, from: box.y0, to: box.y1, along: "y", out: -probe },
    { line: box.x1, from: box.y0, to: box.y1, along: "y", out: probe },
  ];
  let wallLength = 0, openings = 0;
  for (const s of sides) {
    const cuts = uniq([s.from, s.to, ...d.rooms.flatMap((o) => (s.along === "x" ? [o.x, o.x + o.w] : [o.y, o.y + o.d]))].filter((v) => v >= s.from - EPS && v <= s.to + EPS));
    for (let i = 0; i + 1 < cuts.length; i++) {
      const mid = (cuts[i] + cuts[i + 1]) / 2;
      if (s.along === "x" ? isWall(d, mid, s.line + s.out) : isWall(d, s.line + s.out, mid)) wallLength += cuts[i + 1] - cuts[i];
    }
    for (const o of d.openings) {
      const h = openingRect(d, o);
      if (!h) continue;
      const [a0, a1, b0, b1] = s.along === "x" ? [h.x0, h.x1, h.y0, h.y1] : [h.y0, h.y1, h.x0, h.x1];
      const touches = s.out < 0 ? Math.abs(b1 - s.line) < 0.011 : Math.abs(b0 - s.line) < 0.011;
      if (touches) openings += Math.max(0, Math.min(a1, s.to) - Math.max(a0, s.from)) * o.height;
    }
  }
  return { id: r.id, name: r.name, floor: cm(r.w * r.d), wallLength: cm(wallLength), openings: cm(openings), walls: cm(Math.max(0, wallLength * d.height - openings)) };
}

/** Ce qui rendrait le plan ou ses quantités faux. */
export function drawingIssues(d: DrawingData): string[] {
  const out: string[] = [];
  d.rooms.forEach((a, i) => d.rooms.slice(i + 1).forEach((b) => {
    if (Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x) > 0.005 && Math.min(a.y + a.d, b.y + b.d) - Math.max(a.y, b.y) > 0.005) out.push(`« ${a.name} » et « ${b.name} » se chevauchent`);
  }));
  const spans: { o: Opening; r: Rect }[] = [];
  for (const o of d.openings) {
    const room = d.rooms.find((r) => r.id === o.roomId);
    const r = openingRect(d, o);
    if (!room || !r) continue;
    const name = `${o.kind === "door" ? "Porte" : "Fenêtre"} de « ${room.name} » (${SIDES[o.side].toLowerCase()})`;
    if (o.offset + o.width > (o.side === "n" || o.side === "s" ? room.w : room.d) + EPS) out.push(`${name} : dépasse du mur`);
    if (o.sill + o.height > d.height + EPS) out.push(`${name} : plus haute que le mur`);
    if (!isWall(d, (r.x0 + r.x1) / 2, (r.y0 + r.y1) / 2)) out.push(`${name} : il n'y a pas de mur à cet endroit`);
    if (spans.some((s) => Math.min(s.r.x1, r.x1) - Math.max(s.r.x0, r.x0) > EPS && Math.min(s.r.y1, r.y1) - Math.max(s.r.y0, r.y0) > EPS)) out.push(`${name} : chevauche une autre ouverture`);
    spans.push({ o, r });
  }
  return out;
}

export function bounds(d: DrawingData): Rect {
  const pts = d.networks.flatMap((n) => [...n.points, ...(n.source ? [n.source] : [])]);
  const xs = [...d.rooms.flatMap((r) => [r.x - d.wall, r.x + r.w + d.wall]), ...pts.map((p) => p.x)];
  const ys = [...d.rooms.flatMap((r) => [r.y - d.wall, r.y + r.d + d.wall]), ...pts.map((p) => p.y)];
  return xs.length ? { x0: Math.min(...xs), y0: Math.min(...ys), x1: Math.max(...xs), y1: Math.max(...ys) } : { x0: 0, y0: 0, x1: 10, y1: 7 };
}

/** Place une pièce à droite de la dernière, un mur entre les deux ; nouvelle rangée au-delà de 12 m. */
export function placeRoom(d: DrawingData, w: number, h: number): { x: number; y: number } {
  const last = d.rooms.at(-1);
  if (!last) return { x: 0, y: 0 };
  const x = cm(last.x + last.w + d.wall);
  const free = (px: number, py: number) => !d.rooms.some((r) => Math.min(px + w, r.x + r.w) - Math.max(px, r.x) > -d.wall + EPS && Math.min(py + h, r.y + r.d) - Math.max(py, r.y) > -d.wall + EPS);
  if (x + w <= 12 && free(x, last.y)) return { x, y: last.y };
  return { x: Math.min(...d.rooms.map((r) => r.x)), y: cm(Math.max(...d.rooms.map((r) => r.y + r.d)) + d.wall) };
}

/** « Séjour 5,20 x 4,10 », une pièce par ligne. Une ligne incomprise est signalée, jamais ignorée en silence. */
export function parseRooms(text: string): { rooms: { name: string; length: number; width: number }[]; bad: string[] } {
  const rooms: { name: string; length: number; width: number }[] = [], bad: string[] = [];
  for (const line of text.split("\n").map((l) => l.trim()).filter(Boolean)) {
    const m = line.match(/^(.*?)[\s:;,]*(\d+(?:[.,]\d+)?)\s*m?\s*(?:x|×|\*|par|sur)\s*(\d+(?:[.,]\d+)?)\s*m?\.?$/i);
    const n = (s: string) => Number(s.replace(",", "."));
    if (m && n(m[2]) >= 0.3 && n(m[3]) >= 0.3 && n(m[2]) <= 100 && n(m[3]) <= 100) rooms.push({ name: m[1].trim().slice(0, 80) || `Pièce ${rooms.length + 1}`, length: n(m[2]), width: n(m[3]) });
    else bad.push(line);
  }
  return { rooms, bad };
}

/** Aimante une pièce déplacée : mur commun ou bords alignés avec ses voisines (15 cm). */
export function snapRoom(d: DrawingData, room: Room, x: number, y: number): { x: number; y: number } {
  const near = (v: number, list: number[]) => list.reduce((best, c) => (Math.abs(c - v) < Math.abs(best - v) && Math.abs(c - v) <= 0.15 ? c : best), Infinity);
  const others = d.rooms.filter((r) => r.id !== room.id);
  const sx = near(x, others.flatMap((r) => [r.x, r.x + r.w - room.w, r.x + r.w + d.wall, r.x - room.w - d.wall, r.x + r.w, r.x - room.w]));
  const sy = near(y, others.flatMap((r) => [r.y, r.y + r.d - room.d, r.y + r.d + d.wall, r.y - room.d - d.wall, r.y + r.d, r.y - room.d]));
  const grid = (v: number) => Math.round(v * 20) / 20;
  return { x: cm(Number.isFinite(sx) ? sx : grid(x)), y: cm(Number.isFinite(sy) ? sy : grid(y)) };
}

// ---------- Réseaux ----------

export interface Route {
  segments: { x0: number; y0: number; x1: number; y1: number }[];
  /** Longueur totale, montées et descentes comprises. */
  length: number;
  /** Trajet le plus long depuis le départ (perte de charge, pente d'évacuation). */
  longest: number;
}
/** Traverser une pièce coûte plus que suivre un mur : le tracé longe les murs sauf si le détour devient trop long. */
const CROSS = 4;

/**
 * Tracé le plus court à angles droits. Tronc commun : l'appareil le plus proche du réseau déjà posé est raccordé en premier,
 * et ainsi de suite (approximation reconnue de l'arbre le plus court, en général à quelques % du meilleur).
 */
export function routeNetwork(d: DrawingData, n: Network, mode = n.mode): Route | null {
  if (!n.source || !n.points.length) return null;
  const half = d.wall / 2;
  const all = [n.source, ...n.points];
  const xs = uniq([...all.map((p) => p.x), ...d.rooms.flatMap((r) => [r.x - half, r.x + r.w + half])]);
  const ys = uniq([...all.map((p) => p.y), ...d.rooms.flatMap((r) => [r.y - half, r.y + r.d + half])]);
  const W = xs.length, N = W * ys.length;
  const at = (list: number[], v: number) => list.findIndex((c) => Math.abs(c - v) <= EPS * 2);
  const node = (p: { x: number; y: number }) => at(ys, p.y) * W + at(xs, p.x);
  const weight = (i: number, k: number) => {
    const [x0, y0, x1, y1] = [xs[i % W], ys[Math.floor(i / W)], xs[k % W], ys[Math.floor(k / W)]];
    const len = Math.abs(x1 - x0) + Math.abs(y1 - y0);
    return { len, cost: len * (n.path === "direct" || isWall(d, (x0 + x1) / 2, (y0 + y1) / 2) ? 1 : CROSS) };
  };
  const next = (i: number) => [i % W ? i - 1 : -1, i % W < W - 1 ? i + 1 : -1, i - W, i + W < N ? i + W : -1].filter((k) => k >= 0);

  const source = node(n.source);
  const fromSource = new Map<number, number>([[source, 0]]);
  const edges = new Map<string, Route["segments"][number]>();
  let run = 0;
  /** Plus court chemin depuis tout le réseau déjà posé jusqu'au premier des appareils demandés. */
  const reach = (starts: Iterable<number>, targets: Set<number>) => {
    const dist = new Float64Array(N).fill(Infinity), prev = new Int32Array(N).fill(-1), done = new Uint8Array(N);
    const heap: [number, number][] = [];
    const push = (c: number, i: number) => {
      heap.push([c, i]);
      for (let k = heap.length - 1; k > 0; ) {
        const p = (k - 1) >> 1;
        if (heap[p][0] <= heap[k][0]) break;
        [heap[p], heap[k]] = [heap[k], heap[p]];
        k = p;
      }
    };
    const pop = () => {
      const top = heap[0], last = heap.pop()!;
      if (heap.length) {
        heap[0] = last;
        for (let k = 0; ; ) {
          const l = 2 * k + 1, m = l + 1 < heap.length && heap[l + 1][0] < heap[l][0] ? l + 1 : l;
          if (m >= heap.length || heap[m][0] >= heap[k][0]) break;
          [heap[m], heap[k]] = [heap[k], heap[m]];
          k = m;
        }
      }
      return top;
    };
    for (const s of starts) { dist[s] = 0; push(0, s); }
    while (heap.length) {
      const [, i] = pop();
      if (done[i]) continue;
      done[i] = 1;
      if (targets.has(i)) {
        const path = [i];
        while (prev[path[0]] >= 0) path.unshift(prev[path[0]]);
        return path;
      }
      for (const k of next(i)) {
        const c = dist[i] + weight(i, k).cost;
        if (c < dist[k] - 1e-9) { dist[k] = c; prev[k] = i; push(c, k); }
      }
    }
    return null;
  };
  let longest = 0;
  const lay = (path: number[]) => {
    let far = fromSource.get(path[0]) ?? 0;
    for (let i = 0; i + 1 < path.length; i++) {
      const { len } = weight(path[i], path[i + 1]);
      far += len;
      run += len;
      if (mode === "tree") fromSource.set(path[i + 1], far);
      const [a, b] = [Math.min(path[i], path[i + 1]), Math.max(path[i], path[i + 1])];
      edges.set(`${a}-${b}`, { x0: xs[a % W], y0: ys[Math.floor(a / W)], x1: xs[b % W], y1: ys[Math.floor(b / W)] });
    }
    longest = Math.max(longest, far);
  };
  const left = new Set(n.points.map(node));
  if (mode === "tree") {
    left.delete(source);
    while (left.size) {
      const path = reach(fromSource.keys(), left);
      if (!path) return null;
      left.delete(path.at(-1)!);
      // Un appareil traversé par le tracé est raccordé au passage.
      path.forEach((i) => left.delete(i));
      lay(path);
    }
  } else {
    for (const p of n.points) {
      const path = reach([source], new Set([node(p)]));
      if (!path) return null;
      lay(path);
    }
  }
  return { segments: [...edges.values()], length: cm(run + n.rise * n.points.length), longest: cm(longest + n.rise) };
}

// ---------- Métré ----------

const len = (n: number) => n.toLocaleString("fr-FR", { maximumFractionDigits: 2 });

/** Ouvrages repris dans un métré. Les réseaux restent « à vérifier » : le tracé est une proposition. */
export function drawingTakeoff(d: DrawingData): TakeoffItem[] {
  const items: TakeoffItem[] = [];
  const add = (i: Omit<TakeoffItem, "id">) => void items.push({ id: `dessin-${items.length + 1}`, ...i });
  for (const r of d.rooms) {
    const q = roomQuantities(d, r);
    add({ kind: "floor", label: `Sol ${r.name}`.slice(0, 200), values: { length: r.w, width: r.d, waste: 10 }, ...(d.wells?.some((w) => w.x0 < r.x + r.w && w.x1 > r.x && w.y0 < r.y + r.d && w.y1 > r.y) && { check: "Vide de l'escalier compris dans la surface : à déduire" }) });
    if (q.wallLength > 0) add({ kind: "wall", label: `Murs ${r.name}`.slice(0, 200), values: { length: q.wallLength, height: d.height, deduct: q.openings, faces: 1, waste: 0 } });
  }
  const groups = new Map<string, number>();
  for (const o of d.openings) if (d.rooms.some((r) => r.id === o.roomId)) {
    const key = `${o.kind === "door" ? "Porte" : "Fenêtre"} ${len(o.width)} × ${len(o.height)} m`;
    groups.set(key, (groups.get(key) ?? 0) + 1);
  }
  for (const [label, quantity] of groups) add({ kind: "count", label, values: { quantity }, unit: "u" });
  const equipment = new Map<string, number>();
  for (const i of d.items) if ("equip" in ITEMS[i.kind] && d.rooms.some((r) => r.id === i.roomId)) equipment.set(ITEMS[i.kind].label, (equipment.get(ITEMS[i.kind].label) ?? 0) + 1);
  for (const [label, quantity] of equipment) add({ kind: "count", label, values: { quantity }, unit: "u", check: "Compté d'après les équipements posés sur le plan : vérifiez le nombre et le modèle" });
  for (const n of d.networks) {
    const route = routeNetwork(d, n);
    if (route && route.length > 0) add({ kind: "count", label: `${NETWORKS[n.kind].label} : longueur du réseau`, values: { quantity: route.length }, unit: "ml", check: `Tracé proposé, ${n.points.length} appareil(s) : confirmez le passage sur place` });
  }
  return items;
}
