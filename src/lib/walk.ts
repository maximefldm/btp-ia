/**
 * Visite à pied d'un volume 3D : sol sous les pieds, murs infranchissables, marches franchies. Mètres, axe Y vers le haut.
 * Les triangles sont rangés dans une grille vue de dessus : une grande maquette reste fluide sur un téléphone.
 */
export const EYE = 1.65;
const RADIUS = 0.22; // demi-largeur d'une personne
const HEAD = 1.75;
const STEP = 0.45; // marche ou seuil franchi sans effort
const DROP = 0.6; // au-delà, c'est un vide : on s'arrête au bord

export interface Spot { x: number; y: number; z: number }
export interface Walk {
  /** 9 nombres par triangle : seulement ce qui arrête ou porte une personne (pas les portes). */
  triangles: Float32Array;
  /** Sol extérieur, ou sol de secours quand la maquette n'en a pas. null : aucun. */
  ground: number | null;
  start: Spot;
  /** Direction du regard au départ, en radians. */
  yaw: number;
  /** Regard vers le haut (positif) ou le bas, 0 par défaut. */
  pitch?: number;
  /** Nom du lieu, affiché pendant la visite. */
  where?: (x: number, z: number, y: number) => string | null;
}

export class WalkWorld {
  private readonly cells = new Map<number, number[]>();
  private readonly size: number;
  private readonly x0: number;
  private readonly z0: number;
  private readonly cols: number;
  constructor(private readonly t: Float32Array, private readonly ground: number | null) {
    let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
    for (let i = 0; i < t.length; i += 3) {
      x0 = Math.min(x0, t[i]); x1 = Math.max(x1, t[i]);
      z0 = Math.min(z0, t[i + 2]); z1 = Math.max(z1, t[i + 2]);
    }
    this.size = Math.max(1, (x1 - x0) / 150 || 0, (z1 - z0) / 150 || 0);
    this.x0 = x0;
    this.z0 = z0;
    this.cols = Math.ceil((x1 - x0) / this.size) + 2 || 1;
    for (let i = 0; i < t.length; i += 9) this.around(Math.min(t[i], t[i + 3], t[i + 6]), Math.max(t[i], t[i + 3], t[i + 6]), Math.min(t[i + 2], t[i + 5], t[i + 8]), Math.max(t[i + 2], t[i + 5], t[i + 8]), (k) => {
      const list = this.cells.get(k);
      if (list) list.push(i);
      else this.cells.set(k, [i]);
    });
  }

  private around(x0: number, x1: number, z0: number, z1: number, each: (key: number) => void) {
    const c = (v: number) => Math.floor(v / this.size);
    for (let j = Math.max(c(z0 - this.z0), 0); j <= c(z1 - this.z0); j++) for (let i = Math.max(c(x0 - this.x0), 0); i <= Math.min(c(x1 - this.x0), this.cols - 1); i++) each(j * this.cols + i);
  }

  /** Hauteurs de toutes les surfaces à la verticale d'un point. */
  heights(x: number, z: number): number[] {
    const out: number[] = [];
    const { t } = this;
    this.around(x, x, z, z, (k) => {
      for (const i of this.cells.get(k) ?? []) {
        const ax = t[i], az = t[i + 2], bx = t[i + 3] - ax, bz = t[i + 5] - az, cx = t[i + 6] - ax, cz = t[i + 8] - az;
        const area = bx * cz - cx * bz;
        if (Math.abs(area) < 1e-9) continue; // surface verticale
        const u = ((x - ax) * cz - cx * (z - az)) / area, v = (bx * (z - az) - (x - ax) * bz) / area;
        if (u >= -1e-6 && v >= -1e-6 && u + v <= 1 + 1e-6) out.push(t[i + 1] + u * (t[i + 4] - t[i + 1]) + v * (t[i + 7] - t[i + 1]));
      }
    });
    return out;
  }

  /** Sol atteignable depuis la hauteur `y`. null : vide. */
  floor(x: number, z: number, y: number): number | null {
    const reach = this.heights(x, z).filter((h) => h <= y + STEP && h >= y - DROP);
    if (this.ground != null && Math.abs(this.ground - y) <= DROP) reach.push(this.ground);
    return reach.length ? Math.max(...reach) : null;
  }

  /** Distance au plus proche obstacle, entre la hauteur d'une marche et celle de la tête, limitée à `max`. */
  clearance(x: number, z: number, y: number, max = RADIUS): number {
    const lo = y + STEP, hi = y + HEAD, { t } = this;
    let best = max;
    this.around(x - max, x + max, z - max, z + max, (k) => {
      for (const i of this.cells.get(k) ?? []) {
        if (Math.max(t[i + 1], t[i + 4], t[i + 7]) <= lo || Math.min(t[i + 1], t[i + 4], t[i + 7]) >= hi) continue;
        best = Math.min(best, distance(clip(clip([[t[i], t[i + 1], t[i + 2]], [t[i + 3], t[i + 4], t[i + 5]], [t[i + 6], t[i + 7], t[i + 8]]], lo, 1), hi, -1), x, z));
      }
    });
    return best;
  }

  /** Avance de (dx, dz). Contre un mur, on glisse le long ; coincé, on ne bouge pas. */
  move(p: Spot, dx: number, dz: number): Spot {
    const n = Math.max(1, Math.ceil(Math.hypot(dx, dz) / 0.08));
    let at = p;
    for (let i = 0; i < n; i++) {
      const next = this.try(at, dx / n, dz / n) ?? this.try(at, dx / n, 0) ?? this.try(at, 0, dz / n);
      if (!next) break;
      at = next;
    }
    return at;
  }

  private try(p: Spot, dx: number, dz: number): Spot | null {
    if (!dx && !dz) return null;
    const x = p.x + dx, z = p.z + dz;
    const y = this.floor(x, z, p.y);
    if (y == null) return null;
    const free = this.clearance(x, z, y);
    // Déjà trop près d'un obstacle : s'en éloigner reste possible.
    return free >= RADIUS || free > this.clearance(p.x, p.z, p.y) ? { x, y, z } : null;
  }

  /** Meilleur point de départ dans une emprise : au sol, dégagé, de préférence sous un plafond. `level` : hauteurs de sol acceptées. */
  findStart(area: { x0: number; x1: number; z0: number; z1: number }, level: { y0: number; y1: number }): Spot | null {
    const spots: { at: Spot; score: number }[] = [];
    const N = 24;
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
      const x = area.x0 + ((i + 0.5) / N) * (area.x1 - area.x0), z = area.z0 + ((j + 0.5) / N) * (area.z1 - area.z0);
      const all = this.heights(x, z);
      const floors = all.filter((h) => h >= level.y0 && h <= level.y1);
      if (this.ground != null && this.ground >= level.y0 && this.ground <= level.y1) floors.push(this.ground);
      for (const y of new Set(floors)) {
        const free = this.clearance(x, z, y, 2);
        if (free >= RADIUS) spots.push({ at: { x, y, z }, score: free + (all.some((h) => h > y + HEAD && h < y + 6) ? 3 : 0) });
      }
    }
    spots.sort((a, b) => b.score - a.score);
    // Vérification plus lourde : seulement sur les mieux placés.
    return (spots.filter((_, i) => i % Math.ceil(spots.length / 60) === 0).find((s) => this.enclosed(s.at.x, s.at.z, s.at.y)) ?? spots[0])?.at ?? null;
  }

  /** Entouré d'obstacles dans au moins trois directions sur quatre : on est dans une pièce, pas sur le terrain. */
  private enclosed(x: number, z: number, y: number) {
    return [[1, 0], [-1, 0], [0, 1], [0, -1]].filter(([a, b]) => {
      for (let d = 0.3; d < 15; d += 0.3) if (this.clearance(x + a * d, z + b * d, y, 0.2) < 0.2) return true;
      return false;
    }).length >= 3;
  }
}

type P3 = [number, number, number];
/** Garde la partie d'un polygone au-dessus (sign 1) ou au-dessous (sign -1) d'une hauteur. */
function clip(poly: P3[], h: number, sign: 1 | -1): P3[] {
  const out: P3[] = [];
  poly.forEach((a, i) => {
    const b = poly[(i + 1) % poly.length];
    const da = (a[1] - h) * sign, db = (b[1] - h) * sign;
    if (da >= 0) out.push(a);
    if (da * db < 0) {
      const k = da / (da - db);
      out.push([a[0] + k * (b[0] - a[0]), h, a[2] + k * (b[2] - a[2])]);
    }
  });
  return out;
}

/** Distance vue de dessus entre un point et un polygone (0 à l'intérieur). */
function distance(poly: P3[], x: number, z: number) {
  let best = Infinity, left = false, right = false;
  poly.forEach((a, i) => {
    const b = poly[(i + 1) % poly.length];
    const ex = b[0] - a[0], ez = b[2] - a[2], l = ex * ex + ez * ez;
    const k = l ? Math.min(1, Math.max(0, ((x - a[0]) * ex + (z - a[2]) * ez) / l)) : 0;
    best = Math.min(best, Math.hypot(x - a[0] - k * ex, z - a[2] - k * ez));
    const side = ex * (z - a[2]) - ez * (x - a[0]);
    if (side > 1e-9) left = true;
    else if (side < -1e-9) right = true;
  });
  return left !== right ? 0 : best;
}
