import { LIMITS, cm, drawingIssues, type DrawingData, type Opening, type Room, type Side } from "./drawing";
import { keepIn, refurnish, type Item } from "./furniture";

/** Ce que l'IA relève sur un niveau d'un plan. Dimensions intérieures en mètres, position du coin haut gauche de chaque pièce. */
export interface ReadLevel {
  name?: string;
  height?: number;
  wall?: number;
  rooms: { name: string; x: number; y: number; width: number; depth: number; /** Pièce voisine sans mur entre les deux. */ openTo?: string; source?: string }[];
  openings?: { room: string; kind: "door" | "window"; side: Side; offset: number; width?: number; height?: number; sill?: number }[];
  /** Escaliers qui montent de ce niveau au suivant. */
  stairs?: { x: number; y: number; width: number; depth: number; up: Side; turn?: boolean }[];
}
export interface BuiltLevel { name: string; data: DrawingData; notes: string[]; /** Coin haut gauche du niveau dans le repère du plan lu. */ at: [number, number] }

const num = (v: unknown, min: number, max: number): number | null => (typeof v === "number" && Number.isFinite(v) && v >= min && v <= max ? v : null);
const overlap = (a0: number, a1: number, b0: number, b1: number) => Math.min(a1, b1) - Math.max(a0, b0);
const TOLERANCE = 0.45;

/**
 * Relevé de l'IA → plan modifiable. Les dimensions lues ne bougent jamais ; seules les positions sont ajustées,
 * pour que deux pièces voisines soient séparées par un mur d'épaisseur juste. Null si aucune pièce n'est exploitable.
 */
export function buildLevel(read: ReadLevel, index = 0): BuiltLevel | null {
  const notes: string[] = [], wall = cm(num(read.wall, 0.05, 1) ?? 0.2), height = cm(num(read.height, 1, 20) ?? 2.5);
  if (num(read.height, 1, 20) == null) notes.push("Hauteur sous plafond non lue sur le plan : 2,50 m par défaut");
  const rooms: (Room & { openTo?: string })[] = [], byName = new Map<string, Room>();
  let lost = 0;
  for (const r of (Array.isArray(read.rooms) ? read.rooms : []).slice(0, LIMITS.rooms)) {
    const w = num(r?.width, 0.3, 100), d = num(r?.depth, 0.3, 100), x = num(r?.x, -200, 200), y = num(r?.y, -200, 200);
    if (w == null || d == null || x == null || y == null) { lost++; continue; }
    const base = String(r.name ?? "").trim().slice(0, 70) || `Pièce ${rooms.length + 1}`;
    let name = base;
    for (let k = 2; byName.has(name.toLowerCase()); k++) name = `${base} ${k}`;
    const room = { id: `piece-${rooms.length + 1}`, name, x: cm(x), y: cm(y), w: cm(w), d: cm(d), auto: true, openTo: typeof r.openTo === "string" ? r.openTo.trim().toLowerCase() : undefined };
    rooms.push(room);
    byName.set(name.toLowerCase(), room);
    const source = String(r.source ?? "").trim().slice(0, 200);
    if (source) notes.push(`${name} : ${source}`);
  }
  if (!rooms.length) return null;
  if (lost) notes.push(`${lost} pièce(s) illisible(s), à ajouter à la main`);

  // Chaque pièce se cale sur sa voisine la plus proche, de gauche à droite puis de haut en bas.
  for (const [at, size, over, len] of [["x", "w", "y", "d"], ["y", "d", "x", "w"]] as const) {
    const done: typeof rooms = [];
    for (const r of [...rooms].sort((a, b) => a[at] - b[at])) {
      const gap = (o: Room & { openTo?: string }) => (r.openTo === o.name.toLowerCase() || o.openTo === r.name.toLowerCase() ? 0 : wall);
      const near = done
        .filter((o) => overlap(r[over], r[over] + r[len], o[over], o[over] + o[len]) > 0.2)
        .map((o) => o[at] + o[size] + gap(o))
        .filter((v) => Math.abs(v - r[at]) <= TOLERANCE);
      // Bord de la pièce la plus avancée : un chevauchement fausserait les surfaces.
      const line = done.map((o) => o[at]).filter((v) => Math.abs(v - r[at]) <= 0.12);
      if (near.length) r[at] = cm(Math.max(...near));
      else if (line.length) r[at] = cm(line.reduce((a, b) => (Math.abs(b - r[at]) < Math.abs(a - r[at]) ? b : a)));
      done.push(r);
    }
  }
  const x0 = Math.min(...rooms.map((r) => r.x)), y0 = Math.min(...rooms.map((r) => r.y));
  for (const r of rooms) { r.x = cm(r.x - x0); r.y = cm(r.y - y0); }

  // Escaliers : posés dans la pièce qui les contient, à leur taille lue.
  const items: Item[] = [];
  for (const s of (Array.isArray(read.stairs) ? read.stairs : []).slice(0, 4)) {
    const x = num(s?.x, -200, 200), y = num(s?.y, -200, 200), w = num(s?.width, 0.6, 8), d = num(s?.depth, 0.6, 8);
    if (x == null || y == null || w == null || d == null || !["n", "s", "w", "e"].includes(s.up)) continue;
    const cx = x + w / 2 - x0, cy = y + d / 2 - y0, room = rooms.find((r) => cx > r.x && cx < r.x + r.w && cy > r.y && cy < r.y + r.d);
    if (!room) { notes.push("Escalier hors des pièces relevées : à placer à la main"); continue; }
    const kind = s.turn ? "stairs2" : "stairs", flat = s.up === "e" || s.up === "w";
    // Sens de montée : vers la droite pour l'escalier droit, vers le fond pour le demi-tour.
    const angle = (kind === "stairs" ? { e: 0, s: 90, w: 180, n: 270 } : { n: 0, e: 90, s: 180, w: 270 })[s.up] as Item["angle"], long = flat ? w : d, wide = flat ? d : w, [lw, ld] = kind === "stairs" ? [long, wide] : [wide, long];
    items.push(keepIn(room, { id: `escalier-${items.length + 1}`, roomId: room.id, kind, x: cm(cx - room.x), y: cm(cy - room.y), angle, w: cm(lw), d: cm(ld) }));
    notes.push(`Escalier dans ${room.name} : sens de montée et dimensions à vérifier`);
  }

  const openings: Opening[] = [];
  let skipped = 0;
  for (const o of (Array.isArray(read.openings) ? read.openings : []).slice(0, LIMITS.openings)) {
    const room = byName.get(String(o?.room ?? "").trim().toLowerCase());
    if (!room || !["n", "s", "w", "e"].includes(o.side) || !["door", "window"].includes(o.kind)) { skipped++; continue; }
    const door = o.kind === "door", len = o.side === "n" || o.side === "s" ? room.w : room.d;
    const width = cm(Math.min(num(o.width, 0.3, 20) ?? (door ? 0.83 : 1.2), len)), sill = door ? 0 : cm(Math.min(num(o.sill, 0, 5) ?? 0.95, height - 0.3));
    const top = Math.min(height, sill + (num(o.height, 0.2, 10) ?? (door ? 2.04 : 1.2)));
    const made: Opening = { id: `ouverture-${openings.length + 1}`, roomId: room.id, kind: o.kind, side: o.side, offset: cm(Math.max(0, Math.min(num(o.offset, 0, 200) ?? (len - width) / 2, len - width))), width, height: cm(top - sill), sill };
    openings.push(made);
    // Même porte relevée depuis les deux pièces, ou posée là où il n'y a pas de mur : le plan le signale, on retire.
    const probe = drawingIssues({ height, wall, rooms, openings, networks: [], items: [] });
    if (probe.some((i) => /chevauche une autre ouverture|pas de mur/.test(i))) { openings.pop(); if (!probe.some((i) => i.includes("chevauche une autre"))) skipped++; }
  }
  if (skipped) notes.push(`${skipped} ouverture(s) mal placée(s) non reprise(s), à ajouter à la main`);
  if (openings.some((o) => o.kind === "window")) notes.push("Hauteurs et allèges des fenêtres à vérifier : un plan vu de dessus les donne rarement");

  const data = refurnish({ height, wall, rooms: rooms.map(({ openTo: _, ...r }) => (void _, r)), openings, networks: [], items });
  notes.unshift(...drawingIssues(data));
  return { name: String(read.name ?? "").trim().slice(0, 80) || `Niveau ${index + 1}`, data, notes: [...new Set(notes)].slice(0, 60), at: [x0, y0] };
}
