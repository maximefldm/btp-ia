import { cm, openingRect, type DrawingData, type Room, type Side, type Well } from "./drawing";
export type { Room } from "./drawing";

/**
 * Meubles et équipements d'un plan : dimensions courantes en mètres, symboles du plan 2D, ameublement automatique.
 * Repère d'un objet : centre, largeur sur x, profondeur sur y, dos vers le haut. `x` et `y` partent de l'angle haut gauche de la pièce,
 * pour que les meubles suivent la pièce quand on la déplace.
 */
export type Angle = 0 | 90 | 180 | 270;
export interface Item { id: string; roomId: string; kind: ItemKind; x: number; y: number; angle: Angle; w: number; d: number }

interface Def {
  label: string;
  group: Group;
  w: number;
  d: number;
  h: number;
  /** Hauteur du dessous au-dessus du sol. */
  z?: number;
  /** Se pose dos au mur. */
  wall?: boolean;
  /** Repris dans le métré, quantité à vérifier. */
  equip?: boolean;
  /** Place libre à garder devant pour s'en servir. */
  front?: number;
  /** Se place au-dessus ou au-dessous d'autres objets (tapis, plafonnier, meuble haut) : ne gêne pas. */
  layer?: "floor" | "high" | "ceiling";
}
export const GROUPS = { bath: "Salle d'eau", kitchen: "Cuisine", living: "Séjour", bed: "Chambre et bureau", tech: "Chauffage et électricité", other: "Autres" } as const;
type Group = keyof typeof GROUPS;
const define = <K extends string>(x: Record<K, Def>) => x;
export const ITEMS = define({
  basin: { label: "Lavabo", group: "bath", w: 0.6, d: 0.46, h: 0.85, wall: true, equip: true, front: 0.6 },
  basin2: { label: "Double vasque", group: "bath", w: 1.2, d: 0.48, h: 0.85, wall: true, equip: true, front: 0.6 },
  handbasin: { label: "Lave-mains", group: "bath", w: 0.4, d: 0.25, h: 0.85, wall: true, equip: true, front: 0.45 },
  wc: { label: "WC", group: "bath", w: 0.38, d: 0.66, h: 0.8, wall: true, equip: true, front: 0.55 },
  shower: { label: "Douche", group: "bath", w: 0.9, d: 0.9, h: 2, wall: true, equip: true, front: 0.55 },
  bath: { label: "Baignoire", group: "bath", w: 1.7, d: 0.75, h: 0.57, wall: true, equip: true, front: 0.55 },
  towel: { label: "Sèche-serviettes", group: "bath", w: 0.5, d: 0.1, h: 1.3, z: 0.5, wall: true, equip: true, front: 0.3 },
  washer: { label: "Lave-linge", group: "bath", w: 0.6, d: 0.6, h: 0.85, wall: true, front: 0.6 },
  sink: { label: "Évier", group: "kitchen", w: 0.8, d: 0.62, h: 0.92, wall: true, equip: true, front: 0.8 },
  base: { label: "Meuble bas", group: "kitchen", w: 0.6, d: 0.62, h: 0.92, wall: true, front: 0.8 },
  hob: { label: "Four et plaque", group: "kitchen", w: 0.6, d: 0.62, h: 0.92, wall: true, front: 0.8 },
  dishwasher: { label: "Lave-vaisselle", group: "kitchen", w: 0.6, d: 0.62, h: 0.92, wall: true, front: 0.8 },
  fridge: { label: "Réfrigérateur", group: "kitchen", w: 0.6, d: 0.66, h: 2, wall: true, front: 0.8 },
  upper: { label: "Meuble haut", group: "kitchen", w: 0.6, d: 0.35, h: 0.72, z: 1.45, wall: true, layer: "high" },
  hood: { label: "Hotte", group: "kitchen", w: 0.6, d: 0.45, h: 0.6, z: 1.6, wall: true, layer: "high" },
  island: { label: "Îlot central", group: "kitchen", w: 1.8, d: 0.9, h: 0.92 },
  sofa: { label: "Canapé", group: "living", w: 2.1, d: 0.92, h: 0.8, front: 0.35 },
  corner: { label: "Canapé d'angle", group: "living", w: 2.6, d: 1.65, h: 0.8, front: 0.35 },
  armchair: { label: "Fauteuil", group: "living", w: 0.8, d: 0.82, h: 0.8, front: 0.3 },
  coffee: { label: "Table basse", group: "living", w: 1.1, d: 0.6, h: 0.38 },
  tv: { label: "Meuble TV", group: "living", w: 1.7, d: 0.4, h: 1.25, wall: true, front: 0.6 },
  table6: { label: "Table, 6 chaises", group: "living", w: 1.8, d: 1.8, h: 0.75 },
  table4: { label: "Table, 4 chaises", group: "living", w: 1.2, d: 1.7, h: 0.75 },
  shelf: { label: "Bibliothèque", group: "living", w: 1, d: 0.34, h: 2, wall: true, front: 0.5 },
  sideboard: { label: "Buffet", group: "living", w: 1.6, d: 0.5, h: 0.94, wall: true, front: 0.6 },
  floorlamp: { label: "Lampadaire", group: "living", w: 0.35, d: 0.35, h: 1.5 },
  rug: { label: "Tapis", group: "living", w: 2.4, d: 1.7, h: 0.012, layer: "floor" },
  bed: { label: "Lit double", group: "bed", w: 1.7, d: 2.08, h: 1.05, wall: true, front: 0.6 },
  bed1: { label: "Lit simple", group: "bed", w: 0.98, d: 1.98, h: 0.95, wall: true, front: 0.5 },
  bedside: { label: "Table de chevet", group: "bed", w: 0.45, d: 0.4, h: 0.5, wall: true },
  wardrobe: { label: "Armoire", group: "bed", w: 1.6, d: 0.6, h: 2.2, wall: true, front: 0.7 },
  dresser: { label: "Commode", group: "bed", w: 1, d: 0.45, h: 0.85, wall: true, front: 0.6 },
  desk: { label: "Bureau et chaise", group: "bed", w: 1.3, d: 1.1, h: 0.75, wall: true, front: 0.2 },
  radiator: { label: "Radiateur", group: "tech", w: 1, d: 0.1, h: 0.6, z: 0.12, wall: true, equip: true, front: 0.12 },
  socket: { label: "Prise", group: "tech", w: 0.08, d: 0.02, h: 0.08, z: 0.25, wall: true, equip: true, layer: "high" },
  switch: { label: "Interrupteur", group: "tech", w: 0.08, d: 0.02, h: 0.08, z: 1.05, wall: true, equip: true, layer: "high" },
  light: { label: "Plafonnier", group: "tech", w: 0.45, d: 0.45, h: 0.1, equip: true, layer: "ceiling" },
  heater: { label: "Ballon d'eau chaude", group: "tech", w: 0.55, d: 0.57, h: 1.3, z: 0.9, wall: true, equip: true, front: 0.5 },
  panel: { label: "Tableau électrique", group: "tech", w: 0.36, d: 0.12, h: 0.7, z: 1.1, wall: true, equip: true, front: 0.7 },
  spot: { label: "Spot encastré", group: "tech", w: 0.09, d: 0.09, h: 0.02, equip: true, layer: "ceiling" },
  plant: { label: "Plante", group: "other", w: 0.45, d: 0.45, h: 1.35 },
  art: { label: "Cadre", group: "other", w: 0.9, d: 0.04, h: 0.6, z: 1.4, wall: true, layer: "high" },
  mirror: { label: "Miroir", group: "other", w: 0.7, d: 0.04, h: 0.7, z: 1.2, wall: true, layer: "high" },
  clock: { label: "Horloge", group: "other", w: 0.45, d: 0.04, h: 0.45, z: 1.6, wall: true, layer: "high" },
  basket: { label: "Paniers", group: "other", w: 0.75, d: 0.36, h: 0.38, wall: true },
  pouf: { label: "Pouf", group: "living", w: 0.65, d: 0.65, h: 0.42 },
  shoes: { label: "Meuble d'entrée", group: "other", w: 0.9, d: 0.28, h: 0.95, wall: true, front: 0.6 },
  rack: { label: "Étagère de rangement", group: "other", w: 1, d: 0.4, h: 1.9, wall: true, front: 0.6 },
  car: { label: "Voiture", group: "other", w: 1.8, d: 4.3, h: 1.5 },
  // Escaliers : ils montent vers la droite (droit), ou vers le fond puis reviennent à droite (demi-tour).
  stairs: { label: "Escalier droit", group: "other", w: 3.6, d: 0.95, h: 2.6, equip: true },
  stairs2: { label: "Escalier demi-tour", group: "other", w: 1.95, d: 2.6, h: 2.6, equip: true },
});
export type ItemKind = "basin" | "basin2" | "handbasin" | "wc" | "shower" | "bath" | "towel" | "washer" | "sink" | "base" | "hob" | "dishwasher" | "fridge" | "upper" | "hood" | "island" | "sofa" | "corner" | "armchair" | "coffee" | "tv" | "table6" | "table4" | "shelf" | "sideboard" | "floorlamp" | "rug" | "bed" | "bed1" | "bedside" | "wardrobe" | "dresser" | "desk" | "radiator" | "socket" | "switch" | "light" | "heater" | "panel" | "plant" | "art" | "spot" | "mirror" | "clock" | "basket" | "pouf" | "shoes" | "rack" | "car" | "stairs" | "stairs2";
export const def = (k: ItemKind): Def => ITEMS[k];
export const isStairs = (k: ItemKind) => k === "stairs" || k === "stairs2";

/** Style des meubles, des bois et des tissus, pour toute la maison. */
export type StyleKind = "modern" | "wood" | "metal";
export const STYLES: Record<StyleKind, string> = { modern: "Contemporain", wood: "Bois clair", metal: "Noir et métal" };

// ---------- Usage et finitions d'une pièce, d'après son nom ----------

export type Use = "bath" | "wc" | "kitchen" | "living" | "dining" | "bedroom" | "office" | "hall" | "laundry" | "garage" | "dressing" | "outside" | "other";
export type FloorKind = "parquet" | "tile" | "stone" | "concrete" | "deck";
export type WallKind = "white" | "warm" | "sage" | "blue" | "terracotta" | "tile";
export const FLOORS: Record<FloorKind, string> = { parquet: "Parquet", tile: "Carrelage clair", stone: "Carrelage gris", concrete: "Béton", deck: "Terrasse bois" };
export const WALLS: Record<WallKind, string> = { white: "Peinture blanche", warm: "Peinture lin", sage: "Peinture sauge", blue: "Peinture bleu gris", terracotta: "Peinture terre cuite", tile: "Faïence" };
/** Teinte de chaque sol sur le plan 2D. */
export const FLOOR_TINT: Record<FloorKind, string> = { parquet: "#fbf4ea", tile: "#f6f7f8", stone: "#eef0f2", concrete: "#f0f0f0", deck: "#f7eee3" };

const plain = (s: string) => s.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
const USES: [Use, RegExp][] = [
  ["outside", /terrasse|balcon|loggia|patio|jardin/],
  ["garage", /garage|carport|parking/],
  ["bath", /bain|douche|\bsdb\b|\bsde\b|salle d.?eau/],
  ["wc", /\bw\.?c\b|toilette/],
  ["laundry", /buanderie|lingerie|cellier|chaufferie|local technique|cave|debarras|atelier|stock/],
  ["dressing", /dressing|penderie|placard/],
  ["kitchen", /cuisine|kitchenette/],
  ["living", /sejour|salon|piece (?:a|de) vie|living/],
  ["dining", /salle a manger/],
  ["bedroom", /chambre|suite|dortoir/],
  ["office", /bureau|cabinet|reunion/],
  ["hall", /entree|couloir|degagement|palier|\bhall\b/],
];
export function roomUses(name: string): Use[] {
  const n = plain(name);
  const found = USES.filter(([, re]) => re.test(n)).map(([u]) => u);
  return found.length ? found : ["other"];
}
export function finishes(r: Room): { floor: FloorKind; wall: WallKind } {
  const [u] = roomUses(r.name);
  const floor: FloorKind = u === "outside" ? "deck" : u === "garage" || u === "laundry" ? "concrete" : u === "bath" || u === "wc" ? "stone" : u === "kitchen" || u === "hall" ? "tile" : "parquet";
  const wall: WallKind = u === "bath" ? "tile" : u === "bedroom" ? "blue" : u === "living" || u === "dining" ? "warm" : u === "office" ? "sage" : "white";
  return { floor: r.floor ?? floor, wall: r.paint ?? wall };
}

// ---------- Géométrie ----------

type Rect = { x0: number; y0: number; x1: number; y1: number };
const hit = (a: Rect, b: Rect, gap = 0.005) => Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0) > gap && Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0) > gap;
const within = (a: Rect, w: number, d: number) => a.x0 > -0.005 && a.y0 > -0.005 && a.x1 < w + 0.005 && a.y1 < d + 0.005;
const flat = (a: Angle) => a === 0 || a === 180;
/** Point du repère de l'objet vers le repère de sa pièce. */
export function turn(i: { x: number; y: number; angle: Angle }, x: number, y: number): [number, number] {
  const [c, s] = ({ 0: [1, 0], 90: [0, 1], 180: [-1, 0], 270: [0, -1] } as const)[i.angle];
  return [i.x + x * c - y * s, i.y + x * s + y * c];
}
/** Emprise au sol, dans le repère de la pièce. `front` ajoute la place à garder devant. */
export function footprint(i: { x: number; y: number; angle: Angle; w: number; d: number }, front = 0): Rect {
  const [ax, ay] = turn(i, -i.w / 2, -i.d / 2), [bx, by] = turn(i, i.w / 2, i.d / 2 + front);
  return { x0: Math.min(ax, bx), y0: Math.min(ay, by), x1: Math.max(ax, bx), y1: Math.max(ay, by) };
}
const BACK: Record<Side, Angle> = { n: 0, e: 90, s: 180, w: 270 };
const ALL_SIDES: Side[] = ["n", "e", "s", "w"];
/** Objet dos à un mur, `along` mesuré depuis l'angle haut ou gauche. */
function against(r: Room, side: Side, along: number, w: number, d: number) {
  const angle = BACK[side];
  if (side === "n") return { x: along, y: d / 2, angle, w, d };
  if (side === "s") return { x: along, y: r.d - d / 2, angle, w, d };
  if (side === "w") return { x: d / 2, y: along, angle, w, d };
  return { x: r.w - d / 2, y: along, angle, w, d };
}
const sideLength = (r: Room, s: Side) => (s === "n" || s === "s" ? r.w : r.d);

interface Gap { id: string; side: Side; a0: number; a1: number; kind: "door" | "window"; sill: number }
/** Portes et fenêtres qui donnent dans une pièce, celles des pièces voisines comprises. */
export function roomGaps(d: DrawingData, r: Room): Gap[] {
  const out: Gap[] = [];
  for (const o of d.openings) {
    const q = openingRect(d, o);
    if (!q) continue;
    const near = (a: number, b: number) => Math.abs(a - b) < 0.011;
    const x = [Math.max(q.x0, r.x) - r.x, Math.min(q.x1, r.x + r.w) - r.x], y = [Math.max(q.y0, r.y) - r.y, Math.min(q.y1, r.y + r.d) - r.y];
    const side: Side | null = x[1] - x[0] > 0.05 ? (near(q.y1, r.y) ? "n" : near(q.y0, r.y + r.d) ? "s" : null) : y[1] - y[0] > 0.05 ? (near(q.x1, r.x) ? "w" : near(q.x0, r.x + r.w) ? "e" : null) : null;
    if (side) out.push({ id: o.id, side, a0: (side === "n" || side === "s" ? x : y)[0], a1: (side === "n" || side === "s" ? x : y)[1], kind: o.kind, sill: o.sill });
  }
  return out;
}
/** Passage à laisser libre derrière une porte : largeur de la porte sur 90 cm. */
const doorZone = (r: Room, g: Gap, depth = 0.9, inset = 0): Rect => footprint(against(r, g.side, (g.a0 + g.a1) / 2, Math.max(0.1, g.a1 - g.a0 - 2 * inset), depth));

// ---------- Ameublement automatique ----------

type Spot = Omit<Item, "id" | "roomId" | "kind">;
class Filler {
  readonly items: { kind: ItemKind; at: Spot }[] = [];
  private readonly taken: { rect: Rect; zone: Rect; layer?: Def["layer"] }[] = [];
  doors: Rect[];
  /** Escaliers et vides de la pièce : rien ne s'y pose, ni au mur ni au plafond. */
  private readonly holes: Rect[];
  constructor(readonly r: Room, readonly gaps: Gap[], existing: Item[] = [], wells: Well[] = []) {
    this.doors = gaps.filter((g) => g.kind === "door").map((g) => doorZone(r, g));
    for (const i of existing) if (!isStairs(i.kind)) this.taken.push({ rect: footprint(i), zone: footprint(i, def(i.kind).front ?? 0), layer: def(i.kind).layer });
    const own = (q: Rect): Rect => ({ x0: q.x0 - r.x, y0: q.y0 - r.y, x1: q.x1 - r.x, y1: q.y1 - r.y });
    const inside = (q: Rect) => q.x1 > 0 && q.y1 > 0 && q.x0 < r.w && q.y0 < r.d;
    const stairs = existing.filter((i) => isStairs(i.kind));
    const voids = wells.map(own).filter(inside);
    this.holes = [...stairs.map((i) => footprint(i)), ...voids];
    for (const rect of [...this.holes, ...stairs.map(stairStart), ...wells.map((w) => own(w.exit)).filter(inside)]) this.taken.push({ rect, zone: rect });
    // Au mur au-dessus d'un vide, on ne pourrait rien atteindre.
    for (const rect of this.holes) for (const layer of ["high", "floor"] as const) this.taken.push({ rect, zone: rect, layer });
  }
  /** Milieu de la pièce, écarté des escaliers et des vides. */
  lampSpot() {
    const { r } = this, free = (x: number, y: number) => this.holes.every((q) => Math.max(q.x0 - x, x - q.x1, q.y0 - y, y - q.y1) > 0.35);
    let best = { x: r.w / 2, y: r.d / 2 }, top = free(best.x, best.y) ? Infinity : -Infinity;
    if (top < 0) for (let x = 0.4; x < r.w - 0.3; x += 0.1) for (let y = 0.4; y < r.d - 0.3; y += 0.1) if (free(x, y)) {
      const room = Math.min(x, y, r.w - x, r.d - y, ...this.holes.map((q) => Math.max(q.x0 - x, x - q.x1, q.y0 - y, y - q.y1)));
      if (room > top) { top = room; best = { x: cm(x), y: cm(y) }; }
    }
    return best;
  }
  has(...k: ItemKind[]) { return this.items.some((i) => k.includes(i.kind)); }
  put(kind: ItemKind, at: Spot) {
    this.items.push({ kind, at: { ...at, x: cm(at.x), y: cm(at.y), w: cm(at.w), d: cm(at.d) } });
    this.taken.push({ rect: footprint(at), zone: footprint(at, def(kind).front ?? 0), layer: def(kind).layer });
  }
  /** Un objet haut ne se met pas devant une fenêtre. */
  window(kind: ItemKind, side: Side, a0: number, a1: number) {
    const top = (def(kind).z ?? 0) + def(kind).h;
    return this.gaps.some((g) => g.kind === "window" && g.side === side && Math.min(a1, g.a1) - Math.max(a0, g.a0) > 0.03 && top > g.sill + 0.02);
  }
  free(kind: ItemKind, at: Spot, margin = 0) {
    const { layer, front = 0 } = def(kind);
    const rect = footprint(at), zone = footprint(at, front);
    if (!within(rect, this.r.w, this.r.d) || (front && !within(zone, this.r.w, this.r.d))) return false;
    const wide = { x0: rect.x0 - margin, y0: rect.y0 - margin, x1: rect.x1 + margin, y1: rect.y1 + margin };
    if (!layer && this.doors.some((z) => hit(z, rect))) return false;
    return !this.taken.some((t) => t.layer === layer && (hit(t.rect, wide) || (!layer && (hit(t.zone, rect) || hit(t.rect, zone)))));
  }
  /** Meilleure place dos au mur. `score` : plus haut est meilleur ; null refuse la place. */
  wall(kind: ItemKind, score: (s: { side: Side; along: number; len: number; ends: number }) => number | null = ({ ends }) => -ends, w = def(kind).w, d = def(kind).d, pad = 0): boolean {
    let best: Spot | null = null, top = -Infinity;
    for (const side of ALL_SIDES) {
      const len = sideLength(this.r, side);
      const steps = new Set<number>([w / 2 + pad, len - w / 2 - pad, len / 2]);
      for (const g of this.gaps) if (g.side === side) for (const v of [g.a0 - w / 2 - pad - 0.05, g.a1 + w / 2 + pad + 0.05, (g.a0 + g.a1) / 2]) steps.add(v);
      for (let a = w / 2; a <= len - w / 2; a += 0.1) steps.add(a);
      for (const a of steps) {
        if (a - w / 2 < -0.001 || a + w / 2 > len + 0.001) continue;
        if (this.gaps.some((g) => g.kind === "door" && g.side === side && Math.min(a + w / 2, g.a1) - Math.max(a - w / 2, g.a0) > 0)) continue;
        if (this.window(kind, side, a - w / 2, a + w / 2)) continue;
        const at = against(this.r, side, a, w, d);
        if (!this.free(kind, at, 0) || (pad && !this.free(kind, { ...at, w: w + 2 * pad }, 0))) continue;
        const s = score({ side, along: a, len, ends: Math.min(a - w / 2, len - a - w / 2) });
        if (s != null && s > top + 1e-6) { top = s; best = at; }
      }
    }
    if (best) this.put(kind, best);
    return !!best;
  }
  /** Au milieu de la plus grande place libre. */
  middle(kind: ItemKind, margin: number, w = def(kind).w, d = def(kind).d): boolean {
    let best: Spot | null = null, top = 0;
    for (const angle of [0, 90] as Angle[]) for (let x = 0.1; x < this.r.w; x += 0.1) for (let y = 0.1; y < this.r.d; y += 0.1) {
      const at = { x, y, angle, w, d }, q = footprint(at);
      if (!within({ x0: q.x0 - margin, y0: q.y0 - margin, x1: q.x1 + margin, y1: q.y1 + margin }, this.r.w, this.r.d) || !this.free(kind, at, margin)) continue;
      const room = Math.min(q.x0, q.y0, this.r.w - q.x1, this.r.d - q.y1, ...this.taken.filter((t) => !t.layer).map((t) => Math.max(t.rect.x0 - q.x1, q.x0 - t.rect.x1, t.rect.y0 - q.y1, q.y0 - t.rect.y1)));
      if (room > top) { top = room; best = at; }
    }
    if (best) this.put(kind, best);
    return !!best;
  }
  overlapsWindow(side: Side, along: number, w: number) {
    return this.gaps.some((g) => g.kind === "window" && g.side === side && Math.min(along + w / 2, g.a1) - Math.max(along - w / 2, g.a0) > 0.1);
  }
  /** Objet accroché au mur, jamais devant une fenêtre ni un meuble haut. */
  hang(kind: ItemKind, w = def(kind).w, score: (s: { side: Side; along: number; ends: number }) => number = ({ ends }) => Math.min(ends, 1)) {
    const low = def(kind).z ?? 0;
    return this.wall(kind, (s) => {
      const spot = footprint(against(this.r, s.side, s.along, w + 0.1, 0.3));
      return this.items.some((i) => !["rug", "light", "spot"].includes(i.kind) && (i.kind === "tv" || (def(i.kind).z ?? 0) + def(i.kind).h > low - 0.02) && hit(footprint(i.at), spot)) ? null : score(s);
    }, w);
  }
  radiator() {
    for (const w of [1, 0.6]) if (this.wall("radiator", ({ side, along, ends }) => (this.overlapsWindow(side, along, w) ? 5 : 0) + (this.gaps.some((g) => g.kind === "window" && g.side === side && Math.abs((g.a0 + g.a1) / 2 - along) < 0.06) ? 2 : 0) - ends * 0.1, w)) return;
  }

  kitchen(max = 7) {
    const { r } = this;
    // Pour chaque mur, les longueurs sans porte ni passage.
    let best: { side: Side; from: number; n: number; flip: boolean; score: number } | null = null;
    const line = (n: number): ItemKind[] => n <= 2 ? (["sink", "hob"] as ItemKind[]).slice(0, n) : n === 3 ? ["fridge", "sink", "hob"] : n === 4 ? ["fridge", "sink", "base", "hob"] : ["fridge", "dishwasher", "sink", "base", "hob", ...Array<ItemKind>(n - 5).fill("base")];
    for (const side of ALL_SIDES) for (let n = Math.min(max, Math.floor((sideLength(r, side) + 0.001) / 0.6)); n >= 2; n--) for (let from = 0; from + n * 0.6 <= sideLength(r, side) + 0.001; from += 0.1) for (const flip of [false, true]) {
      const kinds = flip ? line(n).reverse() : line(n);
      const ok = kinds.every((k, i) => {
        const a = from + (i + 0.5) * 0.6;
        return this.free(k, against(r, side, a, 0.6, def(k).d)) && !this.window(k, side, a - 0.3, a + 0.3) && !this.gaps.some((g) => g.kind === "door" && g.side === side && Math.min(a + 0.3, g.a1) - Math.max(a - 0.3, g.a0) > 0);
      });
      if (!ok) continue;
      const sink = from + (kinds.indexOf("sink") + 0.5) * 0.6;
      const score = Math.min(n, 6) * 2 + (this.overlapsWindow(side, sink, 0.3) ? 1.5 : 0) - Math.min(from, sideLength(r, side) - from - n * 0.6);
      if (!best || score > best.score + 1e-6) best = { side, from, n, flip, score };
    }
    if (!best) return;
    const kinds = best.flip ? line(best.n).reverse() : line(best.n);
    kinds.forEach((k, i) => {
      const a = best.from + (i + 0.5) * 0.6;
      this.put(k, against(r, best.side, a, 0.6, def(k).d));
      const high: ItemKind | null = k === "hob" ? "hood" : k === "fridge" ? null : "upper";
      if (high && !this.overlapsWindow(best.side, a, 0.6)) this.put(high, against(r, best.side, a, 0.6, def(high).d));
    });
  }

  lounge() {
    const { r } = this;
    let best: { tv: Spot; sofa: Spot; score: number; side: Side; gap: number } | null = null;
    for (const side of ALL_SIDES) {
      const len = sideLength(r, side), deep = side === "n" || side === "s" ? r.d : r.w;
      for (const sw of [2.1, 1.6]) for (let a = sw / 2; a <= len - sw / 2 + 0.001; a += 0.1) {
        const tv = against(r, side, a, 1.7, 0.4);
        if (!this.free("tv", tv) || this.gaps.some((g) => g.kind === "door" && g.side === side && Math.min(a + 0.85, g.a1) - Math.max(a - 0.85, g.a0) > 0)) continue;
        // Canapé contre le mur d'en face, ou à 3 m de la télévision dans une pièce profonde.
        for (const back of deep > 4.8 ? [deep - 0.46, 3.6] : [deep - 0.46]) {
          const opposite = { n: "s", s: "n", e: "w", w: "e" } as const;
          const o = opposite[side];
          const sofa = { ...against(r, o, a, sw, 0.92) };
          const shift = deep - 0.46 - back;
          if (o === "s") sofa.y -= shift; else if (o === "n") sofa.y += shift; else if (o === "e") sofa.x -= shift; else sofa.x += shift;
          const gap = back - 0.46 - 0.4;
          if (gap < 1.3 || gap > 4.4 || !this.free("sofa", sofa) || (shift > 0 && shift < 0.8)) continue;
          const score = (sw > 2 ? 3 : 0) - (this.overlapsWindow(side, a, 1.7) ? 4 : 0) - (shift === 0 && this.window("sofa", o, a - sw / 2, a + sw / 2) ? 1 : 0) - Math.abs(gap - 2.4) - Math.abs(a - len / 2) * (shift ? 0.2 : 0.6) - (shift ? 0.3 : 0);
          if (!best || score > best.score + 1e-6) best = { tv, sofa, score, side, gap };
        }
      }
    }
    if (!best) {
      if (!this.wall("sofa", ({ ends }) => ends * 0.2, 1.6)) this.wall("armchair");
      return;
    }
    const { tv, sofa, side, gap } = best;
    this.put("tv", tv);
    this.put("sofa", sofa);
    // Table basse à 35 cm du canapé.
    const [x, y] = turn(sofa, 0, sofa.d / 2 + 0.36 + 0.3);
    const low = { x, y, angle: sofa.angle, w: Math.min(1.1, sofa.w * 0.55), d: 0.6 };
    if (gap > 1.6) this.put("coffee", low);
    const [cx, cy] = turn(sofa, 0, sofa.d / 2 + 0.6);
    const rug = { x: cx, y: cy, angle: sofa.angle, w: Math.min(2.6, sofa.w + 0.5), d: Math.min(1.7, gap) };
    if (within(footprint(rug), r.w, r.d)) this.put("rug", rug);
    if (!this.overlapsWindow(({ n: "s", s: "n", e: "w", w: "e" } as const)[side], flat(sofa.angle) ? sofa.x : sofa.y, 0.9)) {
      const deep = flat(sofa.angle) ? r.d : r.w;
      const o = ({ n: "s", s: "n", e: "w", w: "e" } as const)[side];
      const near = o === "n" ? sofa.y : o === "s" ? deep - sofa.y : o === "w" ? sofa.x : deep - sofa.x;
      if (near < 0.5) this.put("art", against(r, o, flat(sofa.angle) ? sofa.x : sofa.y, 1.1, 0.04));
    }
    if (gap > 1.9) for (const s of [1, -1]) {
      const [ax, ay] = turn(sofa, s * (sofa.w / 2 + 0.25), sofa.d / 2 + 0.95);
      const chair = { x: ax, y: ay, angle: ((sofa.angle + (s > 0 ? 90 : 270)) % 360) as Angle, w: 0.8, d: 0.82 };
      if (this.free("armchair", { ...chair })) { this.put("armchair", chair); break; }
    }
    // Rien ne se met entre le canapé et la télévision.
    const [vx, vy] = turn(sofa, 0, sofa.d / 2 + gap / 2);
    const view = footprint({ x: vx, y: vy, angle: sofa.angle, w: 1.4, d: gap });
    this.taken.push({ rect: view, zone: view });
  }

  furnish(d: DrawingData) {
    const { r } = this;
    const uses = roomUses(r.name), area = r.w * r.d;
    const is = (u: Use) => uses.includes(u);
    const others = d.rooms.filter((x) => x.id !== r.id).flatMap((x) => roomUses(x.name));
    const corner = ({ ends }: { ends: number }) => -ends;
    if (is("kitchen")) this.kitchen(is("living") || is("dining") ? 6 : 7);
    if (is("bath")) {
      const big = area >= 5.5;
      const tub = area >= 4.2 && this.wall("bath", corner);
      if (!tub || area >= 7.5) { if (!this.wall("shower", corner)) this.wall("shower", corner, 0.8, 0.8); }
      if (!(big && this.wall("basin2", ({ ends }) => Math.min(ends, 0.6)))) this.wall("basin", ({ ends }) => Math.min(ends, 0.3));
      if (!others.includes("wc") || is("wc")) this.wall("wc", corner, 0.38, 0.66, 0.18);
      this.wall("towel", ({ ends }) => -ends);
      if (!others.includes("laundry") && area >= 6) this.wall("washer", corner);
    } else if (is("wc")) {
      const place = () => this.wall("wc", ({ side, along, len }) => -Math.abs(along - len / 2) + (this.gaps.some((g) => g.kind === "door" && g.side === ({ n: "s", s: "n", e: "w", w: "e" } as const)[side]) ? 2 : 0), 0.38, 0.66, 0.12);
      // Dans un WC étroit la porte s'ouvre vers l'extérieur : le passage à garder est plus court.
      if (!place()) {
        this.doors = this.gaps.filter((g) => g.kind === "door").map((g) => doorZone(r, g, 0.55, 0.12));
        place();
      }
      this.wall("handbasin", corner);
    }
    if (is("living")) this.lounge();
    if (is("bedroom")) {
      const child = /enfant|bebe|ami/.test(plain(r.name));
      const headed = (w: number) => ({ side, along, len }: { side: Side; along: number; len: number }) => -Math.abs(along - len / 2) - (this.overlapsWindow(side, along, w) ? 1.5 : 0) - (this.gaps.some((g) => g.kind === "door" && g.side === side) ? 0.8 : 0);
      const double = !child && area >= 8.5 && (this.wall("bed", headed(1.7), 1.7, 2.08, 0.5) || this.wall("bed", ({ ends }) => -ends, 1.5, 2.02));
      if (!double) this.wall("bed1", ({ ends }) => -ends);
      const bed = this.items.find((i) => i.kind === "bed" || i.kind === "bed1")?.at;
      if (bed) {
        const side = ALL_SIDES.find((s) => BACK[s] === bed.angle)!, along = flat(bed.angle) ? bed.x : bed.y;
        for (const s of double ? [1, -1] : [1, -1].slice(0, 1)) {
          const at = against(r, side, along + s * (bed.w / 2 + 0.26), 0.45, 0.4);
          if (this.free("bedside", at)) this.put("bedside", at);
        }
        if (double && !this.overlapsWindow(side, along, 1.1)) this.put("art", against(r, side, along, 1.1, 0.04));
        const [x, y] = turn(bed, 0, 0.55);
        const rug = { x, y, angle: bed.angle, w: bed.w + 0.9, d: 1.6 };
        if (within(footprint(rug), r.w, r.d)) this.put("rug", rug);
      }
      for (const w of [2, 1.6, 1.2, 0.8]) if (this.wall("wardrobe", corner, w)) break;
      if (area >= 11) this.wall("desk", ({ side, along, ends }) => (this.overlapsWindow(side, along, 1.3) ? 1 : 0) - ends * 0.2);
      if (area >= 14) this.wall("dresser", ({ ends }) => Math.min(ends, 0.5));
    }
    if (is("office") || is("other")) {
      if (area >= 4) this.wall("desk", ({ side, along, ends }) => (this.overlapsWindow(side, along, 1.3) ? 1 : 0) - ends * 0.2);
      this.wall("shelf", corner);
    }
    if (is("hall")) {
      this.wall("shoes", corner);
      const low = this.items.find((i) => i.kind === "shoes")?.at;
      // Miroir au-dessus du meuble, sinon à la meilleure place libre.
      if (low) { const side = ALL_SIDES.find((s) => BACK[s] === low.angle)!; if (!this.window("mirror", side, (flat(low.angle) ? low.x : low.y) - 0.35, (flat(low.angle) ? low.x : low.y) + 0.35)) this.put("mirror", against(r, side, flat(low.angle) ? low.x : low.y, 0.7, 0.04)); }
      const long = Math.max(r.w, r.d), wide = Math.min(r.w, r.d);
      if (wide >= 1.15 && long >= 2.2) this.put("rug", { x: r.w / 2, y: r.d / 2, angle: r.w >= r.d ? 0 : 90, w: Math.min(2.4, long - 1.2), d: Math.min(0.8, wide - 0.45) });
    }
    if (is("laundry")) {
      this.wall("washer", corner);
      this.wall("heater", corner);
      this.wall("rack", corner);
    }
    if (is("dressing")) for (let k = 0; k < 4; k++) for (const w of [2, 1.6, 1.2, 0.8]) if (this.wall("wardrobe", corner, w)) break;
    if (is("garage")) {
      this.middle("car", 0.35);
      this.wall("rack", corner);
    }
    if (is("dining") || is("outside") || (is("living") && area >= 18) || (is("kitchen") && area >= 9)) {
      if (!this.middle("table6", 0.3)) this.middle("table4", 0.25);
    }
    if (is("living") && area >= 16) this.wall("shelf", corner);
    if (is("living") || is("office") || is("outside")) this.wall("plant", corner);
    if (is("living")) {
      const low = this.items.find((i) => i.kind === "coffee")?.at;
      // Pouf en bout de table basse, là où il reste de la place.
      if (low) for (const s of [-1, 1]) {
        const [x, y] = turn(low, s * (low.w / 2 + 0.65), 0.1), at = { x, y, angle: low.angle, w: 0.65, d: 0.65 };
        if (this.free("pouf", at)) { this.put("pouf", at); break; }
      }
    }
    if ((is("living") && area >= 14) || is("bedroom") || (is("bath") && area >= 5)) this.wall("basket", corner);
    if (is("bath") && area >= 4) {
      const low = this.items.find((i) => i.kind === "basin" || i.kind === "basin2")?.at;
      if (low) { const [x, y] = turn(low, 0, low.d / 2 + 0.32), mat = { x, y, angle: low.angle, w: Math.max(0.8, low.w * 0.8), d: 0.5 }; if (within(footprint(mat), r.w, r.d)) this.put("rug", mat); }
    }
    if ((is("living") && area >= 16) || is("dining") || is("office")) this.hang("art", 1.1);
    if (is("kitchen") && area >= 8) this.hang("clock");
    if (!is("outside") && !is("garage") && !is("bath") && !is("wc") && !is("dressing") && !is("laundry") && area >= 5) this.radiator();
    if (!is("outside")) this.put("light", { ...this.lampSpot(), angle: 0, w: 0.45, d: 0.45 });
  }
}

/** On doit pouvoir aller d'une porte à l'autre et jusqu'aux escaliers : les meubles qui barrent le chemin sont retirés, les moins utiles d'abord. */
function passable(r: Room, f: Filler, stairs: Item[], wells: Well[]): Filler["items"] {
  const own = (q: Rect): Rect => ({ x0: q.x0 - r.x, y0: q.y0 - r.y, x1: q.x1 - r.x, y1: q.y1 - r.y }), mid = (q: Rect) => [(q.x0 + q.x1) / 2, (q.y0 + q.y1) / 2] as const;
  const ends = [...f.gaps.filter((g) => g.kind === "door").map((g) => { const a = (g.a0 + g.a1) / 2, k = 0.35; return g.side === "n" ? [a, k] : g.side === "s" ? [a, r.d - k] : g.side === "w" ? [k, a] : [r.w - k, a]; }), ...stairs.map((i) => mid(stairStart(i))), ...wells.map((w) => mid(own(w.exit)))].filter(([x, y]) => x > 0 && y > 0 && x < r.w && y < r.d);
  if (ends.length < 2) return f.items;
  const step = 0.1, body = 0.25, nx = Math.floor(r.w / step), ny = Math.floor(r.d / step), holes = [...stairs.map((i) => footprint(i)), ...wells.map(own).map((q) => ({ x0: q.x0 - 0.06, y0: q.y0 - 0.06, x1: q.x1 + 0.06, y1: q.y1 + 0.06 }))];
  const open = (list: Filler["items"]) => {
    const solid = [...holes, ...list.filter((i) => !def(i.kind).layer && (def(i.kind).z ?? 0) < 1.5).map((i) => footprint(i.at))], seen = new Uint8Array(nx * ny), at = ([x, y]: readonly number[]) => Math.min(ny - 1, Math.floor(y / step)) * nx + Math.min(nx - 1, Math.floor(x / step));
    const queue = [at(ends[0])];
    seen[queue[0]] = 1;
    for (let q = 0; q < queue.length; q++) {
      const i = queue[q] % nx, j = (queue[q] - i) / nx;
      for (const [a, b] of [[i + 1, j], [i - 1, j], [i, j + 1], [i, j - 1]]) {
        const k = b * nx + a, x = (a + 0.5) * step, y = (b + 0.5) * step;
        if (a < 0 || b < 0 || a >= nx || b >= ny || seen[k] || x < body || y < body || x > r.w - body || y > r.d - body) continue;
        if (solid.some((s) => Math.hypot(Math.max(s.x0 - x, 0, x - s.x1), Math.max(s.y0 - y, 0, y - s.y1)) < body)) continue;
        seen[k] = 1;
        queue.push(k);
      }
    }
    return ends.filter((e) => { const k = at(e); return [0, 1, -1, 2, -2].some((a) => [0, nx, -nx, 2 * nx, -2 * nx].some((b) => seen[k + a + b])); }).length;
  };
  let items = f.items, best = open(items);
  if (best === ends.length) return items;
  for (const kind of ["pouf", "plant", "floorlamp", "basket", "armchair", "coffee", "shoes", "dresser", "shelf", "sideboard", "desk", "table4", "table6", "wardrobe", "tv", "sofa", "corner"] as ItemKind[]) {
    for (const one of items.filter((i) => i.kind === kind)) {
      const less = items.filter((i) => i !== one), n = open(less);
      if (n > best) { items = less; best = n; }
      if (best === ends.length) return items;
    }
  }
  // Un seul meuble ne suffisait pas : on retire les petits meubles, puis on s'arrête là.
  const bare = items.filter((i) => !["pouf", "plant", "floorlamp", "basket", "armchair", "coffee"].includes(i.kind));
  return open(bare) > best ? bare : items;
}

/** Meuble une pièce d'après son nom, sa taille, ses portes et ses fenêtres. Même pièce, même résultat : les derniers calculs sont gardés. */
const done = new Map<string, Filler["items"]>();
export function furnishRoom(d: DrawingData, r: Room): Item[] {
  const gaps = roomGaps(d, r), stairs = d.items.filter((i) => i.roomId === r.id && isStairs(i.kind)), wells = (d.wells ?? []).filter((q) => hit(q, { x0: r.x, y0: r.y, x1: r.x + r.w, y1: r.y + r.d }));
  const key = JSON.stringify([r.w, r.d, r.name, stairs.map((i) => footprint(i)).concat(stairs.map(stairStart)), wells.length ? [r.x, r.y, wells] : 0, gaps.map((g) => [g.side, cm(g.a0), cm(g.a1), g.kind, g.sill]), d.rooms.filter((x) => x.id !== r.id).flatMap((x) => roomUses(x.name)).filter((u) => u === "wc" || u === "laundry")]);
  let items = done.get(key);
  if (!items) {
    const f = new Filler(r, gaps, stairs, wells);
    f.furnish(d);
    // Rien au-dessus du vide ni sur l'escalier, tapis compris.
    const holes = [...stairs.map((i) => footprint(i)), ...wells.map((w) => ({ x0: w.x0 - r.x, y0: w.y0 - r.y, x1: w.x1 - r.x, y1: w.y1 - r.y }))];
    items = passable(r, f, stairs, wells).filter((i) => !holes.some((h) => hit(h, footprint(i.at))));
    if (done.size > 300) done.clear();
    done.set(key, items);
  }
  return items.map(({ kind, at }, i) => ({ id: `${r.id}:${i + 1}`, roomId: r.id, kind, ...at }));
}
/** Remeuble les pièces encore en ameublement automatique ; celles que la personne a arrangées ne bougent pas. */
export function refurnish(d: DrawingData): DrawingData {
  const auto = d.rooms.filter((r) => r.auto);
  if (!auto.length) return d;
  const ids = new Set(auto.map((r) => r.id));
  return { ...d, items: [...d.items.filter((i) => !ids.has(i.roomId) || isStairs(i.kind)), ...auto.flatMap((r) => furnishRoom(d, r))] };
}
/** Plan enregistré avant l'arrivée des meubles : il est meublé à l'ouverture. */
export function withItems(d: Omit<DrawingData, "items"> & { items?: Item[] }): DrawingData {
  if (d.items) return d as DrawingData;
  return refurnish({ ...d, items: [], rooms: d.rooms.map((r) => ({ ...r, auto: true })) });
}

/** Ajoute un objet à la meilleure place libre de la pièce, sinon au centre. */
export function addItem(d: DrawingData, r: Room, kind: ItemKind, id: string): Item {
  const f = new Filler(r, roomGaps(d, r), d.items.filter((i) => i.roomId === r.id), d.wells);
  const k = def(kind);
  if (!(k.wall ? f.wall(kind) : k.layer || !f.middle(kind, 0.1))) f.put(kind, { x: r.w / 2, y: r.d / 2, angle: 0, w: k.w, d: k.d });
  return { id, roomId: r.id, kind, ...f.items[f.items.length - 1].at };
}

/** Pose un objet contre le mur demandé, à l'endroit libre le plus proche de `offset` (distance depuis l'angle haut ou gauche) ou du milieu. null : pas de place. */
export function placeItem(d: DrawingData, r: Room, i: Pick<Item, "id" | "kind" | "w" | "d">, side: Side, offset?: number): Item | null {
  const f = new Filler(r, roomGaps(d, r), d.items.filter((o) => o.roomId === r.id && o.id !== i.id), d.wells), want = offset ?? sideLength(r, side) / 2;
  if (!f.wall(i.kind, (s) => (s.side === side ? -Math.abs(s.along - want) : null), i.w, i.d)) return null;
  return { id: i.id, roomId: r.id, kind: i.kind, ...f.items[0].at };
}

/**
 * Comme placeItem, mais si le mur est déjà pris, ce qui gêne va contre un autre mur : « mets le lavabo à gauche » déplace aussi la baignoire.
 * Rend les meubles de la pièce changés de place, l'objet demandé en premier. null : même ainsi, rien ne tient.
 */
export function makeRoom(d: DrawingData, r: Room, i: Pick<Item, "id" | "kind" | "w" | "d">, side: Side, offset?: number): Item[] | null {
  const direct = placeItem(d, r, i, side, offset);
  if (direct) return [direct];
  const others = d.items.filter((o) => o.roomId === r.id && o.id !== i.id && !def(o.kind).layer && !isStairs(o.kind));
  const far = (o: Item) => { const q = footprint(o); return side === "n" ? q.y0 : side === "s" ? r.d - q.y1 : side === "w" ? q.x0 : r.w - q.x1; };
  const close = others.sort((a, b) => far(a) - far(b)).slice(0, 6);
  const groups = [...close.map((o) => [o]), ...close.flatMap((a, k) => close.slice(k + 1).map((b) => [a, b]))];
  for (const moved of groups) {
    let left: DrawingData = { ...d, items: d.items.filter((o) => o.id !== i.id && !moved.includes(o)) };
    const first = placeItem(left, r, i, side, offset);
    if (!first) continue;
    left = { ...left, items: [...left.items, first] };
    const out = [first];
    // Les plus encombrants d'abord : ils ont le moins de choix.
    for (const o of [...moved].sort((a, b) => b.w * b.d - a.w * a.d)) {
      const at = ALL_SIDES.map((x) => placeItem(left, r, o, x)).find(Boolean);
      if (!at) break;
      left = { ...left, items: [...left.items, at] };
      out.push(at);
    }
    if (out.length === moved.length + 1) return out;
  }
  return null;
}

/** Déplace un objet : dans la pièce sous le pointeur, dos au mur s'il s'y pose, aligné sur ses voisins (10 cm). `x`, `y` : position dans le plan. */
export function moveItem(d: DrawingData, i: Item, x: number, y: number): Item {
  const own = d.rooms.find((r) => r.id === i.roomId);
  const r = d.rooms.find((o) => x >= o.x && x <= o.x + o.w && y >= o.y && y <= o.y + o.d) ?? own;
  if (!r) return i;
  let at: Item = { ...i, roomId: r.id, x: x - r.x, y: y - r.y };
  if (def(i.kind).wall) {
    const [side, far] = ([["n", at.y], ["s", r.d - at.y], ["w", at.x], ["e", r.w - at.x]] as [Side, number][]).sort((a, b) => a[1] - b[1])[0];
    if (far < i.d / 2 + 0.35) at = { ...at, angle: BACK[side], ...((p) => ({ x: p.x, y: p.y }))(against(r, side, side === "n" || side === "s" ? at.x : at.y, i.w, i.d)) };
  }
  const q = footprint(at), w = q.x1 - q.x0, h = q.y1 - q.y0;
  const near = d.items.filter((o) => o.id !== i.id && o.roomId === r.id && def(o.kind).layer === def(i.kind).layer).map((o) => footprint(o));
  const snap = (v: number, list: number[]) => {
    const c = list.reduce((b, n) => (Math.abs(n - v) < Math.abs(b - v) ? n : b), Infinity);
    return Math.abs(c - v) <= 0.1 ? c : Math.round(v * 20) / 20;
  };
  const clamp = (v: number, size: number, max: number) => (size > max ? (max - size) / 2 : Math.min(Math.max(v, 0), max - size));
  const x0 = clamp(snap(q.x0, [0, r.w - w, ...near.flatMap((n) => [n.x1, n.x0 - w, n.x0, n.x1 - w])]), w, r.w);
  const y0 = clamp(snap(q.y0, [0, r.d - h, ...near.flatMap((n) => [n.y1, n.y0 - h, n.y0, n.y1 - h])]), h, r.d);
  return { ...at, x: cm(x0 + w / 2), y: cm(y0 + h / 2) };
}
/** Tourne d'un quart de tour, sans sortir de la pièce. */
export function rotateItem(d: DrawingData, i: Item): Item {
  const at = { ...i, angle: ((i.angle + 90) % 360) as Angle };
  const r = d.rooms.find((o) => o.id === i.roomId);
  return r ? keepIn(r, at) : at;
}
export function keepIn(r: Room, i: Item): Item {
  const q = footprint(i), hw = (q.x1 - q.x0) / 2, hd = (q.y1 - q.y0) / 2;
  return { ...i, x: cm(hw * 2 > r.w ? r.w / 2 : Math.min(Math.max(i.x, hw), r.w - hw)), y: cm(hd * 2 > r.d ? r.d / 2 : Math.min(Math.max(i.y, hd), r.d - hd)) };
}
/** Pièce redimensionnée : les meubles gardent leur distance au mur le plus proche. */
export function resizeItems(before: Room, after: Room, items: Item[]): Item[] {
  const dw = after.w - before.w, dd = after.d - before.d;
  if (!dw && !dd) return items;
  return items.map((i) => (i.roomId !== after.id ? i : keepIn(after, { ...i, x: i.x > before.w / 2 ? i.x + dw : i.x, y: i.y > before.d / 2 ? i.y + dd : i.y })));
}

/** Marche de départ : place à garder devant, dans le repère de la pièce. */
export function stairStart(i: Pick<Item, "kind" | "x" | "y" | "angle" | "w" | "d">): Rect {
  const deep = 0.8, [x, y, w, d] = i.kind === "stairs" ? [-i.w / 2 - deep / 2, 0, deep, i.d] : [-i.w / 4, i.d / 2 + deep / 2, i.w / 2, deep];
  const [cx, cy] = turn(i, x, y);
  return footprint({ x: cx, y: cy, angle: i.angle, w, d });
}
/** Vide d'un escalier dans le plancher du dessus, dans le repère du plan. */
export function wellOf(i: Item, r: Room): Well {
  const deep = 0.9, move = (q: Rect): Rect => ({ x0: q.x0 + r.x, y0: q.y0 + r.y, x1: q.x1 + r.x, y1: q.y1 + r.y }), hole = move(footprint(i));
  const [x, y, w, d] = i.kind === "stairs" ? [i.w / 2 + deep / 2, 0, deep, i.d] : [i.w / 4, i.d / 2 + deep / 2, i.w / 2, deep];
  const [cx, cy] = turn(i, x, y), exit = move(footprint({ x: cx, y: cy, angle: i.angle, w, d }));
  const side: Side = Math.abs(exit.x0 - hole.x1) < 0.01 ? "e" : Math.abs(exit.x1 - hole.x0) < 0.01 ? "w" : Math.abs(exit.y0 - hole.y1) < 0.01 ? "s" : "n";
  return { id: i.id, ...hole, exit, open: { side, ...(side === "n" || side === "s" ? { a0: exit.x0, a1: exit.x1 } : { a0: exit.y0, a1: exit.y1 }) } };
}

/** Remarques sur les meubles : elles n'empêchent ni le métré ni le PDF. */
export function furnitureNotes(d: DrawingData): string[] {
  const out: string[] = [];
  for (const r of d.rooms) {
    const items = d.items.filter((i) => i.roomId === r.id && !def(i.kind).layer);
    const zones = roomGaps(d, r).filter((g) => g.kind === "door").map((g) => doorZone(r, g, 0.35, 0.12));
    for (const i of items) if (zones.some((z) => hit(z, footprint(i), 0.02))) out.push(`${def(i.kind).label} devant une porte (${r.name})`);
    items.forEach((a, k) => items.slice(k + 1).forEach((b) => {
      if (hit(footprint(a), footprint(b), 0.03)) out.push(`${def(a.kind).label} et ${def(b.kind).label.toLowerCase()} se chevauchent (${r.name})`);
    }));
  }
  return out;
}

/** Place de l'étiquette d'une pièce : près du centre, en cachant le moins de meubles possible. */
export function labelSpot(d: DrawingData, r: Room, w: number, h: number): { x: number; y: number } {
  const taken = d.items.filter((i) => i.roomId === r.id && def(i.kind).layer !== "high").map((i) => ({ t: footprint(i), weight: def(i.kind).layer ? 1 : 5 }));
  for (const s of doorSwings(d)) {
    const [xs, ys] = [0, 1].map((k) => [s.hinge[k], s.open[k], s.closed[k]].map((v) => v - (k ? r.y : r.x)));
    taken.push({ t: { x0: Math.min(...xs), x1: Math.max(...xs), y0: Math.min(...ys), y1: Math.max(...ys) }, weight: 2 });
  }
  for (const v of d.wells ?? []) taken.push({ t: { x0: v.x0 - r.x, x1: v.x1 - r.x, y0: v.y0 - r.y, y1: v.y1 - r.y }, weight: 5 });
  let best = { x: r.w / 2, y: r.d / 2 }, top = Infinity;
  for (let x = w / 2 + 0.05; x <= r.w - w / 2 - 0.05; x += 0.1) for (let y = h / 2 + 0.05; y <= r.d - h / 2 - 0.05; y += 0.1) {
    const q = { x0: x - w / 2, y0: y - h / 2, x1: x + w / 2, y1: y + h / 2 };
    let cost = Math.hypot(x - r.w / 2, y - r.d / 2) * 0.25;
    for (const { t, weight } of taken) cost += (weight * Math.max(0, Math.min(q.x1, t.x1) - Math.max(q.x0, t.x0)) * Math.max(0, Math.min(q.y1, t.y1) - Math.max(q.y0, t.y0))) / (w * h);
    if (cost < top) { top = cost; best = { x, y }; }
  }
  return { x: r.x + best.x, y: r.y + best.y };
}

// ---------- Symboles du plan 2D ----------

export type Shape =
  | { t: "rect"; x: number; y: number; w: number; h: number; r?: number; soft?: boolean }
  | { t: "oval"; x: number; y: number; rx: number; ry: number; soft?: boolean }
  | { t: "line"; x0: number; y0: number; x1: number; y1: number };
/** Dessin vu de dessus, dans le repère de l'objet. `soft` : trait seul, sans fond. */
export function symbol({ kind, w, d }: Pick<Item, "kind" | "w" | "d">): Shape[] {
  const L = -w / 2, T = -d / 2;
  const rect = (x: number, y: number, rw: number, h: number, r = 0.02, soft = false): Shape => ({ t: "rect", x, y, w: Math.max(rw, 0.005), h: Math.max(h, 0.005), r, soft });
  const oval = (x: number, y: number, rx: number, ry: number, soft = false): Shape => ({ t: "oval", x, y, rx, ry, soft });
  const line = (x0: number, y0: number, x1: number, y1: number): Shape => ({ t: "line", x0, y0, x1, y1 });
  const all = rect(L, T, w, d);
  const chair = (x: number, y: number) => rect(x - 0.21, y - 0.21, 0.42, 0.42, 0.08);
  switch (kind) {
    case "basin": case "handbasin": return [all, oval(0, d * 0.06, w * 0.36, d * 0.3), oval(0, T + d * 0.12, 0.02, 0.02)];
    case "basin2": return [all, oval(-w / 4, d * 0.06, w * 0.17, d * 0.3), oval(w / 4, d * 0.06, w * 0.17, d * 0.3)];
    case "wc": return [rect(L, T, w, 0.18, 0.03), oval(0, T + 0.18 + (d - 0.18) / 2, w * 0.47, (d - 0.18) / 2), oval(0, T + 0.2 + (d - 0.18) / 2, w * 0.3, (d - 0.18) * 0.34)];
    case "shower": return [all, line(L, T, -L, -T), line(-L, T, L, -T), oval(0, 0, 0.06, 0.06)];
    case "bath": return [all, rect(L + 0.07, T + 0.07, w - 0.14, d - 0.14, d * 0.32), oval(L + 0.25, 0, 0.03, 0.03)];
    case "washer": return [all, oval(0, 0.03, w * 0.32, w * 0.32), line(L, T + 0.1, -L, T + 0.1)];
    case "sink": return [all, rect(L + w * 0.1, T + 0.12, w * 0.46, d - 0.24, 0.05), line(L + w * 0.66, T + 0.14, L + w * 0.66, -T - 0.14), line(L + w * 0.78, T + 0.14, L + w * 0.78, -T - 0.14), line(L + w * 0.9, T + 0.14, L + w * 0.9, -T - 0.14)];
    case "hob": return [all, ...[-1, 1].flatMap((a) => [-1, 1].map((b) => oval(a * w * 0.22, b * d * 0.2, a * b > 0 ? 0.1 : 0.075, a * b > 0 ? 0.1 : 0.075)))];
    case "dishwasher": return [all, line(L, -T - 0.06, -L, -T - 0.06), line(L, T, -L, -T)];
    case "fridge": return [all, line(L, T, -L, -T), line(-L, T, L, -T)];
    case "base": case "island": return [all, line(L, -T - 0.04, -L, -T - 0.04)];
    case "upper": case "hood": return [rect(L, T, w, d, 0, true)];
    case "sofa": { const n = w > 1.9 ? 3 : 2, a = 0.18; return [all, rect(L, T, w, 0.22, 0.05), rect(L, T, a, d, 0.05), rect(-L - a, T, a, d, 0.05), ...Array.from({ length: n }, (_, i) => rect(L + a + (i * (w - 2 * a)) / n, T + 0.22, (w - 2 * a) / n, d - 0.24, 0.05))]; }
    case "corner": { const s = 0.92, a = 0.2; return [rect(L, T, w, s, 0.05), rect(-L - s, T, s, d, 0.05), rect(L, T, w, 0.22, 0.05), rect(-L - 0.22, T, 0.22, d, 0.05), rect(L, T, a, s, 0.05), line(L + a + (w - s - a) / 2, T + 0.22, L + a + (w - s - a) / 2, T + s), line(-L - s, T + 0.22, -L - s, T + s), line(-L - s, T + s, -L - 0.22, T + s)]; }
    case "armchair": return [all, rect(L, T, w, 0.2, 0.05), rect(L, T, 0.16, d, 0.05), rect(-L - 0.16, T, 0.16, d, 0.05)];
    case "coffee": return [rect(L, T, w, d, 0.06), rect(L + 0.05, T + 0.05, w - 0.1, d - 0.1, 0.04, true)];
    case "tv": return [all, rect(-w * 0.36, T + 0.08, w * 0.72, 0.06, 0.01)];
    case "table6": case "table4": { const n = kind === "table6" ? 3 : 2, t = d - 0.85; return [...Array.from({ length: n }, (_, i) => L + (w * (i + 0.5)) / n).flatMap((x) => [chair(x, T + 0.21), chair(x, -T - 0.21)]), rect(L, -t / 2, w, t, 0.04)]; }
    case "shelf": case "rack": case "wardrobe": case "dresser": case "sideboard": case "shoes": return [all, ...(kind === "wardrobe" ? [line(L, 0, -L, 0), ...Array.from({ length: Math.floor(w / 0.16) }, (_, i) => line(L + 0.1 + i * 0.16, T + 0.12, L + 0.06 + i * 0.16, -T - 0.12))] : [line(L, T, -L, -T)])];
    case "rug": return [rect(L, T, w, d, 0.03, true), rect(L + 0.1, T + 0.1, w - 0.2, d - 0.2, 0.02, true)];
    case "bed": case "bed1": { const n = kind === "bed" ? 2 : 1, pw = (w - 0.12 - 0.08 * (n - 1)) / n; return [all, rect(L, T, w, 0.06, 0.01), ...Array.from({ length: n }, (_, i) => rect(L + 0.06 + i * (pw + 0.08), T + 0.12, pw, 0.42, 0.08)), line(L, T + 0.68, -L, T + 0.68), line(L, T + 0.86, -L, T + 0.86)]; }
    case "bedside": return [all, oval(0, 0, 0.11, 0.11)];
    case "floorlamp": return [oval(0, 0, w / 2, d / 2), oval(0, 0, w / 5, d / 5), line(L * 0.7, T * 0.7, -L * 0.7, -T * 0.7), line(-L * 0.7, T * 0.7, L * 0.7, -T * 0.7)];
    case "desk": return [chair(0, -T - 0.24), rect(L, T, w, d - 0.5), rect(-0.3, T + 0.08, 0.6, 0.05, 0.01)];
    case "light": return [oval(0, 0, w / 2, d / 2, true), line(L * 0.7, T * 0.7, -L * 0.7, -T * 0.7), line(-L * 0.7, T * 0.7, L * 0.7, -T * 0.7)];
    case "spot": return [oval(0, 0, w / 2, d / 2, true), oval(0, 0, w / 5, d / 5)];
    case "stairs": { const n = 15; return [all, ...Array.from({ length: n - 1 }, (_, i) => line(L + ((i + 1) * w) / n, T, L + ((i + 1) * w) / n, -T)), line(L + 0.12, 0, -L - 0.12, 0), line(-L - 0.3, -0.12, -L - 0.12, 0), line(-L - 0.3, 0.12, -L - 0.12, 0)]; }
    case "stairs2": { const n = 7, land = w / 2, run = d - land; return [all, line(0, T + land, 0, -T), line(L, T + land, -L, T + land), ...Array.from({ length: n - 1 }, (_, i) => -T - ((i + 1) * run) / n).map((y) => line(L, y, -L, y)), line(L / 2, -T - 0.12, L / 2, T + land / 2), line(L / 2, T + land / 2, -L / 2, T + land / 2), line(-L / 2, T + land / 2, -L / 2, -T - 0.12), line(-L / 2 - 0.12, -T - 0.3, -L / 2, -T - 0.12), line(-L / 2 + 0.12, -T - 0.3, -L / 2, -T - 0.12)]; }
    case "pouf": return [rect(L, T, w, d, 0.1), rect(L + 0.08, T + 0.08, w - 0.16, d - 0.16, 0.08, true)];
    case "basket": return [oval(-w * 0.27, 0, w * 0.22, d * 0.46), oval(w * 0.13, 0, w * 0.17, d * 0.38), oval(w * 0.39, 0, w * 0.1, d * 0.26)];
    case "socket": return [oval(0, 0.05, 0.07, 0.07), line(-0.07, 0.05, 0.07, 0.05)];
    case "switch": return [oval(0, 0.04, 0.05, 0.05), line(0.03, 0.08, 0.14, 0.2)];
    case "heater": return [oval(0, 0, w / 2, d / 2), oval(0, 0, w / 3, d / 3)];
    case "radiator": case "towel": return [all, ...Array.from({ length: Math.max(1, Math.floor(w / 0.1) - 1) }, (_, i) => line(L + (i + 1) * 0.1, T, L + (i + 1) * 0.1, -T))];
    case "panel": return [all, line(L, -T, -L, T)];
    case "plant": return [oval(0, 0, w / 2, d / 2), ...[0, 1, 2, 3, 4, 5].map((i) => line(0, 0, cm(Math.cos((i * Math.PI) / 3) * w * 0.42), cm(Math.sin((i * Math.PI) / 3) * d * 0.42))), oval(0, 0, w / 6, d / 6)];
    case "car": return [rect(L, T, w, d, 0.4), rect(L + 0.15, T + d * 0.26, w - 0.3, d * 0.16, 0.12), rect(L + 0.18, T + d * 0.76, w - 0.36, d * 0.1, 0.1), rect(L + 0.15, T + d * 0.42, w - 0.3, d * 0.34, 0.06)];
    default: return [all];
  }
}
/** Contour d'un objet en un seul tracé SVG (vignettes). `r` : sa pièce. */
export function itemPath(i: Item, r: Room): string {
  const p = (x: number, y: number) => turn(i, x, y).map((v, k) => cm(v + (k ? r.y : r.x))).join(" ");
  return symbol(i).map((s) => {
    if (s.t === "line") return `M${p(s.x0, s.y0)}L${p(s.x1, s.y1)}`;
    if (s.t === "rect") return `M${p(s.x, s.y)}L${p(s.x + s.w, s.y)}L${p(s.x + s.w, s.y + s.h)}L${p(s.x, s.y + s.h)}Z`;
    const [rx, ry] = flat(i.angle) ? [s.rx, s.ry] : [s.ry, s.rx];
    return `M${p(s.x - s.rx, s.y)}A${cm(rx)} ${cm(ry)} 0 0 1 ${p(s.x + s.rx, s.y)}A${cm(rx)} ${cm(ry)} 0 0 1 ${p(s.x - s.rx, s.y)}`;
  }).join("");
}
/** Ordre de dessin : tapis, meubles, puis ce qui est au-dessus. */
export const byLayer = (items: Item[]) => {
  const o = (i: Item) => ({ floor: 0, none: 1, high: 2, ceiling: 3 })[def(i.kind).layer ?? "none"];
  return [...items].sort((a, b) => o(a) - o(b));
};

export interface Swing { hinge: [number, number]; closed: [number, number]; open: [number, number]; leaf: number }
/** Battant d'une porte ouverte vers sa pièce (vers l'extérieur d'une pièce de moins de 3 m²), dans le repère du plan. Deux battants au-delà de 1,2 m, aucun au-delà de 2 m (baie, garage). */
export function doorSwings(d: DrawingData): (Swing & { id: string; side: Side })[] {
  return d.openings.filter((o) => o.kind === "door" && o.width <= 2).flatMap((o) => {
    const q = openingRect(d, o);
    if (!q) return [];
    const along = o.side === "n" || o.side === "s";
    const host = d.rooms.find((r) => r.id === o.roomId)!, small = host.w * host.d < 3;
    const into = (o.side === "n" || o.side === "w") !== small ? 1 : -1;
    const line = along ? (into > 0 ? q.y1 : q.y0) : into > 0 ? q.x1 : q.x0;
    const [a, b] = along ? [q.x0, q.x1] : [q.y0, q.y1];
    const p = (u: number, v: number): [number, number] => (along ? [u, v] : [v, u]);
    const leaves: [number, number][] = o.width > 1.2 ? [[a, (a + b) / 2], [b, (a + b) / 2]] : [[a, b]];
    return leaves.map(([h, c]) => ({ id: o.id, side: o.side, hinge: p(h, line), closed: p(c, line), open: p(h, line + into * Math.abs(c - h)), leaf: Math.abs(c - h) }));
  });
}
