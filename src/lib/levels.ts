import { LIMITS, cm, drawingIssues, openingRect, type DrawingData, type Level, type Opening, type Room, type Side, type Well } from "./drawing";
import { footprint, furnitureNotes, isStairs, refurnish, roomGaps, roomUses, stairStart, wellOf, type Angle, type Item, type ItemKind } from "./furniture";

/**
 * Niveaux d'une maison. Le plan garde son niveau le plus bas à sa place habituelle et les autres dans `upper` :
 * un plan d'un seul niveau, enregistré avant l'arrivée des étages, se lit sans changement.
 */
/** Épaisseur d'un plancher entre deux niveaux, en mètres. */
export const SLAB = 0.25;

export const levelCount = (d: DrawingData) => 1 + (d.upper?.length ?? 0);
/** Nom par défaut d'un niveau : Sous-sol, Rez-de-chaussée, Étage 1… */
export function levelTitle(k: number, buried = 0) {
  const n = k - buried;
  return n < 0 ? (n === -1 ? "Sous-sol" : `Sous-sol ${-n}`) : n === 0 ? "Rez-de-chaussée" : `Étage ${n}`;
}
export const levelName = (d: DrawingData, k: number) => (k ? d.upper?.[k - 1]?.name : d.levelName) || levelTitle(k, d.buried);
const list = (d: DrawingData): Level[] => [{ name: levelName(d, 0), height: d.height, rooms: d.rooms, openings: d.openings, networks: d.networks, items: d.items }, ...(d.upper ?? [])];
/** Maison refaite à partir de ses niveaux, du plus bas au plus haut. */
function build(d: DrawingData, all: Level[], buried = d.buried ?? 0): DrawingData {
  const [{ name, ...base }, ...upper] = all;
  const { levelName: _, upper: __, buried: ___, ...shared } = d;
  void _; void __; void ___;
  return { ...shared, ...base, levelName: name, ...(upper.length && { upper }), ...(buried && { buried: Math.min(buried, all.length - 1) }) };
}
/** Vides laissés dans le plancher du niveau `k` par les escaliers du dessous. */
export function wellsAt(d: DrawingData, k: number): Well[] {
  const low = k > 0 ? list(d)[k - 1] : null;
  return low ? low.items.filter((i) => isStairs(i.kind)).flatMap((i) => { const r = low.rooms.find((x) => x.id === i.roomId); return r ? [wellOf(i, r)] : []; }) : [];
}
/** Un niveau seul, comme un plan à part : les calculs sur un plan s'y appliquent tels quels. */
export function levelData(d: DrawingData, k: number): DrawingData {
  const { name: _, ...l } = list(d)[k] ?? list(d)[0], wells = wellsAt(d, k);
  void _;
  return { ...l, wall: d.wall, style: d.style, evening: d.evening, origin: d.origin, ...(wells.length && { wells }) };
}
/** Remet un niveau modifié à sa place. Murs, style, heure et origine valent pour toute la maison. */
export function putLevel(d: DrawingData, k: number, n: DrawingData): DrawingData {
  const all = list(d), { height, rooms, openings, networks, items } = n;
  all[k] = { name: all[k].name, height, rooms, openings, networks, items };
  const next = { ...build(d, all), wall: n.wall, style: n.style, evening: n.evening, origin: n.origin };
  return levelCount(d) === 1 && d.levelName === undefined ? { ...next, levelName: undefined } : next;
}
export interface Storey { index: number; name: string; /** Hauteur du sol fini, le rez-de-chaussée à 0. */ z: number; data: DrawingData }
export function storeys(d: DrawingData): Storey[] {
  let z = -list(d).slice(0, d.buried ?? 0).reduce((s, l) => s + l.height + SLAB, 0);
  return list(d).map((l, index) => {
    const at = { index, name: levelName(d, index), z: cm(z), data: levelData(d, index) };
    z += l.height + SLAB;
    return at;
  });
}
/** Ce que la 3D montre à l'ouverture : la maison entière dès qu'elle a un étage ou un toit choisi, sinon l'intérieur vu de haut. */
export const startLevel = (d: DrawingData): number | null => (levelCount(d) > 1 || d.roof ? null : 0);
export const allRooms = (d: DrawingData) => list(d).flatMap((l) => l.rooms);
export const allItems = (d: DrawingData) => list(d).flatMap((l) => l.items);
/** Niveau d'une pièce, d'une ouverture ou d'un meuble. */
export const levelOf = (d: DrawingData, roomId: string | null) => Math.max(0, list(d).findIndex((l) => l.rooms.some((r) => r.id === roomId)));
export const withoutItems = (d: DrawingData): DrawingData => build(d, list(d).map((l) => ({ ...l, items: l.items.filter((i) => isStairs(i.kind)) })));

/** Remeuble tous les niveaux : un escalier déplacé change aussi l'étage du dessus. */
export function tidy(d: DrawingData): DrawingData {
  let out = d;
  for (let k = 0; k < levelCount(d); k++) {
    const l = levelData(out, k), n = refurnish(l);
    if (n !== l) out = putLevel(out, k, n);
  }
  return out;
}

type Rect = { x0: number; y0: number; x1: number; y1: number };
const hit = (a: Rect, b: Rect, gap = 0.01) => Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0) > gap && Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0) > gap;
const box = (r: Room, grow = 0): Rect => ({ x0: r.x - grow, y0: r.y - grow, x1: r.x + r.w + grow, y1: r.y + r.d + grow });
const holds = (a: Rect, b: Rect, slack = 0.02) => b.x0 >= a.x0 - slack && b.y0 >= a.y0 - slack && b.x1 <= a.x1 + slack && b.y1 <= a.y1 + slack;

/** Problèmes de tous les niveaux, précédés du nom du niveau quand il y en a plusieurs. */
export function houseIssues(d: DrawingData): string[] {
  const many = levelCount(d) > 1;
  return storeys(d).flatMap((s) => drawingIssues(s.data).map((i) => (many ? `${s.name} : ${i}` : i)));
}
/** Remarques sans gravité : meubles mal placés, escalier qui n'arrive nulle part. */
export function houseNotes(d: DrawingData, k: number): string[] {
  const l = levelData(d, k), out = furnitureNotes(l), above = k + 1 < levelCount(d) ? levelData(d, k + 1) : null;
  const stairs = l.items.filter((i) => isStairs(i.kind));
  if (above && !stairs.length) out.unshift(`Pas d'escalier vers ${levelName(d, k + 1)}`);
  if (!above && stairs.length) out.unshift("L'escalier ne mène à aucun étage");
  if (above) for (const w of wellsAt(d, k + 1)) {
    if (!above.rooms.some((r) => holds(box(r), w))) out.unshift(`L'escalier arrive sous un mur ou hors de ${levelName(d, k + 1)} : déplacez-le`);
    else if (!above.rooms.some((r) => hit(box(r), w.exit, 0.3))) out.unshift(`L'escalier arrive contre un mur de ${levelName(d, k + 1)} : tournez-le`);
  }
  return out;
}

const move = (q: Rect, x: number, y: number): Rect => ({ x0: q.x0 + x, y0: q.y0 + y, x1: q.x1 + x, y1: q.y1 + y });
const SIZES: [ItemKind, number, number][] = [["stairs2", 1.95, 2.6], ["stairs", 3.6, 0.95], ["stairs2", 1.75, 2.3], ["stairs", 3.2, 0.85]];
/**
 * Meilleure place pour un escalier entre le niveau `k` et celui du dessus : contre un mur, départ et arrivée dégagés, sans gêner porte ni fenêtre,
 * et dans une seule pièce à l'étage. Null si rien ne convient.
 */
export function placeStairs(d: DrawingData, k: number, id: string, only?: { roomId: string; kind: ItemKind }): Item | null {
  const low = levelData(d, k), high = k + 1 < levelCount(d) ? levelData(d, k + 1) : null, rank = ["hall", "living", "dining", "other", "laundry", "office", "kitchen", "garage", "bedroom"];
  const doorZones = (l: DrawingData, r: Room) => roomGaps(l, r).filter((g) => g.kind === "door").map((g): Rect => (g.side === "n" ? { x0: g.a0, x1: g.a1, y0: 0, y1: 0.85 } : g.side === "s" ? { x0: g.a0, x1: g.a1, y0: r.d - 0.85, y1: r.d } : g.side === "w" ? { x0: 0, x1: 0.85, y0: g.a0, y1: g.a1 } : { x0: r.w - 0.85, x1: r.w, y0: g.a0, y1: g.a1 }));
  const windows = (l: DrawingData, r: Room) => roomGaps(l, r).filter((g) => g.kind === "window").map((g): Rect => (g.side === "n" ? { x0: g.a0, x1: g.a1, y0: 0, y1: 0.3 } : g.side === "s" ? { x0: g.a0, x1: g.a1, y0: r.d - 0.3, y1: r.d } : g.side === "w" ? { x0: 0, x1: 0.3, y0: g.a0, y1: g.a1 } : { x0: r.w - 0.3, x1: r.w, y0: g.a0, y1: g.a1 }));
  // Un escalier existant juste au-dessus ou au-dessous : le nouveau se met pile dans son axe, ou bien ailleurs, jamais à cheval.
  const twins = [k - 1, k + 1].flatMap((n) => {
    const l = n < 0 ? null : n > k ? high : levelData(d, n);
    return (l?.items ?? []).filter((i) => isStairs(i.kind)).flatMap((i) => { const r = l!.rooms.find((x) => x.id === i.roomId); return r ? [{ i, well: wellOf(i, r), start: move(stairStart(i), r.x, r.y), above: n > k }] : []; });
  });
  let best: Item | null = null, top = -Infinity;
  for (const r of low.rooms) {
    const use = Math.min(...roomUses(r.name).map((u) => (rank.indexOf(u) + 1 || 99) - 1));
    if (only ? r.id !== only.roomId : use > 20) continue;
    const doors = doorZones(low, r), panes = windows(low, r);
    // Une pièce rangée par la personne garde ses meubles : l'escalier se met ailleurs.
    const kept = r.auto ? [] : low.items.filter((i) => i.roomId === r.id && !["rug", "light", "spot", "art", "socket", "switch"].includes(i.kind)).map((i) => footprint(i));
    const uppers = high?.rooms.map((u) => ({ u, doors: doorZones(high, u), panes: windows(high, u) }));
    const try1 = (i: Item, size: number, twin?: string) => {
      const { x, y } = i, q = footprint(i), start = stairStart(i), whole = { x0: 0, y0: 0, x1: r.w, y1: r.d };
      const sides = [q.x0 < 0.01, q.y0 < 0.01, r.w - q.x1 < 0.01, r.d - q.y1 < 0.01], walls = sides.filter(Boolean).length;
      if (!holds(whole, start) || !holds(whole, q) || (!walls && !twin) || !Number.isFinite(x + y)) return;
      const at = (z: Rect) => move(z, r.x, r.y);
      for (const t of twins) if (t.i.id !== twin && [t.well, t.well.exit, ...(t.above ? [t.start] : [])].some((z) => hit(z, at(q)) || (!t.above && hit(z, at(start), 0.2)))) return;
      if ([...doors, ...kept].some((z) => hit(z, q) || hit(z, start, 0.2))) return;
      let score = (twin ? 5 : walls * 1.2 - size * 0.8) - use * 1.5 - panes.filter((z) => hit(z, q)).length * 3 - ((q.x1 - q.x0) * (q.y1 - q.y0)) / (r.w * r.d) * 3;
      if (uppers) {
        const well = wellOf(i, r), up = uppers.find(({ u }) => holds(box(u), well) && holds(box(u), well.exit));
        if (!up) return;
        const own = (z: Rect) => move(z, -up.u.x, -up.u.y);
        if (up.doors.some((z) => hit(z, own(well)))) return;
        score += roomUses(up.u.name).includes("hall") ? 3 : 0;
        score -= up.panes.filter((z) => hit(z, own(well))).length;
      }
      if (score > top + 1e-6) { top = score; best = i; }
    };
    if (!only) for (const { i, well } of twins) try1({ ...i, id, roomId: r.id, x: cm((well.x0 + well.x1) / 2 - r.x), y: cm((well.y0 + well.y1) / 2 - r.y) }, 0, i.id);
    SIZES.forEach(([kind, w, deep], size) => {
      if (only && kind !== only.kind) return;
      for (const angle of [0, 90, 180, 270] as Angle[]) {
        const [fw, fd] = angle % 180 ? [deep, w] : [w, deep];
        if (fw > r.w + 0.001 || fd > r.d + 0.001) continue;
        const steps = (len: number, s: number) => [...new Set([0, ...Array.from({ length: Math.floor((len - s) / 0.2) + 1 }, (_, i) => i * 0.2), len - s])];
        for (const x0 of steps(r.w, fw)) for (const y0 of steps(r.d, fd)) {
          try1({ id, roomId: r.id, kind, x: cm(x0 + fw / 2), y: cm(y0 + fd / 2), angle, w, d: deep }, size);
        }
      }
    });
  }
  return best;
}

// ---------- Ajouter, retirer, réunir ----------

/** Nouveaux identifiants : une pièce copiée ne doit pas se confondre avec l'originale. */
function reid(l: Level, prefix: string): Level {
  const ids = new Map(l.rooms.map((r, i) => [r.id, `${prefix}-p${i + 1}`]));
  return {
    ...l,
    rooms: l.rooms.map((r) => ({ ...r, id: ids.get(r.id)! })),
    openings: l.openings.filter((o) => ids.has(o.roomId)).map((o, i) => ({ ...o, id: `${prefix}-o${i + 1}`, roomId: ids.get(o.roomId)! })),
    networks: l.networks.map((n, i) => ({ ...n, id: `${prefix}-r${i + 1}` })),
    items: l.items.filter((i) => ids.has(i.roomId)).map((i, n) => ({ ...i, id: `${prefix}-m${n + 1}`, roomId: ids.get(i.roomId)! })),
  };
}

/** Découpe une pièce en deux par un mur, à `at` mètres de son bord gauche ou haut. Les fenêtres suivent leur morceau. */
function split(rooms: Room[], openings: Opening[], r: Room, axis: "x" | "y", at: number, wall: number, id: string) {
  const [size, sides] = axis === "x" ? (["w", ["n", "s"]] as const) : (["d", ["w", "e"]] as const);
  const a: Room = { ...r, [size]: cm(at) }, b: Room = { ...r, id, [axis]: cm(r[axis] + at + wall), [size]: cm(r[size] - at - wall) };
  rooms.splice(rooms.indexOf(r), 1, a, b);
  const next = openings.flatMap((o): Opening[] => {
    if (o.roomId !== r.id) return [o];
    if (!(sides as readonly Side[]).includes(o.side)) return [o.side === (axis === "x" ? "e" : "s") ? { ...o, roomId: id } : o];
    // La plus grande partie d'une fenêtre coupée par le mur reste, si elle est assez large.
    const lap = [Math.min(o.offset + o.width, a[size]) - o.offset, o.offset + o.width - Math.max(o.offset, at + wall)], k = lap[0] >= lap[1] ? 0 : 1, width = cm(Math.min(o.width, lap[k]));
    if (width < (o.kind === "door" ? 0.7 : 0.5)) return [];
    return [k ? { ...o, roomId: id, offset: cm(Math.max(0, o.offset - at - wall)), width } : { ...o, width }];
  });
  openings.splice(0, openings.length, ...next);
  return [a, b] as const;
}

/** Chaque pièce doit se rejoindre depuis `from` : les portes manquantes sont ajoutées, de préférence sur le palier. */
function connect(d: DrawingData, from: Room, id: () => string) {
  const near = (a: Room, b: Room): { side: Side; lo: number; hi: number } | null => {
    const e = d.wall + 0.03, x = [Math.max(a.x, b.x), Math.min(a.x + a.w, b.x + b.w)], y = [Math.max(a.y, b.y), Math.min(a.y + a.d, b.y + b.d)];
    if (y[1] - y[0] > 0.95) for (const [side, gap] of [["e", b.x - a.x - a.w], ["w", a.x - b.x - b.w]] as const) if (gap > -0.01 && gap < e) return { side, lo: y[0] - a.y, hi: y[1] - a.y };
    if (x[1] - x[0] > 0.95) for (const [side, gap] of [["s", b.y - a.y - a.d], ["n", a.y - b.y - b.d]] as const) if (gap > -0.01 && gap < e) return { side, lo: x[0] - a.x, hi: x[1] - a.x };
    return null;
  };
  const joined = (a: Room, b: Room) => roomGaps(d, a).some((g) => g.kind === "door" && roomGaps(d, b).some((h) => h.id === g.id));
  const reached = [from], hall = (r: Room) => (r === from ? 0 : roomUses(r.name).includes("hall") ? 1 : 2);
  const spread = () => { for (let i = 0; i < reached.length; i++) for (const r of d.rooms) if (!reached.includes(r) && joined(reached[i], r)) reached.push(r); };
  spread();
  for (;;) {
    let best: { a: Room; b: Room; at: number; side: Side; score: number } | null = null;
    for (const a of reached) for (const b of d.rooms) if (!reached.includes(b)) {
      const n = near(a, b);
      if (!n) continue;
      // Dans un coin de la pièce, loin des vides et des autres portes.
      const flat = n.side === "n" || n.side === "s", width = 0.83;
      for (let u = n.lo + 0.06; u <= n.hi - width - 0.05; u += 0.1) {
        const o: Opening = { id: "essai", roomId: a.id, kind: "door", side: n.side, offset: cm(u), width, height: Math.min(2.04, d.height), sill: 0 }, q = openingRect(d, o)!, zone = flat ? { ...q, y0: q.y0 - 0.85, y1: q.y1 + 0.85 } : { ...q, x0: q.x0 - 0.85, x1: q.x1 + 0.85 };
        if ((d.wells ?? []).some((w) => hit(zone, w)) || d.openings.some((x) => { const z = openingRect(d, x); return z && hit(z, q); })) continue;
        const score = -hall(a) * 10 - Math.min(u - n.lo, n.hi - width - u);
        if (!best || score > best.score) best = { a, b, at: cm(u), side: n.side, score };
      }
    }
    if (!best) return;
    d.openings.push({ id: id(), roomId: best.a.id, kind: "door", side: best.side, offset: best.at, width: 0.83, height: Math.min(2.04, d.height), sill: 0 });
    reached.push(best.b);
    spread();
  }
}

/**
 * Étage de départ au-dessus du dernier niveau : mêmes murs extérieurs, escalier, palier, chambres et salle de bains à disposer ensuite.
 * C'est une proposition : rien n'y est imposé, tout se modifie.
 */
export function addFloor(d: DrawingData, prefix: string): DrawingData {
  const all = list(d), k = all.length - 1, wall = d.wall;
  if (all.length >= LIMITS.levels) return d;
  const kept = all[k].rooms.filter((r) => !roomUses(r.name).some((u) => u === "outside" || u === "garage"));
  const copy = reid({ ...all[k], name: levelTitle(k + 1, d.buried), networks: [], items: [], rooms: kept.length ? kept : all[k].rooms }, prefix);
  const rooms: Room[] = copy.rooms.map((r) => ({ id: r.id, name: r.name, x: r.x, y: r.y, w: r.w, d: r.d, auto: true }));
  // À l'étage, une baie devient une fenêtre à hauteur d'appui, et la porte d'entrée disparaît.
  let openings: Opening[] = copy.openings.flatMap((o) => {
    if (o.kind === "window") return [o.sill < 0.9 ? { ...o, sill: 1, height: cm(Math.max(0.6, Math.min(copy.height, o.sill + o.height) - 1)) } : o];
    const q = openingRect({ ...d, rooms, openings: [] } as DrawingData, o)!, e = 0.05;
    const inner = rooms.some((r) => r.id !== o.roomId && hit({ x0: q.x0 - (o.side === "w" ? e : 0), x1: q.x1 + (o.side === "e" ? e : 0), y0: q.y0 - (o.side === "n" ? e : 0), y1: q.y1 + (o.side === "s" ? e : 0) }, box(r), 0.02));
    return inner ? [o] : [];
  });
  const draft = build(d, [...all, { ...copy, rooms, openings }]);
  let seq = 0;
  const id = (t: string) => `${prefix}-${t}${++seq}`;
  const stairs = list(d)[k].items.some((i) => isStairs(i.kind)) ? null : placeStairs(draft, k, `${prefix}-escalier`);
  if (stairs) all[k] = { ...all[k], items: [...all[k].items, stairs] };
  const base = build(d, all), wells = (() => { const low = all[k]; return low.items.filter((i) => isStairs(i.kind)).flatMap((i) => { const r = low.rooms.find((x) => x.id === i.roomId); return r ? [wellOf(i, r)] : []; }); })();
  const need = wells[0] && { x0: Math.min(wells[0].x0, wells[0].exit.x0), y0: Math.min(wells[0].y0, wells[0].exit.y0), x1: Math.max(wells[0].x1, wells[0].exit.x1), y1: Math.max(wells[0].y1, wells[0].exit.y1) };
  let landing = need && rooms.find((r) => holds(box(r), need));
  const halves = (r: Room) => {
    // Une pièce trop grande pour une chambre est partagée en deux.
    if (r.w * r.d < 36 || rooms.length >= LIMITS.rooms) return;
    const axis = r.w > r.d ? "x" : "y", len = axis === "x" ? r.w : r.d, mid = landing && (axis === "x" ? landing.x + landing.w / 2 : landing.y + landing.d / 2) - r[axis] - wall / 2;
    // Mur en face du palier si possible : les deux chambres s'ouvrent alors dessus.
    const [a, b] = split(rooms, openings, r, axis, cm(mid && mid > len * 0.3 && mid < len * 0.7 ? mid : (len - wall) / 2), wall, id("c"));
    halves(a);
    halves(b);
  };
  if (landing && need) {
    // Le palier garde l'escalier, son arrivée et un passage ; le reste devient des chambres.
    let hall: Room = landing;
    for (const axis of hall.w >= hall.d ? (["x", "y"] as const) : (["y", "x"] as const)) {
      const [size, lo, hi] = axis === "x" ? (["w", need.x0, need.x1] as const) : (["d", need.y0, need.y1] as const), across = axis === "x" ? need.x1 - need.x0 : need.y1 - need.y0;
      const wide = Math.max(across, 1.1), from = lo - hall[axis], to = Math.max(hi, lo + wide) - hall[axis];
      if (hall[size] - to - wall > 2.4) hall = split(rooms, openings, hall, axis, cm(to), wall, id("c"))[0];
      if (from - wall > 2.4) hall = split(rooms, openings, hall, axis, cm(from - wall), wall, id("c"))[1];
      if (hall.w * hall.d < 16) break;
    }
    landing = hall;
  }
  for (const r of [...rooms]) if (r !== landing) halves(r);
  // Noms : d'abord l'eau, puis les chambres de la plus grande à la plus petite.
  const uses = (r: Room) => roomUses(r.name), free = rooms.filter((r) => r !== landing);
  if (landing) landing.name = "Palier";
  let bath = free.find((r) => uses(r).includes("bath")) ?? free.filter((r) => uses(r).includes("kitchen") && !uses(r).includes("living") && r.w * r.d < 16)[0];
  if (!bath && free.length > 2) bath = [...free].filter((r) => r.w * r.d >= 4).sort((a, b) => a.w * a.d - b.w * b.d)[0];
  if (bath) bath.name = "Salle de bains";
  const beds = free.filter((r) => r !== bath && r.w * r.d >= 7 && Math.min(r.w, r.d) >= 2).sort((a, b) => b.w * b.d - a.w * a.d);
  beds.forEach((r, i) => { r.name = i || beds.length === 1 ? `Chambre ${i + 1}` : "Suite parentale"; });
  free.filter((r) => r !== bath && !beds.includes(r)).forEach((r, i) => { r.name = r.w * r.d < 2.2 ? (i ? `Placard ${i + 1}` : "WC") : Math.min(r.w, r.d) < 1.8 ? "Dégagement" : i ? `Dressing ${i + 1}` : "Dressing"; });
  const upper: DrawingData = { height: copy.height, wall, rooms, openings, networks: [], items: [], wells };
  // Une ouverture qui ne tombe plus sur un mur, ou au-dessus du vide, ne reste pas.
  openings = upper.openings = openings.filter((o) => !drawingIssues({ ...upper, openings: [o] }).length && !(o.kind === "door" && wells.some((w) => { const q = openingRect(upper, o)!; return hit({ x0: q.x0 - 0.5, y0: q.y0 - 0.5, x1: q.x1 + 0.5, y1: q.y1 + 0.5 }, w); })));
  connect(upper, landing ?? rooms[0], () => id("d"));
  // Une chambre a toujours une fenêtre, sur le plus long mur extérieur libre.
  for (const r of rooms) {
    if (!roomUses(r.name).includes("bedroom") || roomGaps(upper, r).some((g) => g.kind === "window")) continue;
    const sides = (["s", "e", "w", "n"] as const).map((side) => {
      const flat = side === "n" || side === "s", len = flat ? r.w : r.d, far = wall + 0.1, width = cm(Math.min(1.6, len - 0.6));
      const out = flat ? { x0: r.x, x1: r.x + r.w, y0: side === "n" ? r.y - far : r.y + r.d, y1: side === "n" ? r.y : r.y + r.d + far } : { y0: r.y, y1: r.y + r.d, x0: side === "w" ? r.x - far : r.x + r.w, x1: side === "w" ? r.x : r.x + r.w + far };
      return { side, len, width, free: !rooms.some((o) => o !== r && hit(box(o), out)) };
    }).filter((q) => q.free && q.width >= 0.6).sort((a, b) => b.len - a.len);
    if (sides[0]) upper.openings.push({ id: id("f"), roomId: r.id, kind: "window", side: sides[0].side, offset: cm((sides[0].len - sides[0].width) / 2), width: sides[0].width, height: cm(Math.min(1.3, copy.height - 1.1)), sill: 1 });
  }
  return tidy(build(base, [...all, { name: copy.name, height: copy.height, rooms, openings: upper.openings, networks: [], items: [] }]));
}

/** Sous-sol sous le niveau le plus bas : mêmes murs, sans fenêtres. */
export function addBasement(d: DrawingData, prefix: string): DrawingData {
  const all = list(d), buried = (d.buried ?? 0) + 1;
  if (all.length >= LIMITS.levels) return d;
  const copy = reid({ ...all[0], name: levelTitle(0, buried), height: 2.4, networks: [], items: [], rooms: all[0].rooms.filter((r) => !roomUses(r.name).includes("outside")) }, prefix);
  const count = new Map<string, number>();
  const rooms = copy.rooms.map((r): Room => {
    const uses = roomUses(r.name), base = uses.includes("garage") ? "Garage" : uses.includes("hall") ? "Dégagement" : r.w * r.d >= 16 ? "Atelier" : r.w * r.d >= 8 ? "Cave" : "Débarras", n = (count.get(base) ?? 0) + 1;
    count.set(base, n);
    return { id: r.id, name: n > 1 ? `${base} ${n}` : base, x: r.x, y: r.y, w: r.w, d: r.d, auto: true };
  });
  const low: Level = { ...copy, rooms, openings: copy.openings.filter((o) => o.kind === "door" && rooms.some((r) => r.id === o.roomId)) };
  const empty: DrawingData = { ...d, upper: undefined, wells: undefined, rooms, openings: [] };
  low.openings = low.openings.filter((o) => { const q = openingRect(empty, o); return q && rooms.some((r) => r.id !== o.roomId && hit(box(r, 0.05), q, 0.02)); }).map((o) => ({ ...o, height: Math.min(o.height, 2.04) }));
  if (d.levelName === levelTitle(0, d.buried) || d.levelName === undefined) all[0] = { ...all[0], name: levelTitle(1, buried) };
  const next = build(d, [low, ...all], buried), stairs = placeStairs(next, 0, `${prefix}-escalier`);
  return tidy(stairs ? putLevel(next, 0, { ...levelData(next, 0), items: [stairs] }) : next);
}

export function removeLevel(d: DrawingData, k: number): DrawingData {
  const all = list(d);
  if (all.length < 2) return d;
  all.splice(k, 1);
  return tidy(build(d, all, Math.max(0, (d.buried ?? 0) - (k < (d.buried ?? 0) ? 1 : 0))));
}
export function renameLevel(d: DrawingData, k: number, name: string): DrawingData {
  const all = list(d);
  all[k] = { ...all[k], name: name.slice(0, 80) || levelTitle(k, d.buried) };
  return build(d, all);
}
/** Décale tout un niveau, pour poser ses murs sur ceux du dessous. */
export function moveLevel(d: DrawingData, k: number, dx: number, dy: number): DrawingData {
  const l = levelData(d, k), at = <P extends { x: number; y: number }>(p: P): P => ({ ...p, x: cm(p.x + dx), y: cm(p.y + dy) });
  return tidy(putLevel(d, k, { ...l, rooms: l.rooms.map(at), networks: l.networks.map((n) => ({ ...n, source: n.source && at(n.source), points: n.points.map(at) })) }));
}

/** Rang d'un niveau d'après son nom : -1 sous-sol, 0 rez-de-chaussée, 1 premier étage… Null si le nom ne le dit pas. */
export function rankOf(name: string): number | null {
  const n = name.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
  const digit = Number(n.match(/(?:r\s*\+|r\s*-|n\+|niveau|etage|sous-?sol|\bss)\s*(\d)/)?.[1] ?? n.match(/(\d)\s*(?:er|e|eme|nd)?\s*(?:etage|sous-?sol)/)?.[1] ?? NaN);
  if (/sous-?sol|\bss\b|\bss\d|r\s*-\s*\d|\bcave\b/.test(n)) return -(digit || 1);
  if (/rez|\brdc\b|\brdj\b|plain[- ]pied/.test(n)) return 0;
  if (/comble|grenier|mezzanine/.test(n)) return 90;
  if (/r\s*\+\s*\d|etage|niveau\s*\d/.test(n)) return Number.isNaN(digit) ? (/premier/.test(n) ? 1 : /deuxieme|second/.test(n) ? 2 : /troisieme/.test(n) ? 3 : 1) : digit;
  return null;
}
/** Escaliers proposés là où il en manque un. */
function link(d: DrawingData, prefix: string): DrawingData {
  let out = d;
  for (let k = 0; k + 1 < levelCount(d); k++) {
    const l = levelData(out, k), s = l.items.some((i) => isStairs(i.kind)) ? null : placeStairs(out, k, `${prefix}-escalier${k + 1}`);
    if (s) out = putLevel(out, k, { ...l, items: [...l.items, s] });
  }
  return tidy(out);
}
/**
 * Réunit des niveaux dessinés à part. Rangés d'après leur nom, sinon dans l'ordre donné. `align` : les angles haut gauche des murs
 * se superposent ; sinon les niveaux gardent leur position (même plan d'origine). Escaliers proposés là où il en manque.
 */
export function stackLevels(shared: DrawingData, parts: { name: string; data: DrawingData }[], prefix: string, align: boolean): DrawingData {
  const ranks = parts.map((p) => rankOf(p.name)), sorted = ranks.every((r) => r != null) && new Set(ranks).size === ranks.length;
  const order = parts.map((p, i) => ({ p, rank: ranks[i], i })).sort((a, b) => (sorted ? a.rank! - b.rank! : a.i - b.i)).slice(0, LIMITS.levels);
  const buried = sorted ? Math.min(order.length - 1, order.filter((o) => o.rank! < 0).length) : 0;
  const corner = (d: DrawingData) => [Math.min(...d.rooms.map((r) => r.x)), Math.min(...d.rooms.map((r) => r.y))];
  const ground = corner(order[buried].p.data);
  const all = order.map(({ p, i }) => {
    const [dx, dy] = align ? corner(p.data).map((v, a) => ground[a] - v) : [0, 0], at = <P extends { x: number; y: number }>(q: P): P => ({ ...q, x: cm(q.x + dx), y: cm(q.y + dy) }), { height, rooms, openings, networks, items } = p.data;
    return reid({ name: p.name, height, openings, items, rooms: rooms.map(at), networks: networks.map((n) => ({ ...n, source: n.source && at(n.source), points: n.points.map(at) })) }, `${prefix}${i}`);
  });
  return link(build(shared, all, buried), prefix);
}
/** Ajoute les niveaux d'un autre plan à celui-ci. Les pièces déjà là gardent leurs identifiants, donc leurs liens avec le chantier. */
export function mergeDrawing(d: DrawingData, own: string, other: DrawingData, name: string, prefix: string): DrawingData {
  const mine = list(d), theirs = list(other), n = theirs.length > 1 ? theirs.map((l) => l.name) : [rankOf(other.levelName ?? "") != null ? other.levelName! : name];
  const titles = mine.length > 1 || (d.levelName && rankOf(d.levelName) != null) ? mine.map((l) => l.name) : [own];
  const corner = (r: Room[]) => [Math.min(...r.map((x) => x.x)), Math.min(...r.map((x) => x.y))], [gx, gy] = corner(d.rooms), [ox, oy] = corner(other.rooms), dx = gx - ox, dy = gy - oy;
  const at = <P extends { x: number; y: number }>(q: P): P => ({ ...q, x: cm(q.x + dx), y: cm(q.y + dy) });
  const parts = [...mine.map((l, i) => ({ l, title: titles[i], mine: true })), ...theirs.map((l, i) => ({ l: reid({ ...l, rooms: l.rooms.map(at), networks: l.networks.map((q) => ({ ...q, source: q.source && at(q.source), points: q.points.map(at) })) }, `${prefix}${i}`), title: n[i], mine: false }))];
  const ranks = parts.map((p) => rankOf(p.title)), sorted = ranks.every((r) => r != null) && new Set(ranks).size === ranks.length;
  const order = parts.map((p, i) => ({ ...p, rank: ranks[i] ?? i })).sort((a, b) => (sorted ? a.rank - b.rank : 0)).slice(0, LIMITS.levels);
  const buried = sorted ? order.filter((o) => o.rank < 0).length : d.buried ?? 0;
  const out = build(d, order.map((o, k) => ({ ...o.l, name: rankOf(o.title) == null || o.title.length > 40 ? levelTitle(k, buried) : o.title })), Math.min(buried, order.length - 1));
  return link(out, prefix);
}
