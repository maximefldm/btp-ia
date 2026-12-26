import { Matters, type Pile } from "./furniture-3d";
import { STYLE_3D } from "./styles-3d";
import { standing } from "./house-3d";
import { assemble } from "./house-model";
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
export async function sceneFile(d: DrawingData, kind: RenderKind, eye: Eye | null, evening = false): Promise<{ file: Blob; stops: RenderStop[] }> {
  const three = await import("three");
  const matters = new Matters(three, 1, undefined, d.style);
  await matters.load(d.items.map((i) => i.kind));
  const b = bounds(d), rooms = d.rooms.filter(inside), stops = rooms.map((r) => middle(d, r));
  // Portes fermées pour le film ; ailleurs, seulement celles qui boucheraient la vue.
  const eyes = kind === "visit" ? stops.map((s) => s.at) : eye?.inside ? [eye.position] : [];
  const near = (s: Swing) => eyes.some(([x, , y]) => {
    const [ax, ay] = s.hinge, [bx, by] = s.open, t = Math.max(0, Math.min(1, ((x - ax) * (bx - ax) + (y - ay) * (by - ay)) / s.leaf ** 2));
    return Math.hypot(ax + (bx - ax) * t - x, ay + (by - ay) * t - y) < 0.9;
  });
  const h = assemble(three, d, matters.models, true, kind === "film" ? () => true : near);
  const chunks: ArrayBuffer[] = [], meshes: { matter: string; count: number; roof: boolean }[] = [], placed: { name: string; matrix: number[]; roof: boolean }[] = [];
  const keep = (matter: string, position: Float32Array, normal: Float32Array, uv: Float32Array, roof: boolean) => {
    meshes.push({ matter, count: position.length / 3, roof });
    for (const a of [position, normal, uv]) chunks.push(a.slice().buffer);
  };
  const pile = (p: Pile, roof = false) => {
    placed.push(...p.placed.map((x) => ({ ...x, roof })));
    for (const m of p.meshes(matters)) {
      keep(m.userData.matter, m.geometry.getAttribute("position").array as Float32Array, m.geometry.getAttribute("normal").array as Float32Array, m.geometry.getAttribute("uv").array as Float32Array, roof);
      m.geometry.dispose();
    }
  };
  [h.all, h.outside, ...h.own.values()].forEach((p) => pile(p));
  [h.onFoot, h.slab, h.cover].forEach((p) => pile(p, true));
  for (const p of h.panels) {
    // Plafond à 5 mm sous la dalle : deux surfaces confondues donneraient une tache noire.
    const c = p.corners.map(([x, y, z]) => new three.Vector3(x, p.matter === "ceiling" ? z - 0.005 : z, y)), n = c[1].clone().sub(c[0]).cross(c[2].clone().sub(c[0])).normalize(), ix = [0, 1, 2, 0, 2, 3];
    keep(p.matter, new Float32Array(ix.flatMap((i) => c[i].toArray())), new Float32Array(ix.flatMap(() => n.toArray())), new Float32Array(ix.flatMap((i) => p.uv[i])), p.roof);
  }
  matters.dispose();
  const bulbs = [...[...h.own.values()].flatMap((p) => p.bulbs.map((b) => [b, false] as const)), ...h.onFoot.bulbs.map((b) => [b, true] as const)].map(([b, roof]) => [b.shape, b.x, b.y, b.z, b.r, b.h, b.power, roof]);

  const lamps = d.items.filter((i) => i.kind === "light").map((i) => { const r = d.rooms.find((x) => x.id === i.roomId)!; return [r.x + i.x, d.height - 0.09, r.y + i.y, i.w / 2]; });
  const rugs = d.items.filter((i) => i.kind === "rug").map((i) => { const r = d.rooms.find((x) => x.id === i.roomId)!; return [r.x + i.x, r.y + i.y, i.w, i.d, i.angle]; });
  const head = JSON.stringify({
    version: 1, evening, bulbs, tones: STYLE_3D[d.style ?? "modern"].tones, windows: d.openings.filter((o) => o.kind === "window").flatMap((o) => { const r = openingRect(d, o); return r ? [[r.x0, r.y0, r.x1, r.y1, o.sill, Math.min(d.height, o.sill + o.height), "nswe".indexOf(o.side)]] : []; }), kind, height: d.height, bounds: [b.x0, b.y0, b.x1, b.y1], meshes, placed, lamps, rugs, eye, stops, rooms: rooms.map((r) => [r.x, r.y, r.x + r.w, r.y + r.d]),
    shots: kind === "film" ? [outsideShot(d), ...rooms.filter((r) => r.w * r.d >= 3).map((r) => roomShot(d, r))] : [],
  });
  const bytes = new TextEncoder().encode(head), length = new DataView(new ArrayBuffer(4));
  length.setUint32(0, bytes.length, true);
  const raw = new Blob([length.buffer, bytes, ...chunks]);
  return { file: await new Response(raw.stream().pipeThrough(new CompressionStream("gzip"))).blob(), stops: stops.map(({ name, yaw }) => ({ name, yaw })) };
}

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

/** Début du film : la maison ouverte, vue de haut, qui tourne doucement. */
function outsideShot(d: DrawingData): Shot {
  const b = bounds(d), c = [(b.x0 + b.x1) / 2, 0.4, (b.y0 + b.y1) / 2], far = Math.hypot(b.x1 - b.x0, b.y1 - b.y0) * 1.35;
  const at = (turn: number, up: number) => [c[0] + Math.sin(turn) * far * 0.72, up * far, c[2] + Math.cos(turn) * far * 0.72];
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
