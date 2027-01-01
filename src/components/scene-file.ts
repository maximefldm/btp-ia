import { Matters, type Pile } from "./furniture-3d";
import { STYLE_3D } from "./styles-3d";
import { standing } from "./house-3d";
import { assemble, places } from "./house-model";
import { roof3d } from "./roof-3d";
import { allItems, startLevel, storeys } from "@/lib/levels";
import { bounds, openingRect, type DrawingData, type Room } from "@/lib/drawing";
import { def, footprint, roomUses, type Item, type Swing } from "@/lib/furniture";
import type { RenderKind, RenderStop } from "@/lib/renders";

export interface Shot { room: string | null; /** Position et regard au début puis à la fin, en mètres (x, hauteur, profondeur). */ from: number[]; to: number[]; lookFrom: number[]; lookTo: number[]; fov: number }
/** Point de vue actuel : position, regard, angle vertical en degrés, largeur / hauteur. `inside` : visite à pied, donc avec plafonds. */
export interface Eye { position: number[]; look: number[]; fov: number; aspect: number; inside: boolean }

const EYE = 1.5;
const inside = (r: Room) => !roomUses(r.name).includes("outside");

/**
 * Fichier envoyé au serveur d'images (render/scene.py) : volumes, noms des matières et des modèles, lampes, points de vue.
 * Aucune donnée du chantier ni du client n'y figure. Les photos de matières et les modèles fins sont déjà sur le serveur.
 */
export async function sceneFile(d: DrawingData, kind: RenderKind, eye: Eye | null, evening = false, /** Niveau regardé, ou null pour la maison entière avec son toit. */ level: number | null = startLevel(d)): Promise<{ file: Blob; stops: RenderStop[] }> {
  const three = await import("three");
  const matters = new Matters(three, 1, undefined, d.style);
  await matters.load(allItems(d).map((i) => i.kind));
  // Vue de dehors sur un niveau : ceux du dessus sont ôtés, et son plafond avec eux.
  const cut = kind === "photo" && !eye?.inside ? level : null, closed = kind === "film" ? startLevel(d) == null : kind === "photo" && !eye?.inside && level == null;
  const floors = places(d).filter((l) => cut == null || l.index <= cut), up = (v: number[], z: number) => [v[0], v[1] + z, v[2]];
  const rooms = floors.flatMap((l) => l.data.rooms.filter(inside).map((r) => ({ l, r })));
  const stops = rooms.slice(0, 60).map(({ l, r }) => { const m = middle(l.data, r); return { ...m, name: floors.length > 1 ? `${r.name}, ${l.name}`.slice(0, 80) : r.name, at: up(m.at, l.z) }; });
  // Portes fermées pour le film ; ailleurs, seulement celles qui boucheraient la vue.
  const eyes = kind === "visit" ? stops.map((s) => s.at) : eye?.inside ? [eye.position] : [];
  const near = (z: number) => (s: Swing) => eyes.some(([x, h, y]) => {
    if (h < z || h > z + 2.6) return false;
    const [ax, ay] = s.hinge, [bx, by] = s.open, t = Math.max(0, Math.min(1, ((x - ax) * (bx - ax) + (y - ay) * (by - ay)) / s.leaf ** 2));
    return Math.hypot(ax + (bx - ax) * t - x, ay + (by - ay) * t - y) < 0.9;
  });
  const chunks: ArrayBuffer[] = [], meshes: { matter: string; count: number; roof: boolean }[] = [], placed: { name: string; matrix: number[]; roof: boolean }[] = [], bulbs: (string | number | boolean)[][] = [];
  const keep = (matter: string, position: Float32Array, normal: Float32Array, uv: Float32Array, roof: boolean) => {
    meshes.push({ matter, count: position.length / 3, roof });
    for (const a of [position, normal, uv]) chunks.push(a.slice().buffer);
  };
  const pile = (p: Pile, roof = false) => {
    placed.push(...p.placed.map((x) => ({ ...x, roof })));
    bulbs.push(...p.bulbs.map((b) => [b.shape, b.x, b.y, b.z, b.r, b.h, b.power, roof]));
    for (const m of p.meshes(matters)) {
      keep(m.userData.matter, m.geometry.getAttribute("position").array as Float32Array, m.geometry.getAttribute("normal").array as Float32Array, m.geometry.getAttribute("uv").array as Float32Array, roof);
      m.geometry.dispose();
    }
  };
  const crown = cut == null ? roof3d(three, d, true) : null;
  floors.forEach((l, k) => {
    // `roof` : ce que la vue ouverte de dessus enlève, c'est-à-dire le plafond du dernier niveau montré.
    const h = assemble(three, l.data, matters.models, true, kind === "film" ? () => true : near(l.z), l.place), top = k === floors.length - 1;
    [h.all, h.gate, ...h.own.values()].forEach((p) => pile(p));
    // Tranche des murs coupés : sur une maison entière, elle ferait un trait sur la façade.
    if (top && !crown) pile(h.outside);
    [h.onFoot, h.slab, h.cover].forEach((p) => pile(p, top));
    for (const p of h.panels) {
      // Plafond à 5 mm sous la dalle : deux surfaces confondues donneraient une tache noire.
      const c = p.corners.map(([x, y, z]) => new three.Vector3(x, p.matter === "ceiling" ? z - 0.005 : z, y)), n = c[1].clone().sub(c[0]).cross(c[2].clone().sub(c[0])).normalize(), ix = [0, 1, 2, 0, 2, 3];
      keep(p.matter, new Float32Array(ix.flatMap((i) => c[i].toArray())), new Float32Array(ix.flatMap(() => n.toArray())), new Float32Array(ix.flatMap((i) => p.uv[i])), p.roof && top);
    }
  });
  if (crown) pile(crown, true);
  matters.dispose();

  const each = <T,>(fn: (l: (typeof floors)[number]) => T[]) => floors.flatMap(fn), all = each((l) => [bounds(l.data)]).filter((b) => Number.isFinite(b.x0));
  const b = { x0: Math.min(...all.map((q) => q.x0)), y0: Math.min(...all.map((q) => q.y0)), x1: Math.max(...all.map((q) => q.x1)), y1: Math.max(...all.map((q) => q.y1)) };
  const placedItems = (l: (typeof floors)[number], kind: Item["kind"]) => l.data.items.filter((i) => i.kind === kind).map((i) => ({ i, r: l.data.rooms.find((x) => x.id === i.roomId)! }));
  const head = JSON.stringify({
    version: 2, evening, closed, bulbs, tones: STYLE_3D[d.style ?? "modern"].tones, kind, bounds: [b.x0, b.y0, b.x1, b.y1], meshes, placed, stops,
    windows: each((l) => l.data.openings.filter((o) => o.kind === "window").flatMap((o) => { const r = openingRect(l.data, o); return r ? [[r.x0, r.y0, r.x1, r.y1, l.z + o.sill, l.z + Math.min(l.data.height, o.sill + o.height), "nswe".indexOf(o.side)]] : []; })),
    lamps: each((l) => placedItems(l, "light").map(({ i, r }) => [r.x + i.x, l.z + l.data.height - 0.09, r.y + i.y, i.w / 2])),
    rugs: each((l) => placedItems(l, "rug").map(({ i, r }) => [r.x + i.x, r.y + i.y, i.w, i.d, i.angle, l.z])),
    // Terrain creusé sous la maison.
    holes: each((l) => (l.z < -0.01 ? l.data.rooms.map((r) => [r.x - d.wall, r.y - d.wall, r.x + r.w + d.wall, r.y + r.d + d.wall]) : [])),
    eye: eye && { ...eye, inside: eye.inside || closed }, rooms: rooms.map(({ l, r }) => [r.x, r.y, r.x + r.w, r.y + r.d, l.z, l.z + l.data.height]),
    shots: kind === "film" ? [outsideShot(b, closed ? facade(d) : 0), ...rooms.filter(({ r }) => r.w * r.d >= 3).map(({ l, r }) => { const s = roomShot(l.data, r); return { ...s, from: up(s.from, l.z), to: up(s.to, l.z), lookFrom: up(s.lookFrom, l.z), lookTo: up(s.lookTo, l.z) }; })] : [],
  });
  const bytes = new TextEncoder().encode(head), length = new DataView(new ArrayBuffer(4));
  length.setUint32(0, bytes.length, true);
  const raw = new Blob([length.buffer, bytes, ...chunks]);
  return { file: await new Response(raw.stream().pipeThrough(new CompressionStream("gzip"))).blob(), stops: stops.map(({ name, yaw }) => ({ name, yaw })) };
}
/** Hauteur de la façade au-dessus du jardin. */
const facade = (d: DrawingData) => { const top = storeys(d).at(-1)!; return top.z + top.data.height; };

/** Visite 360° : l'endroit le plus dégagé de la pièce, le premier regard vers son centre. */
function middle(d: DrawingData, r: Room) {
  const feet = d.items.filter((i) => i.roomId === r.id && !def(i.kind).layer).map((i) => footprint(i)), c = [r.w / 2, r.d / 2];
  let best = { x: c[0], y: c[1], k: -Infinity };
  for (let x = 0.4; x <= r.w - 0.4; x += 0.15) for (let y = 0.4; y <= r.d - 0.4; y += 0.15) {
    const room = Math.min(x, y, r.w - x, r.d - y, ...feet.map((f) => Math.hypot(Math.max(f.x0 - x, 0, x - f.x1), Math.max(f.y0 - y, 0, y - f.y1))));
    const k = Math.min(room, 0.9) - Math.hypot(x - c[0], y - c[1]) * 0.12;
    if (k > best.k) best = { x, y, k };
  }
  const off = Math.hypot(best.x - c[0], best.y - c[1]);
  return { id: r.id, name: r.name, at: [r.x + best.x, EYE, r.y + best.y], yaw: off > 0.4 ? Math.atan2(best.x - c[0], best.y - c[1]) : standing(d, r).yaw };
}

/** Début du film : la maison ouverte vue de haut, ou fermée avec son toit (`high`, hauteur de façade), qui tourne doucement. */
function outsideShot(b: { x0: number; x1: number; y0: number; y1: number }, high: number): Shot {
  const c = [(b.x0 + b.x1) / 2, high ? high * 0.55 : 0.4, (b.y0 + b.y1) / 2], far = Math.hypot(b.x1 - b.x0, b.y1 - b.y0, high * 2) * 1.35;
  const at = (turn: number, up: number) => [c[0] + Math.sin(turn) * far * 0.72, high ? high * (up + 0.4) : up * far, c[2] + Math.cos(turn) * far * 0.72];
  return { room: null, from: at(0.2, 0.95), to: at(0.75, 0.78), lookFrom: c, lookTo: c, fov: 34 };
}

/** Un plan par pièce : la caméra glisse lentement, sans traverser un meuble, le regard posé sur la pièce. */
function roomShot(d: DrawingData, r: Room): Shot {
  const s = standing(d, r), far = 2.6, target = [s.x - Math.sin(s.yaw) * far, 1.05, s.y - Math.cos(s.yaw) * far];
  const tall = (i: Item) => (def(i.kind).z ?? 0) < EYE + 0.1 && (def(i.kind).z ?? 0) + def(i.kind).h > EYE - 0.25 && !def(i.kind).layer;
  const blocks = d.items.filter((i) => i.roomId === r.id && tall(i)).map((i) => footprint(i));
  const free = (x: number, y: number) => x > r.x + 0.25 && x < r.x + r.w - 0.25 && y > r.y + 0.25 && y < r.y + r.d - 0.25 && blocks.every((f) => Math.hypot(Math.max(r.x + f.x0 - x, 0, x - r.x - f.x1), Math.max(r.y + f.y0 - y, 0, y - r.y - f.y1)) > 0.22);
  let best = [0, 0];
  for (const turn of [Math.PI / 2, -Math.PI / 2, Math.PI / 4, -Math.PI / 4, 0]) {
    const [dx, dy] = [-Math.sin(s.yaw + turn), -Math.cos(s.yaw + turn)];
    let k = 0;
    while (k < 1.1 && free(s.x + dx * (k + 0.1), s.y + dy * (k + 0.1))) k += 0.1;
    if (k > Math.hypot(...best) + 0.15) best = [dx * k, dy * k];
  }
  return { room: r.id, from: [s.x, EYE, s.y], to: [s.x + best[0], EYE - 0.12, s.y + best[1]], lookFrom: target, lookTo: [target[0] + best[0] * 0.25, 1, target[2] + best[1] * 0.25], fov: 58 };
}
