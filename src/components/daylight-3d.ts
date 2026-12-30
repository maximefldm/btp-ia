import type * as T from "three";
import type { BakeScene, Traced } from "@/lib/bake";
import type { BakeOrder } from "./bake-worker";

type Three = typeof T;
type V3 = [number, number, number];

/** Reflets d'une pièce : son image capturée au centre, recalée sur ses murs pour que les reflets tombent au bon endroit. */
export interface Echo { texture: T.Texture; center: T.Vector3; min: T.Vector3; max: T.Vector3 }

/** Lumière calculée : texture des panneaux, lumière aux sommets de chaque volume, éclairement moyen de chaque pièce, balance des blancs à appliquer aussi au soleil. */
export interface Look { atlas: T.Texture; glow: T.BufferAttribute[]; mean: Map<string, number>; white: V3 }

/** Passe une matière à la lumière calculée : plus aucune ambiance uniforme, reflets pris dans la pièce et assombris dans les recoins. */
function lit(three: Three, m: T.MeshStandardMaterial, atlas: T.Texture | null, echo: Echo | null, mean: number) {
  m.aoMap = null;
  m.emissiveIntensity = 0;
  m.dithering = true;
  if (atlas) m.lightMap = atlas;
  if (echo) m.envMap = echo.texture;
  const extra = { echoMean: { value: mean }, ...(echo && { echoAt: { value: echo.center }, echoMin: { value: echo.min }, echoMax: { value: echo.max } }) };
  const varying = `varying vec3 vPlace;${atlas ? "" : " varying vec3 vGlow;"}`;
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, extra);
    s.vertexShader = s.vertexShader
      .replace("#include <common>", `#include <common>\n${varying}${atlas ? "" : " attribute vec3 glow;"}`)
      .replace("#include <begin_vertex>", `#include <begin_vertex>\nvPlace = ( modelMatrix * vec4( position, 1.0 ) ).xyz;${atlas ? "" : " vGlow = glow;"}`);
    const turn = "reflectVec = transformDirectionByInverseViewMatrix( reflectVec, viewMatrix );";
    s.fragmentShader = s.fragmentShader
      .replace("#include <common>", `#include <common>\n${varying} uniform float echoMean;${echo ? " uniform vec3 echoAt; uniform vec3 echoMin; uniform vec3 echoMax;" : ""}`)
      .replace("#include <envmap_physical_pars_fragment>", echo ? three.ShaderChunk.envmap_physical_pars_fragment.replace(turn, `${turn}
        vec3 echoFar = max( ( echoMax - vPlace ) / reflectVec, ( echoMin - vPlace ) / reflectVec );
        reflectVec = normalize( vPlace + reflectVec * max( 0.0, min( min( echoFar.x, echoFar.y ), echoFar.z ) ) - echoAt );`) : "#include <envmap_physical_pars_fragment>")
      .replace("#include <lights_fragment_maps>", `${three.ShaderChunk.lights_fragment_maps.replace("irradiance += getIBLIrradiance( geometryNormal );", "")}
        ${atlas ? "" : "irradiance += vGlow;"}
        radiance *= clamp( dot( irradiance, vec3( 0.333 ) ) / echoMean * 1.4, 0.05, 1.0 );`);
  };
  m.customProgramCacheKey = () => `lit-${!!atlas}-${!!echo}`;
}

/** Dernières lumières calculées. */
const DONE = new Map<string, Float32Array>();

export class Daylight {
  private readonly triangles: number[] = [];
  private readonly refs: number[] = [];
  private readonly points: number[] = [];
  private readonly normals: number[] = [];
  private readonly albedo: number[] = [];
  private readonly panels: number[] = [];
  private readonly flats: { mesh: T.Mesh; plain: T.Material; first: number; cols: number; rows: number; room: string }[] = [];
  private readonly solids: { mesh: T.Mesh; plain: T.Material; at: Int32Array; room: string }[] = [];
  /** Étapes d'enregistrement : la lumière se calcule avec tout ce qui précède l'une d'elles (étages du dessus retirés, par exemple). */
  private readonly marks: { triangles: number; refs: number; points: number; panels: number }[] = [];
  private readonly quit = new Set<() => void>();
  private readonly kept: T.Texture[] = [];
  constructor(private readonly three: Three, /** Points de calcul par mètre. */ private readonly density: number, /** Rayons par point, et en tout : une grande maison se calcule moins finement, pas plus longtemps. */ private readonly rays: number, private readonly budget: number) {}

  /** Fin d'une étape. Rend son numéro, à passer à `bake`. */
  mark() { return this.marks.push({ triangles: this.triangles.length, refs: this.refs.length, points: this.points.length, panels: this.panels.length }) - 1; }
  /** Surface plane : 4 coins dans l'ordre, éclairée par une texture. `room` : pièce dont elle renvoie les reflets. */
  panel(mesh: T.Mesh, corners: V3[], tint: T.Color, room: string) {
    const [a, b, , c] = corners, u = b.map((v, k) => v - a[k]) as V3, v = c.map((x, k) => x - a[k]) as V3;
    const lu = Math.hypot(...u), lv = Math.hypot(...v), cols = Math.min(500, Math.max(2, Math.ceil(lu * this.density) + 1)), rows = Math.min(500, Math.max(2, Math.ceil(lv * this.density) + 1));
    const n: V3 = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]].map((x) => x / (lu * lv)) as V3;
    const id = this.panels.length / 12, first = this.points.length / 3;
    this.panels.push(...a, ...u, ...v, first, cols, rows);
    for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) {
      // Jamais pile dans l'angle : le point y serait entouré de murs et donc noir.
      const s = Math.min(1 - 0.02 / lu, Math.max(0.02 / lu, i / (cols - 1))), t = Math.min(1 - 0.02 / lv, Math.max(0.02 / lv, j / (rows - 1)));
      for (let k = 0; k < 3; k++) { this.points.push(a[k] + u[k] * s + v[k] * t); this.normals.push(n[k]); }
      this.albedo.push(tint.r, tint.g, tint.b);
    }
    const [p, q, r, s] = corners;
    this.triangles.push(...p, ...q, ...r, ...p, ...r, ...s);
    for (let k = 0; k < 6; k++) this.refs.push(-1 - id);
    this.flats.push({ mesh, plain: mesh.material as T.Material, first, cols, rows, room });
  }

  /** Rectangle noir qui arrête la lumière. */
  dark([a, b, c, d]: V3[]) {
    const k = this.points.length / 3;
    this.points.push(...a);
    this.normals.push(0, -1, 0);
    this.albedo.push(0, 0, 0);
    this.triangles.push(...a, ...b, ...c, ...a, ...c, ...d);
    this.refs.push(k, k, k, k, k, k);
  }
  /** Volume quelconque, éclairé à ses sommets. `stops` : arrête la lumière. `grid` : sommets plus proches que cela calculés une seule fois. */
  solid(mesh: T.Mesh, tint: T.Color, room: string, { stops = true, grid = 0.015 } = {}) {
    const p = mesh.geometry.getAttribute("position"), n = mesh.geometry.getAttribute("normal"), at = new Int32Array(p.count), seen = new Map<string, number>();
    for (let i = 0; i < p.count; i++) {
      const key = `${Math.round(p.getX(i) / grid)},${Math.round(p.getY(i) / grid)},${Math.round(p.getZ(i) / grid)},${Math.round(n.getX(i) * 3)},${Math.round(n.getY(i) * 3)},${Math.round(n.getZ(i) * 3)}`;
      let k = seen.get(key);
      if (k == null) {
        seen.set(key, (k = this.points.length / 3));
        // Un peu vers l'intérieur de la face : un sommet posé pile au sol ou contre un mur serait à moitié enterré.
        const f = i - (i % 3), to = [0, 0, 0].map((_, c) => (p.getComponent(f, c) + p.getComponent(f + 1, c) + p.getComponent(f + 2, c)) / 3 - p.getComponent(i, c)), step = Math.min(0.3, 0.02 / (Math.hypot(...to) || 1));
        this.points.push(...to.map((x, c) => p.getComponent(i, c) + x * step));
        const l = Math.hypot(n.getX(i), n.getY(i), n.getZ(i)) || 1;
        this.normals.push(n.getX(i) / l, n.getY(i) / l, n.getZ(i) / l);
        this.albedo.push(tint.r, tint.g, tint.b);
      }
      at[i] = k;
      if (stops) {
        this.triangles.push(p.getX(i), p.getY(i), p.getZ(i)); this.refs.push(k);
      }
    }
    this.solids.push({ mesh, plain: mesh.material as T.Material, at, room });
  }

  /** Calcule la lumière. `until` : dernière étape prise en compte. */
  async bake({ key, until, sun, light, sky, lamps, warm = false }: { /** Garde une part de la teinte chaude des lampes. */ warm?: boolean; /** Même clé, même lumière : pas de nouveau calcul en rouvrant la vue. */ key: string; until: number; sun: T.Vector3; light: V3; sky: V3[]; /** x, y, z, rayon, puis intensité r, g, b. */ lamps: number[] }): Promise<Look> {
    const old = DONE.get(key);
    if (old) return this.look(old, warm);
    const F = (a: number[]) => new Float32Array(a);
    const m = this.marks[until], cut = (a: number[], n: number) => F(a.length === n ? a : a.slice(0, n));
    const scene: BakeScene = { triangles: cut(this.triangles, m.triangles), refs: new Int32Array(this.refs.slice(0, m.refs)), points: cut(this.points, m.points), normals: cut(this.normals, m.points), albedo: cut(this.albedo, m.points), panels: cut(this.panels, m.panels), lamps: F(lamps), sun: F([...sun.toArray(), ...light]), sky: F(sky.flat()) };
    const n = scene.points.length / 3, crew = Array.from({ length: Math.max(1, Math.min(6, (navigator.hardwareConcurrency || 4) - 1)) }, () => new Worker(new URL("./bake-worker.ts", import.meta.url), { type: "module" }));
    const quit = () => crew.forEach((w) => w.terminate());
    this.quit.add(quit);
    const ask = <R,>(w: Worker, order: BakeOrder) => new Promise<R>((yes, no) => { w.onmessage = (e) => yes(e.data as R); w.onerror = (e) => no(new Error(e.message || "worker")); w.postMessage(order); });
    // Murs, sols et plafonds ont plus de rayons : le grain s'y voit en taches, alors qu'il se fond d'un sommet à l'autre sur un meuble.
    const flat = this.flats.map((f) => [f.first, f.first + f.cols * f.rows]).filter(([a]) => a < n), wide = flat.reduce((s, [a, z]) => s + z - a, 0);
    const fine = Math.max(16, Math.min(this.rays * 1.5, Math.floor((this.budget * 0.6) / Math.max(1, wide)))), rough = Math.max(16, Math.min(this.rays, Math.floor((this.budget - fine * wide) / Math.max(1, n - wide))));
    // Petits lots : un worker tombé sur une zone lente en prend simplement moins.
    const parts: Traced[] = [], lots: { from: number; to: number; rays: number }[] = [], add = (from: number, to: number, rays: number) => { for (; from < to; from += 3000) lots.push({ from, to: Math.min(to, from + 3000), rays }); };
    let at = 0;
    for (const [a, z] of [...flat, [n, n]]) { add(at, a, rough); add(a, z, fine); at = z; }
    let next = 0;
    try {
      await Promise.all(crew.map(async (w) => {
        for (let first = true; next < lots.length; first = false) {
          parts.push(await ask<Traced>(w, { scene: first ? scene : undefined, ...lots[next++] }));
        }
      }));
      const some = await ask<Float32Array>(crew[0], { parts });
      // Ce qui n'est pas affiché reste noir.
      const done = some.length === this.points.length ? some : new Float32Array(this.points.length);
      if (done !== some) done.set(some);
      DONE.set(key, done);
      if (DONE.size > 6) DONE.delete(DONE.keys().next().value!);
      return this.look(done, warm);
    } finally {
      quit();
      this.quit.delete(quit);
    }
  }

  private look(raw: Float32Array, warm: boolean): Look {
    const { three } = this;
    // Balance des blancs, comme un appareil photo : le parquet teinte toute la lumière renvoyée, un mur blanc doit rester blanc.
    const sum: V3 = [0, 0, 0];
    for (const f of this.flats) for (let i = f.first * 3; i < (f.first + f.cols * f.rows) * 3; i++) sum[i % 3] += raw[i];
    const middle = (sum[0] + sum[1] + sum[2]) / 3, white = sum.map((c) => (c ? (middle / c) ** (warm ? 0.6 : 0.85) : 1)) as V3;
    const light = raw.map((x, i) => x * white[i % 3]);
    // Tous les panneaux rangés dans une seule texture.
    const W = 1024, spots: [number, number][] = [];
    let x = 0, y = 0, tall = 0;
    for (const i of this.flats.map((_, k) => k).sort((a, b) => this.flats[b].rows - this.flats[a].rows)) {
      const f = this.flats[i];
      // Un point de marge autour de chaque panneau : au bord, l'image lirait sinon le panneau voisin.
      if (x + f.cols + 2 > W) { x = 0; y += tall; tall = 0; }
      spots[i] = [x + 1, y + 1];
      x += f.cols + 2;
      tall = Math.max(tall, f.rows + 2);
    }
    const H = Math.max(1, y + tall), px = new Uint16Array(W * H * 4).fill(three.DataUtils.toHalfFloat(1)), mean = new Map<string, number>(), count = new Map<string, number>();
    this.flats.forEach((f, i) => {
      for (let j = -1; j <= f.rows; j++) for (let k = -1; k <= f.cols; k++) for (let c = 0; c < 3; c++) {
        const e = light[(f.first + Math.min(f.rows - 1, Math.max(0, j)) * f.cols + Math.min(f.cols - 1, Math.max(0, k))) * 3 + c];
        px[((spots[i][1] + j) * W + spots[i][0] + k) * 4 + c] = three.DataUtils.toHalfFloat(Math.min(6e4, e));
        mean.set(f.room, (mean.get(f.room) ?? 0) + e);
        count.set(f.room, (count.get(f.room) ?? 0) + 1);
      }
      const [u, v] = spots[i], at = (s: number, t: number) => [(u + 0.5 + s * (f.cols - 1)) / W, (v + 0.5 + t * (f.rows - 1)) / H];
      f.mesh.geometry.setAttribute("uv1", new three.Float32BufferAttribute([...at(0, 0), ...at(1, 0), ...at(1, 1), ...at(0, 1)], 2));
    });
    for (const [room, sum] of mean) mean.set(room, sum / count.get(room)!);
    const atlas = new three.DataTexture(px, W, H, three.RGBAFormat, three.HalfFloatType);
    atlas.minFilter = atlas.magFilter = three.LinearFilter;
    atlas.channel = 1;
    atlas.needsUpdate = true;
    this.kept.push(atlas);
    const glow = this.solids.map((s) => {
      const g = new Float32Array(s.at.length * 3);
      // Le soir, la façade garde la couleur du ciel : la balance réglée sur les lampes la rendrait bleu vif.
      const from = warm && !s.room ? raw : light;
      s.at.forEach((k, i) => { for (let c = 0; c < 3; c++) g[i * 3 + c] = from[k * 3 + c]; });
      return new three.BufferAttribute(g, 3);
    });
    return { atlas, glow, mean, white };
  }

  /** Affiche une lumière calculée. Chaque pièce a sa matière, qui reflète la pièce. */
  show({ atlas, glow, mean }: Look, echoes: Map<string, Echo>) {
    const done = new Map<string, T.MeshStandardMaterial>();
    const set = (mesh: T.Mesh, plain: T.Material, room: string, map: boolean) => {
      const key = `${plain.uuid}${room}${map}`;
      let m = done.get(key);
      if (!m) {
        done.set(key, (m = (plain as T.MeshStandardMaterial).clone()));
        lit(this.three, m, map ? atlas : null, echoes.get(room) ?? null, mean.get(room) ?? 3);
      }
      if (mesh.material !== plain) (mesh.material as T.Material).dispose();
      mesh.material = m;
    };
    for (const f of this.flats) set(f.mesh, f.plain, f.room, true);
    this.solids.forEach((s, i) => { s.mesh.geometry.setAttribute("glow", glow[i]); set(s.mesh, s.plain, s.room, false); });
  }
  /** Revient aux matières simples, en attendant la lumière d'une autre vue. */
  plain() {
    for (const s of [...this.flats, ...this.solids]) if (s.mesh.material !== s.plain) { (s.mesh.material as T.Material).dispose(); s.mesh.material = s.plain; }
  }
  dispose() {
    this.quit.forEach((f) => f());
    this.kept.forEach((t) => t.dispose());
    // La matière d'origine n'est plus portée par un objet : la vue ne la libère pas elle-même.
    for (const s of [...this.flats, ...this.solids]) s.plain.dispose();
  }
}
