/**
 * Éclairage réaliste d'une scène fixe : lumière du ciel par les fenêtres, soleil, lampes, et rebonds entre les murs, le sol et les meubles.
 * Calculé une fois, dans des workers, puis gardé dans des textures : l'affichage reste fluide, même sur téléphone.
 * Unités de three.js, mètres, axe Y vers le haut. Aucun accès au navigateur ici : vérifiable en script.
 */
export interface BakeScene {
  /** 9 nombres par triangle, vitres exclues. */
  triangles: Float32Array;
  /** Points de calcul : 3 nombres par point. */
  points: Float32Array;
  normals: Float32Array;
  /** Couleur de la surface au point, linéaire. */
  albedo: Float32Array;
  /** Indices des points de chaque triangle : 3 sommets, ou -1 - n° de panneau. */
  refs: Int32Array;
  /** Par panneau : origine (3), côté u (3), côté v (3), premier point, largeur et hauteur en points. */
  panels: Float32Array;
  /** Lampes : x, y, z, rayon, intensité r, g, b. */
  lamps: Float32Array;
  /** Direction vers le soleil, puis son éclairement r, g, b. */
  sun: Float32Array;
  /** Luminance du ciel au zénith, à l'horizon, puis du terrain. */
  sky: Float32Array;
}

const LEAF = 4;
/** Arbre de boîtes englobantes : trouve le premier triangle touché par un rayon. */
export class Tracer {
  private readonly box: Float32Array;
  private readonly info: Int32Array;
  private readonly order: Uint32Array;
  private readonly t: Float32Array;
  private readonly stack = new Int32Array(64);
  distance = 0;
  constructor(triangles: Float32Array) {
    const n = triangles.length / 9;
    const mid = new Float32Array(n * 3), order = Uint32Array.from({ length: n }, (_, i) => i);
    for (let i = 0; i < n; i++) for (let a = 0; a < 3; a++) mid[i * 3 + a] = (triangles[i * 9 + a] + triangles[i * 9 + 3 + a] + triangles[i * 9 + 6 + a]) / 3;
    this.box = new Float32Array(Math.max(1, n) * 12);
    this.info = new Int32Array(Math.max(1, n) * 4);
    let used = 1;
    const build = (node: number, from: number, to: number, depth: number) => {
      const b = this.box, o = node * 6;
      b.fill(Infinity, o, o + 3);
      b.fill(-Infinity, o + 3, o + 6);
      const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
      for (let k = from; k < to; k++) for (let a = 0; a < 3; a++) {
        const i = order[k];
        for (let v = 0; v < 3; v++) {
          const x = triangles[i * 9 + v * 3 + a];
          if (x < b[o + a]) b[o + a] = x;
          if (x > b[o + 3 + a]) b[o + 3 + a] = x;
        }
        lo[a] = Math.min(lo[a], mid[i * 3 + a]);
        hi[a] = Math.max(hi[a], mid[i * 3 + a]);
      }
      const leaf = () => { this.info[node * 2] = from; this.info[node * 2 + 1] = to - from; };
      if (to - from <= LEAF || depth > 50) return leaf();
      // Coupe la moins chère parmi 12 tranches sur chaque axe.
      let best = Infinity, axis = -1, cut = 0;
      for (let a = 0; a < 3; a++) {
        const size = hi[a] - lo[a];
        if (size < 1e-6) continue;
        const N = 12, count = new Int32Array(N), bb = new Float64Array(N * 6).map((_, i) => (i % 6 < 3 ? Infinity : -Infinity));
        for (let k = from; k < to; k++) {
          const i = order[k], s = Math.min(N - 1, Math.floor(((mid[i * 3 + a] - lo[a]) / size) * N));
          count[s]++;
          for (let v = 0; v < 9; v++) {
            const x = triangles[i * 9 + v], c = v % 3;
            if (x < bb[s * 6 + c]) bb[s * 6 + c] = x;
            if (x > bb[s * 6 + 3 + c]) bb[s * 6 + 3 + c] = x;
          }
        }
        const sweep = (dir: 1 | -1) => {
          const out = new Float64Array(N), q = [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity];
          let c = 0;
          for (let j = 0; j < N; j++) {
            const s = dir === 1 ? j : N - 1 - j;
            c += count[s];
            for (let e = 0; e < 3; e++) { q[e] = Math.min(q[e], bb[s * 6 + e]); q[e + 3] = Math.max(q[e + 3], bb[s * 6 + 3 + e]); }
            const [w, h, d] = [q[3] - q[0], q[4] - q[1], q[5] - q[2]];
            out[s] = c ? c * (w * h + h * d + d * w) : 0;
          }
          return out;
        };
        const left = sweep(1), right = sweep(-1);
        for (let s = 0; s + 1 < N; s++) if (left[s] && right[s + 1] && left[s] + right[s + 1] < best) { best = left[s] + right[s + 1]; axis = a; cut = lo[a] + ((s + 1) / N) * size; }
      }
      if (axis < 0) return leaf();
      let i = from, j = to - 1;
      while (i <= j) if (mid[order[i] * 3 + axis] < cut) i++; else { const x = order[i]; order[i] = order[j]; order[j--] = x; }
      if (i === from || i === to) i = (from + to) >> 1;
      const kids = used;
      used += 2;
      this.info[node * 2] = kids;
      this.info[node * 2 + 1] = 0;
      build(kids, from, i, depth + 1);
      build(kids + 1, i, to, depth + 1);
    };
    if (n) build(0, 0, n, 0);
    else this.box.fill(NaN);
    this.order = order;
    this.t = new Float32Array(n * 9);
    // Triangles rangés dans l'ordre de l'arbre : un sommet et deux côtés.
    for (let k = 0; k < n; k++) for (let c = 0; c < 9; c++) this.t[k * 9 + c] = triangles[order[k] * 9 + c] - (c > 2 ? triangles[order[k] * 9 + (c % 3)] : 0);
  }

  /** Triangle touché avant `max`, ou -1. `any` : s'arrête au premier trouvé (ombres). */
  hit(ox: number, oy: number, oz: number, dx: number, dy: number, dz: number, max: number, any = false): number {
    const { box, info, stack, t } = this;
    const ix = 1 / dx, iy = 1 / dy, iz = 1 / dz;
    const enter = (o: number, far: number) => {
      const x0 = (box[o] - ox) * ix, x1 = (box[o + 3] - ox) * ix, y0 = (box[o + 1] - oy) * iy, y1 = (box[o + 4] - oy) * iy, z0 = (box[o + 2] - oz) * iz, z1 = (box[o + 5] - oz) * iz;
      const a = Math.max(Math.min(x0, x1), Math.min(y0, y1), Math.min(z0, z1), 0), b = Math.min(Math.max(x0, x1), Math.max(y0, y1), Math.max(z0, z1), far);
      return a <= b ? a : Infinity;
    };
    let best = max, found = -1, top = 0;
    if (enter(0, best) === Infinity) return -1;
    stack[top++] = 0;
    while (top) {
      const node = stack[--top], first = info[node * 2], count = info[node * 2 + 1];
      if (count) {
        for (let k = first; k < first + count; k++) {
          const o = k * 9, ax = t[o + 3], ay = t[o + 4], az = t[o + 5], bx = t[o + 6], by = t[o + 7], bz = t[o + 8];
          const px = dy * bz - dz * by, py = dz * bx - dx * bz, pz = dx * by - dy * bx, det = ax * px + ay * py + az * pz;
          if (det > -1e-12 && det < 1e-12) continue;
          const inv = 1 / det, sx = ox - t[o], sy = oy - t[o + 1], sz = oz - t[o + 2], u = (sx * px + sy * py + sz * pz) * inv;
          if (u < 0 || u > 1) continue;
          const qx = sy * az - sz * ay, qy = sz * ax - sx * az, qz = sx * ay - sy * ax, v = (dx * qx + dy * qy + dz * qz) * inv;
          if (v < 0 || u + v > 1) continue;
          const d = (bx * qx + by * qy + bz * qz) * inv;
          if (d > 1e-4 && d < best) { best = d; found = this.order[k]; if (any) return found; }
        }
        continue;
      }
      const a = enter(first * 6, best), b = enter(first * 6 + 6, best);
      if (a <= b) { if (b < Infinity) stack[top++] = first + 1; if (a < Infinity) stack[top++] = first; }
      else { if (a < Infinity) stack[top++] = first; stack[top++] = first + 1; }
    }
    this.distance = best;
    return found;
  }
}

export const SKY = -1, GROUND = -2, LOST = -3;
export interface Traced { from: number; rays: number; /** Par rayon : point touché, ou SKY, GROUND. */ hits: Int32Array; /** Hauteur du regard des rayons partis vers le ciel. */ up: Int8Array; /** Éclairement direct du soleil, puis des lampes. */ sun: Float32Array; lamps: Float32Array }

const OFF = 0.006; // écart à la surface, pour ne pas se toucher soi-même
/** Repère dont le troisième axe est la normale. */
function frame(x: number, y: number, z: number): [number, number, number, number, number, number] {
  const s = z >= 0 ? 1 : -1, a = -1 / (s + z), b = x * y * a;
  return [1 + s * x * x * a, s * b, -s * x, b, s + y * y * a, -y];
}
/** Lance les rayons des points [from, to[ : la partie longue, partagée entre plusieurs workers. */
export function trace(scene: BakeScene, tracer: Tracer, from: number, to: number, rays: number): Traced {
  const n = to - from, hits = new Int32Array(n * rays), up = new Int8Array(n * rays), sun = new Float32Array(n), lamps = new Float32Array(n * 3);
  const { points: P, normals: N, refs, panels, sun: S, lamps: L, triangles: T } = scene;
  for (let p = 0; p < n; p++) {
    const i = (from + p) * 3, nx = N[i], ny = N[i + 1], nz = N[i + 2], x = P[i] + nx * OFF, y = P[i + 1] + ny * OFF, z = P[i + 2] + nz * OFF;
    const [ax, ay, az, bx, by, bz] = frame(nx, ny, nz);
    // Directions pondérées par le cosinus, tournées d'un point à l'autre : le lissage efface ensuite le grain.
    const spin = ((from + p) * 0.754877666) % 1;
    for (let r = 0; r < rays; r++) {
      const e = (r + 0.5) / rays, rad = Math.sqrt(e), a = 2 * Math.PI * ((r * 0.618033989 + spin) % 1), u = rad * Math.cos(a), v = rad * Math.sin(a), w = Math.sqrt(1 - e);
      const dx = u * ax + v * bx + w * nx, dy = u * ay + v * by + w * ny, dz = u * az + v * bz + w * nz;
      const t = tracer.hit(x, y, z, dx, dy, dz, 1e4), k = p * rays + r;
      if (t < 0) { hits[k] = dy > 0 ? SKY : GROUND; up[k] = Math.round(dy * 127); continue; }
      const q = refs[t * 3];
      if (q >= 0) {
        // Sommet le plus proche du point touché.
        const d = tracer.distance, hx = x + dx * d, hy = y + dy * d, hz = z + dz * d;
        let best = Infinity, at = q;
        for (let c = 0; c < 3; c++) {
          const far = (T[t * 9 + c * 3] - hx) ** 2 + (T[t * 9 + c * 3 + 1] - hy) ** 2 + (T[t * 9 + c * 3 + 2] - hz) ** 2;
          if (far < best) { best = far; at = refs[t * 3 + c]; }
        }
        // Vu de dos : le point est à l'intérieur d'un meuble ou d'un mur.
        hits[k] = dx * N[at * 3] + dy * N[at * 3 + 1] + dz * N[at * 3 + 2] > 0.1 ? LOST : at;
      } else {
        const o = (-1 - q) * 12, d = tracer.distance, hx = x + dx * d - panels[o], hy = y + dy * d - panels[o + 1], hz = z + dz * d - panels[o + 2];
        const [ux, uy, uz, vx, vy, vz, first, cols, rows] = panels.subarray(o + 3, o + 12);
        const a = first * 3;
        if (dx * N[a] + dy * N[a + 1] + dz * N[a + 2] > 0) { hits[k] = LOST; continue; }
        const s = (hx * ux + hy * uy + hz * uz) / (ux * ux + uy * uy + uz * uz), h = (hx * vx + hy * vy + hz * vz) / (vx * vx + vy * vy + vz * vz);
        hits[k] = first + Math.min(cols - 1, Math.max(0, Math.round(s * (cols - 1)))) + cols * Math.min(rows - 1, Math.max(0, Math.round(h * (rows - 1))));
      }
    }
    const facing = nx * S[0] + ny * S[1] + nz * S[2];
    if (facing > 0 && tracer.hit(x, y, z, S[0], S[1], S[2], 1e4, true) < 0) sun[p] = facing;
    for (let l = 0; l < L.length; l += 7) {
      const cx = L[l] - x, cy = L[l + 1] - y, cz = L[l + 2] - z, far = Math.hypot(cx, cy, cz);
      if (far > 12 || cx * nx + cy * ny + cz * nz <= 0) continue;
      let seen = 0;
      // Beaucoup de lampes le soir : moins de rayons vers chacune, leurs ombres se mélangent.
      const M = L.length > 42 ? 4 : 8;
      for (let m = 0; m < M; m++) {
        // Disque horizontal : ombres douces.
        const g = L[l + 3] * Math.sqrt((m + 0.5) / M), a = 2 * Math.PI * ((m * 0.618033989 + spin) % 1), qx = cx + g * Math.cos(a), qz = cz + g * Math.sin(a), len = Math.hypot(qx, cy, qz);
        const cos = (qx * nx + cy * ny + qz * nz) / len;
        if (cos > 0 && tracer.hit(x, y, z, qx / len, cy / len, qz / len, len - 0.02, true) < 0) seen += (cos * (0.35 + 0.65 * Math.max(0, cy / len))) / Math.max(0.15, len * len);
      }
      for (let c = 0; c < 3; c++) lamps[p * 3 + c] += (seen / M) * L[l + 4 + c];
    }
  }
  return { from, rays, hits, up, sun, lamps };
}

/** Fait circuler la lumière d'une surface à l'autre. Rend l'éclairement de chaque point, soleil direct non compris (il reste calculé à l'affichage). */
export function gather(scene: BakeScene, parts: Traced[], bounces = 6): Float32Array {
  const n = scene.points.length / 3, { albedo, sky, sun } = scene;
  const direct = new Float32Array(n * 3), base = new Float32Array(n * 3), buried = new Uint8Array(n);
  for (const t of parts) for (let p = 0; p < t.sun.length; p++) {
    const i = (t.from + p) * 3;
    let lost = 0;
    for (let r = 0; r < t.rays; r++) if (t.hits[p * t.rays + r] === LOST) lost++;
    if (lost > t.rays * 0.2) buried[t.from + p] = 1;
    for (let c = 0; c < 3; c++) {
      let s = 0;
      for (let r = 0; r < t.rays; r++) {
        const h = t.hits[p * t.rays + r];
        if (h === SKY) { const k = Math.sqrt(t.up[p * t.rays + r] / 127); s += sky[3 + c] + (sky[c] - sky[3 + c]) * k; }
        else if (h === GROUND) s += sky[6 + c];
      }
      base[i + c] = (Math.PI * s) / t.rays + t.lamps[p * 3 + c];
      direct[i + c] = t.sun[p] * sun[3 + c];
    }
  }
  let now = base.slice();
  for (let b = 0; b < bounces; b++) {
    const next = base.slice();
    for (const t of parts) for (let p = 0; p < t.sun.length; p++) {
      let x = 0, y = 0, z = 0;
      for (let k = p * t.rays, e = k + t.rays; k < e; k++) {
        const h = t.hits[k] * 3;
        if (h < 0) continue;
        x += albedo[h] * (now[h] + direct[h]);
        y += albedo[h + 1] * (now[h + 1] + direct[h + 1]);
        z += albedo[h + 2] * (now[h + 2] + direct[h + 2]);
      }
      const i = (t.from + p) * 3;
      next[i] += x / t.rays; next[i + 1] += y / t.rays; next[i + 2] += z / t.rays;
    }
    now = next;
  }
  spread(scene, now, buried);
  // Du plus fin au plus large : les taches laissées par le petit nombre de rayons disparaissent, les ombres restent.
  for (const gap of [1, 2, 4, 1]) smooth(scene, now, gap);
  blend(scene, now);
  return now;
}

/** Point caché derrière un meuble : prend la lumière de ses voisins visibles, sinon son noir déborderait autour du meuble. */
function spread({ panels, refs }: BakeScene, light: Float32Array, buried: Uint8Array) {
  for (let o = 0; o < panels.length; o += 12) {
    const [first, cols, rows] = [panels[o + 9], panels[o + 10], panels[o + 11]];
    for (let turn = 0; turn < 2; turn++) {
      const found: [number, number[]][] = [];
      for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) {
        const p = first + j * cols + i;
        if (!buried[p]) continue;
        const sum = [0, 0, 0];
        let n = 0;
        for (const [a, b] of [[-1, 0], [1, 0], [0, -1], [0, 1], [-1, -1], [1, 1], [-1, 1], [1, -1]]) {
          if (i + a < 0 || i + a >= cols || j + b < 0 || j + b >= rows) continue;
          const q = p + a + b * cols;
          if (buried[q]) continue;
          n++;
          for (let c = 0; c < 3; c++) sum[c] += light[q * 3 + c];
        }
        if (n) found.push([p, sum.map((x) => x / n)]);
      }
      for (const [p, e] of found) { light.set(e, p * 3); buried[p] = 0; }
    }
  }
  // Volumes qui se croisent : même chose, d'un sommet aux autres du même triangle.
  for (let turn = 0; turn < 3; turn++) {
    const sum = new Map<number, number[]>();
    for (let t = 0; t < refs.length; t += 3) for (let a = 0; a < 3; a++) {
      const p = refs[t + a];
      if (p < 0 || !buried[p]) continue;
      for (const b of [1, 2]) {
        const q = refs[t + ((a + b) % 3)];
        if (buried[q]) continue;
        const s = sum.get(p) ?? [0, 0, 0, 0];
        for (let c = 0; c < 3; c++) s[c] += light[q * 3 + c];
        s[3]++;
        sum.set(p, s);
      }
    }
    for (const [p, s] of sum) { light.set([s[0] / s[3], s[1] / s[3], s[2] / s[3]], p * 3); buried[p] = 0; }
  }
}

/** Efface le grain sur chaque panneau, en gardant les ombres franches des pieds de meubles. */
function smooth({ panels }: BakeScene, light: Float32Array, gap: number) {
  for (let o = 0; o < panels.length; o += 12) {
    const [first, cols, rows] = [panels[o + 9], panels[o + 10], panels[o + 11]];
    for (const [step, len, other] of [[1, cols, rows], [cols, rows, cols]]) for (let j = 0; j < other; j++) {
      const start = first + j * (step === 1 ? cols : 1), line = Array.from({ length: len * 3 }, (_, k) => light[(start + Math.floor(k / 3) * step) * 3 + (k % 3)]);
      for (let k = 0; k < len; k++) {
        const here = line[k * 3] + line[k * 3 + 1] + line[k * 3 + 2];
        const sum = [0, 0, 0];
        let total = 0;
        for (let e = -2; e <= 2; e++) {
          const q = Math.min(len - 1, Math.max(0, k + e * gap)) * 3, value = line[q] + line[q + 1] + line[q + 2];
          const w = [6, 4, 1][Math.abs(e)] * Math.exp(-(((value - here) / (0.25 * here + 0.02)) ** 2));
          total += w;
          for (let c = 0; c < 3; c++) sum[c] += w * line[q + c];
        }
        for (let c = 0; c < 3; c++) light[(start + k * step) * 3 + c] = sum[c] / total;
      }
    }
  }
}

/** Même chose sur les volumes : chaque sommet se rapproche de ses voisins tournés du même côté. */
function blend({ refs, normals }: BakeScene, light: Float32Array, turns = 5) {
  const pairs: number[] = [];
  for (let t = 0; t < refs.length; t += 3) for (let a = 0; a < 3; a++) {
    const p = refs[t + a], q = refs[t + ((a + 1) % 3)];
    if (p < 0 || q < 0 || p === q) continue;
    if (normals[p * 3] * normals[q * 3] + normals[p * 3 + 1] * normals[q * 3 + 1] + normals[p * 3 + 2] * normals[q * 3 + 2] > 0.6) pairs.push(p, q);
  }
  const sum = new Float32Array(light.length), count = new Uint16Array(light.length / 3);
  for (let i = 0; i < pairs.length; i++) count[pairs[i]]++;
  for (let turn = 0; turn < turns; turn++) {
    sum.fill(0);
    for (let i = 0; i < pairs.length; i += 2) {
      const p = pairs[i] * 3, q = pairs[i + 1] * 3;
      for (let c = 0; c < 3; c++) { sum[p + c] += light[q + c]; sum[q + c] += light[p + c]; }
    }
    for (let p = 0; p < count.length; p++) if (count[p]) for (let c = 0; c < 3; c++) light[p * 3 + c] = 0.35 * light[p * 3 + c] + (0.65 * sum[p * 3 + c]) / count[p];
  }
}
