import { cm, type DrawingData, type Opening, type Room, type Side } from "./drawing";
import { keepIn, type Angle, type Item, type ItemKind } from "./furniture";

/**
 * Pièce scannée avec un iPhone ou un iPad à LiDAR (Apple RoomPlan) → plan modifiable.
 * Accepte le fichier JSON « CapturedRoom » d'Apple ; un fichier USDZ est d'abord ramené à la même forme par l'écran.
 */
export interface ScanBox { /** wall, door, window, opening, sofa, toilet… */ category: string; /** Largeur, hauteur, profondeur en mètres. */ dimensions: [number, number, number]; /** Matrice 4×4 rangée par colonnes, Y vers le haut. */ transform: number[] }

const LISTS = ["walls", "doors", "windows", "openings", "objects"] as const;
/** Aplatit le JSON d'Apple. Les nombres illisibles et les éléments inconnus sont ignorés. Null si ce n'est pas un scan. */
export function readScan(json: unknown): ScanBox[] | null {
  const root = json as Record<string, unknown> | null;
  if (!root || typeof root !== "object" || !Array.isArray(root.walls)) return null;
  const out: ScanBox[] = [];
  for (const list of LISTS) for (const raw of Array.isArray(root[list]) ? (root[list] as unknown[]).slice(0, 2000) : []) {
    const e = raw as { category?: unknown; dimensions?: unknown; transform?: unknown };
    const kind = typeof e?.category === "string" ? e.category : e?.category && typeof e.category === "object" ? Object.keys(e.category)[0] : list.slice(0, -1);
    const dims = Array.isArray(e?.dimensions) ? e.dimensions.map(Number) : [], t = Array.isArray(e?.transform) ? e.transform.flat().map(Number) : [];
    if (dims.length < 2 || t.length !== 16 || ![...dims, ...t].every((n) => Number.isFinite(n) && Math.abs(n) < 500)) continue;
    out.push({ category: list === "objects" ? String(kind) : list.slice(0, -1), dimensions: [dims[0], dims[1], dims[2] ?? 0], transform: t });
  }
  return out;
}

interface Flat { kind: string; x: number; y: number; w: number; h: number; d: number; bottom: number; /** La largeur suit x plutôt que y. */ level: boolean }
const median = (l: number[]) => [...l].sort((a, b) => a - b)[Math.floor(l.length / 2)];
/** Coordonnées proches réunies : deux murs presque alignés ne font qu'une ligne. */
const lines = (l: number[]) => {
  const groups: number[][] = [];
  for (const v of [...l].sort((a, b) => a - b)) {
    const g = groups.at(-1);
    if (g && v - g[0] < 0.08) g.push(v);
    else groups.push([v]);
  }
  return groups.map((g) => g.reduce((s, v) => s + v, 0) / g.length);
};

export interface ScanResult { data: DrawingData; notes: string[] }
/** Null si aucune pièce ne peut être reconstituée. */
export function scanToDrawing(boxes: ScanBox[]): ScanResult | null {
  const raw = boxes.filter((b) => b.dimensions[0] > 0.02 && b.dimensions[1] > 0.02);
  const isWall = (b: ScanBox) => b.category === "wall";
  if (raw.filter(isWall).length < 3) return null;
  // Le scan part dans n'importe quelle direction : on l'aligne sur ses murs.
  let sin = 0, cos = 0;
  const dir = (b: ScanBox) => Math.atan2(b.transform[2], b.transform[0]);
  for (const b of raw.filter(isWall)) { sin += b.dimensions[0] * Math.sin(4 * dir(b)); cos += b.dimensions[0] * Math.cos(4 * dir(b)); }
  const turn = Math.atan2(sin, cos) / 4, [c, s] = [Math.cos(turn), Math.sin(turn)];
  let bent = 0;
  const all = raw.map((b): Flat => {
    const [tx, ty, tz] = [b.transform[12], b.transform[13], b.transform[14]], a = dir(b) - turn, off = Math.abs(((((a * 180) / Math.PI) % 90) + 135) % 90 - 45);
    if (isWall(b) && off > 8) bent++;
    return { kind: b.category, x: tx * c + tz * s, y: tz * c - tx * s, w: b.dimensions[0], h: b.dimensions[1], d: b.dimensions[2], bottom: ty - b.dimensions[1] / 2, level: Math.abs(Math.cos(a)) > Math.SQRT1_2 };
  });
  const walls = all.filter((b) => b.kind === "wall"), ground = median(walls.map((w) => w.bottom));
  const xs = lines(walls.filter((w) => !w.level).map((w) => w.x)), ys = lines(walls.filter((w) => w.level).map((w) => w.y));
  const nx = xs.length - 1, ny = ys.length - 1;
  if (nx < 1 || ny < 1) return null;

  // Quadrillage tracé par les murs : une case est dehors si l'on y entre depuis l'extérieur sans traverser de mur.
  const covered = (level: boolean, line: number, from: number, to: number) => walls.reduce((sum, w) => {
    if (w.level !== level || Math.abs((level ? w.y : w.x) - line) > 0.1) return sum;
    const m = level ? w.x : w.y;
    return sum + Math.max(0, Math.min(to, m + w.w / 2) - Math.max(from, m - w.w / 2));
  }, 0) > (to - from) * 0.5;
  const zone = new Int32Array(nx * ny).fill(-1);
  const flood = (start: [number, number][], id: number) => {
    const todo = [...start];
    while (todo.length) {
      const [i, j] = todo.pop()!;
      if (zone[j * nx + i] !== -1) continue;
      zone[j * nx + i] = id;
      if (i > 0 && !covered(false, xs[i], ys[j], ys[j + 1])) todo.push([i - 1, j]);
      if (i < nx - 1 && !covered(false, xs[i + 1], ys[j], ys[j + 1])) todo.push([i + 1, j]);
      if (j > 0 && !covered(true, ys[j], xs[i], xs[i + 1])) todo.push([i, j - 1]);
      if (j < ny - 1 && !covered(true, ys[j + 1], xs[i], xs[i + 1])) todo.push([i, j + 1]);
    }
  };
  const rim: [number, number][] = [];
  for (let i = 0; i < nx; i++) { if (!covered(true, ys[0], xs[i], xs[i + 1])) rim.push([i, 0]); if (!covered(true, ys[ny], xs[i], xs[i + 1])) rim.push([i, ny - 1]); }
  for (let j = 0; j < ny; j++) { if (!covered(false, xs[0], ys[j], ys[j + 1])) rim.push([0, j]); if (!covered(false, xs[nx], ys[j], ys[j + 1])) rim.push([nx - 1, j]); }
  flood(rim, 0);
  let count = 0;
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) if (zone[j * nx + i] === -1) flood([[i, j]], ++count);
  const notes: string[] = [];
  if (!count) {
    zone.fill(1);
    count = 1;
    notes.push("Contour incomplet : la pièce est dessinée comme un rectangle, à corriger.");
  }

  // Chaque pièce devient un ou plusieurs rectangles, du plus grand au plus petit.
  const rooms: (Room & { zone: number })[] = [], gaps: number[] = [];
  for (let z = 1; z <= count; z++) for (;;) {
    let best: [number, number, number, number] | null = null, top = 0;
    for (let j0 = 0; j0 < ny; j0++) for (let i0 = 0; i0 < nx; i0++) {
      let wide = nx;
      for (let j1 = j0; j1 < ny && zone[j1 * nx + i0] === z; j1++) {
        let i1 = i0;
        while (i1 < wide && zone[j1 * nx + i1] === z) i1++;
        wide = i1;
        const area = (xs[wide] - xs[i0]) * (ys[j1 + 1] - ys[j0]);
        if (area > top) { top = area; best = [i0, j0, wide, j1 + 1]; }
      }
    }
    if (!best) break;
    const [i0, j0, i1, j1] = best, w = xs[i1] - xs[i0], d = ys[j1] - ys[j0];
    for (let j = j0; j < j1; j++) zone.fill(0, j * nx + i0, j * nx + i1);
    // Bande étroite entre deux pièces : c'est l'épaisseur d'un mur.
    if (Math.min(w, d) < 0.4) { if (Math.min(w, d) > 0.05) gaps.push(Math.min(w, d)); continue; }
    if (rooms.length < 40) rooms.push({ id: `scan-${rooms.length + 1}`, name: "", zone: z, x: xs[i0], y: ys[j0], w, d });
  }
  if (!rooms.length) return null;
  const [ox, oy] = [Math.min(...rooms.map((r) => r.x)), Math.min(...rooms.map((r) => r.y))];
  for (const r of rooms) Object.assign(r, { x: cm(r.x - ox), y: cm(r.y - oy), w: cm(r.w), d: cm(r.d) });
  for (const b of all) { b.x -= ox; b.y -= oy; }

  const things = all.filter((b) => !["wall", "door", "window", "opening"].includes(b.kind));
  const home = (b: Flat) => rooms.reduce((a, r) => { const far = (q: Room) => Math.hypot(Math.max(q.x - b.x, 0, b.x - q.x - q.w), Math.max(q.y - b.y, 0, b.y - q.y - q.d)); return far(r) < far(a) ? r : a; });
  const names = new Map<string, number>();
  for (let z = 1; z <= count; z++) {
    const mine = rooms.filter((r) => r.zone === z), has = (...k: string[]) => things.some((t) => k.includes(t.kind) && home(t).zone === z);
    if (!mine.length) continue;
    const use = has("bathtub") || (has("toilet") && has("sink")) ? "Salle de bains" : has("toilet") ? "WC" : has("bed") ? "Chambre" : has("sofa") && has("refrigerator", "stove", "oven") ? "Séjour cuisine" : has("refrigerator", "stove", "oven", "dishwasher") ? "Cuisine" : has("sofa", "television") ? "Séjour" : "Pièce";
    const n = (names.get(use) ?? 0) + 1;
    names.set(use, n);
    mine.forEach((r, k) => { r.name = `${use}${n > 1 || use === "Pièce" ? ` ${n}` : ""}${k ? ` (partie ${k + 1})` : ""}`; });
  }

  const height = cm(Math.min(20, Math.max(1.5, median(walls.map((w) => w.h))))), wall = cm(gaps.length ? Math.max(0.05, median(gaps)) : 0.2);
  const openings: Opening[] = [];
  let lost = 0;
  for (const o of all.filter((b) => ["door", "window", "opening"].includes(b.kind))) {
    let best: { r: Room; side: Side; far: number } | null = null;
    for (const r of rooms) for (const [side, line] of (o.level ? [["n", r.y], ["s", r.y + r.d]] : [["w", r.x], ["e", r.x + r.w]]) as [Side, number][]) {
      const [a, from, len, at] = o.level ? [o.x, r.x, r.w, o.y] : [o.y, r.y, r.d, o.x], far = Math.abs(at - line);
      if (a > from && a < from + len && far < 0.35 && far < (best?.far ?? Infinity)) best = { r, side, far };
    }
    if (!best) { lost++; continue; }
    const len = o.level ? best.r.w : best.r.d, width = Math.min(o.w, len), from = (o.level ? o.x - best.r.x : o.y - best.r.y) - width / 2, window = o.kind === "window", sill = window ? Math.max(0, o.bottom - ground) : 0;
    openings.push({ id: `scan-o${openings.length + 1}`, roomId: best.r.id, kind: window ? "window" : "door", side: best.side, offset: cm(Math.min(len - width, Math.max(0, from))), width: cm(Math.max(0.2, width)), height: cm(Math.max(0.2, Math.min(o.h, height - sill))), sill: cm(sill) });
  }

  const items: Item[] = [], missed = new Map<string, number>(), tables = things.filter((t) => t.kind === "table" && t.h > 0.55);
  for (const t of things) {
    const r = home(t), kind = itemOf(t, r.name, ground);
    if (!kind) {
      // Les chaises d'une table sont dessinées avec elle.
      if (t.kind !== "chair" || !tables.some((q) => Math.hypot(q.x - t.x, q.y - t.y) < q.w / 2 + 1)) missed.set(t.kind, (missed.get(t.kind) ?? 0) + 1);
      continue;
    }
    const [x, y] = [t.x - r.x, t.y - r.y], table = kind === "table6" || kind === "table4";
    // Le dos va vers le mur le plus proche.
    const angle: Angle = t.level ? (y <= r.d - y ? 0 : 180) : x <= r.w - x ? 270 : 90;
    items.push(keepIn(r, { id: `${r.id}-${items.length + 1}`, roomId: r.id, kind, x: cm(x), y: cm(y), angle, w: cm(Math.max(0.1, t.w)), d: cm(Math.max(0.1, t.d + (table ? 0.85 : 0))) }));
  }
  if (bent) notes.push(`${bent} mur(s) en biais redressé(s) : à vérifier.`);
  if (lost) notes.push(`${lost} ouverture(s) non placée(s).`);
  if (missed.size) notes.push(`Non repris : ${[...missed].map(([k, n]) => `${n} ${FRENCH[k] ?? "élément inconnu"}`).join(", ")}.`);
  return { data: { height, wall, rooms: rooms.map((r) => ({ id: r.id, name: r.name, x: r.x, y: r.y, w: r.w, d: r.d })), openings: openings.slice(0, 120), networks: [], items: items.slice(0, 400) }, notes };
}

const FRENCH: Record<string, string> = { chair: "chaise(s)", stairs: "escalier(s)", fireplace: "cheminée(s)" };
function itemOf(t: Flat, room: string, ground: number): ItemKind | null {
  const kitchen = /uisine/.test(room), bath = /bains|WC/.test(room);
  switch (t.kind) {
    case "storage": {
      const low = t.bottom - ground;
      if (low > 1) return "upper";
      if (kitchen && t.h < 1.2) return "base";
      return t.h > 1.5 ? (/Chambre/.test(room) ? "wardrobe" : "shelf") : "dresser";
    }
    case "refrigerator": return "fridge";
    case "stove": case "oven": return "hob";
    case "dishwasher": return "dishwasher";
    case "washerDryer": return "washer";
    case "sink": return kitchen ? "sink" : bath ? (t.w > 1.1 ? "basin2" : t.w < 0.45 ? "handbasin" : "basin") : "sink";
    case "toilet": return "wc";
    case "bathtub": return "bath";
    case "bed": return t.w < 1.2 ? "bed1" : "bed";
    case "sofa": return t.w < 1.2 ? "armchair" : "sofa";
    case "table": return t.h <= 0.55 ? "coffee" : t.w > 1.5 ? "table6" : "table4";
    case "television": return "tv";
    default: return null;
  }
}
