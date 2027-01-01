import type { ScanBox } from "./scan";

/**
 * Relevé guidé d'une pièce avec n'importe quel téléphone : la personne tourne sur elle-même et vise chaque coin au sol.
 * L'inclinaison du téléphone et sa hauteur donnent la distance, sa rotation donne la direction.
 * Repère : la personne à l'origine, x vers la droite du plan, y vers le bas, en mètres.
 */
export interface Aim { /** Direction, en radians, dans le sens des aiguilles d'une montre. */ yaw: number; /** Vers le haut positif, en radians. */ pitch: number }
export interface Spot { x: number; y: number }
export interface Gap { kind: "door" | "window"; wall: number; /** Le long du mur, depuis son début. */ from: number; to: number; bottom: number; top: number }
export interface Survey { corners: Spot[]; height: number; gaps: Gap[]; /** Murs en biais redressés. */ bent: number }

/** Le téléphone tourne autour de la personne, à bout de bras plié. */
const ARM = 0.3;
/** Hauteur du téléphone tenu devant les yeux. */
export const eyeOf = (tall: number) => tall - 0.12;
const RAD = Math.PI / 180;
export const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));

/** Direction visée par la caméra arrière, d'après les angles « deviceorientation » du navigateur (en degrés). */
export function aimOf(alpha: number, beta: number, gamma: number): Aim {
  const [a, b, g] = [alpha * RAD, beta * RAD, gamma * RAD];
  const east = -(Math.cos(a) * Math.sin(g) + Math.cos(g) * Math.sin(a) * Math.sin(b));
  const north = -(Math.sin(a) * Math.sin(g) - Math.cos(a) * Math.cos(g) * Math.sin(b));
  return { yaw: Math.atan2(east, north), pitch: Math.asin(Math.max(-1, Math.min(1, -Math.cos(b) * Math.cos(g)))) };
}
/** Moyenne de quelques mesures : la main tremble, surtout en touchant l'écran. */
export function steady(list: Aim[]): Aim {
  const sum = (f: (a: Aim) => number) => list.reduce((s, a) => s + f(a), 0);
  return { yaw: Math.atan2(sum((a) => Math.sin(a.yaw)), sum((a) => Math.cos(a.yaw))), pitch: sum((a) => a.pitch) / list.length };
}

/** Endroit du sol visé. Null si la visée est trop haute pour toucher le sol à moins de 15 mètres. */
export function floorSpot(aim: Aim, eye: number): Spot | null {
  const far = aim.pitch < 0 ? eye / Math.tan(-aim.pitch) : Infinity;
  if (!(far < 15)) return null;
  return { x: (ARM + far) * Math.sin(aim.yaw), y: -(ARM + far) * Math.cos(aim.yaw) };
}

/** Le capteur dérive un peu pendant le tour : l'écart relevé en revenant au premier coin est réparti sur tous. */
export const drift = (first: Aim, again: Aim) => wrap(again.yaw - first.yaw);
export const undrift = (aims: Aim[], off: number) => aims.map((a, i) => ({ ...a, yaw: a.yaw - (off * i) / aims.length }));

export const area = (l: Spot[]) => Math.abs(l.reduce((s, p, i) => { const q = l[(i + 1) % l.length]; return s + p.x * q.y - q.x * p.y; }, 0)) / 2;
export const wallLength = (l: Spot[], i: number) => { const a = l[i], b = l[(i + 1) % l.length]; return Math.hypot(b.x - a.x, b.y - a.y); };

/** Contour remis d'équerre. Null si les coins visés ne forment pas une pièce. `turn` : rotation appliquée au plan. */
export function square(raw: Spot[]): { corners: Spot[]; turn: number; bent: number } | null {
  if (raw.length < 4) return null;
  let sin = 0, cos = 0;
  raw.forEach((p, i) => { const q = raw[(i + 1) % raw.length], a = Math.atan2(q.y - p.y, q.x - p.x), l = Math.hypot(q.x - p.x, q.y - p.y); sin += l * Math.sin(4 * a); cos += l * Math.cos(4 * a); });
  const turn = -Math.atan2(sin, cos) / 4;
  let pts = raw.map((p) => rotate(p, turn)), bent = 0;
  const flat = (a: Spot, b: Spot) => Math.abs(b.x - a.x) > Math.abs(b.y - a.y);
  pts.forEach((p, i) => { const q = pts[(i + 1) % pts.length], [u, v] = [Math.abs(q.x - p.x), Math.abs(q.y - p.y)]; if (Math.max(u, v) > 0.5 && Math.atan2(Math.min(u, v), Math.max(u, v)) > 18 * RAD) bent++; });
  // Deux murs de suite dans la même direction n'en font qu'un.
  for (let again = true; again && pts.length >= 4;) {
    const n = pts.length, k = pts.findIndex((p, i) => flat(pts[(i + n - 1) % n], p) === flat(p, pts[(i + 1) % n]));
    again = k >= 0;
    if (again) pts = pts.filter((_, i) => i !== k);
  }
  const n = pts.length;
  if (n < 4 || n % 2) return null;
  // Chaque mur passe au milieu de ses deux coins ; les coins sont les croisements des murs.
  const line = pts.map((p, i) => { const q = pts[(i + 1) % n]; return flat(p, q) ? (p.y + q.y) / 2 : (p.x + q.x) / 2; });
  const corners = pts.map((p, i) => { const prev = line[(i + n - 1) % n]; return flat(p, pts[(i + 1) % n]) ? { x: prev, y: line[i] } : { x: line[i], y: prev }; });
  return area(corners) < 0.8 || corners.some((_, i) => wallLength(corners, i) < 0.08) ? null : { corners, turn, bent };
}
const rotate = (p: Spot, a: number): Spot => ({ x: p.x * Math.cos(a) - p.y * Math.sin(a), y: p.x * Math.sin(a) + p.y * Math.cos(a) });

/** Mur touché par la visée, et à quelle distance de son début. Seule la direction compte : aucun besoin de voir le sol. */
export function onWall(corners: Spot[], aim: Aim, turn: number): { wall: number; along: number; far: number } | null {
  const d = rotate({ x: Math.sin(aim.yaw), y: -Math.cos(aim.yaw) }, turn);
  let best: { wall: number; along: number; far: number } | null = null;
  corners.forEach((a, i) => {
    const b = corners[(i + 1) % corners.length], ex = b.x - a.x, ey = b.y - a.y, cross = d.x * ey - d.y * ex;
    if (Math.abs(cross) < 1e-6) return;
    const far = (a.x * ey - a.y * ex) / cross, part = (a.x * d.y - a.y * d.x) / cross;
    if (far > 0.05 && part >= -0.001 && part <= 1.001 && far < (best?.far ?? Infinity)) best = { wall: i, along: part * Math.hypot(ex, ey), far };
  });
  return best;
}
/** Hauteur visée sur un mur. */
const heightAt = (aim: Aim, far: number, eye: number) => eye + Math.max(0.1, far - ARM) * Math.tan(aim.pitch);

export const ceilingOf = (aim: Aim, first: Spot, eye: number) => heightAt(aim, Math.hypot(first.x, first.y), eye);

/** Porte ou fenêtre, visée en haut à gauche puis en bas à droite. Null si les deux visées ne sont pas sur le même mur. */
export function gapOf(kind: Gap["kind"], corners: Spot[], turn: number, a: Aim, b: Aim, eye: number, ceiling: number): Gap | null {
  const p = onWall(corners, a, turn), q = onWall(corners, b, turn);
  if (!p || !q || p.wall !== q.wall || Math.abs(p.along - q.along) < 0.25) return null;
  const top = Math.min(ceiling - 0.02, heightAt(a, p.far, eye)), low = kind === "door" ? 0 : Math.max(0, heightAt(b, q.far, eye));
  if (top - low < 0.25) return null;
  return { kind, wall: p.wall, from: Math.min(p.along, q.along), to: Math.max(p.along, q.along), bottom: low, top };
}

/** Un mur mesuré au mètre met tout le relevé à l'échelle. */
export const rescale = (s: Survey, k: number): Survey => ({ ...s, corners: s.corners.map((p) => ({ x: p.x * k, y: p.y * k })), height: s.height * k, gaps: s.gaps.map((g) => ({ ...g, from: g.from * k, to: g.to * k, bottom: g.bottom * k, top: g.top * k })) });

/** Même forme que les scans d'iPhone Pro : la suite (plan, 3D, métré) est la même. */
export function surveyToScan({ corners, height, gaps }: Survey): Record<string, ScanBox[]> {
  const box = (category: string, wall: number, from: number, to: number, low: number, high: number): ScanBox => {
    const a = corners[wall], b = corners[(wall + 1) % corners.length], l = Math.hypot(b.x - a.x, b.y - a.y), [c, s] = [(b.x - a.x) / l, (b.y - a.y) / l], m = (from + to) / 2;
    return { category, dimensions: [to - from, high - low, category === "wall" ? 0.1 : 0.05], transform: [c, 0, s, 0, 0, 1, 0, 0, -s, 0, c, 0, a.x + c * m, (low + high) / 2, a.y + s * m, 1] };
  };
  return {
    walls: corners.map((_, i) => box("wall", i, 0, wallLength(corners, i), 0, height)),
    doors: gaps.filter((g) => g.kind === "door").map((g) => box("door", g.wall, g.from, g.to, g.bottom, g.top)),
    windows: gaps.filter((g) => g.kind === "window").map((g) => box("window", g.wall, g.from, g.to, g.bottom, g.top)),
    openings: [],
    objects: [],
  };
}
