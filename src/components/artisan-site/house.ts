/**
 * Maquette 3D des sites d'artisans : une maison montée pièce par pièce (parpaings, chevrons, ardoises, tuyaux, câbles).
 * Les pièces sont dessinées par le code, les matières et la vallée sont des photos libres de droits (world.ts).
 */
import * as THREE from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import type { Part, Pose } from "./steps";
import { downpour, halo, lawn, leaves, loadShots, loadWide, real, splashes, valley } from "./world";

type V3 = [number, number, number];
/** Quelle partie de la vallée se trouve derrière la maison. */
const TURN = 4.4;
const clamp = (v: number) => Math.min(1, Math.max(0, v));
const out = (t: number) => 1 - (1 - t) ** 3;
/** Tirage stable : la maison est la même à chaque visite. */
let seed = 7;
const rnd = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;

type Item = { pos: V3; size: V3; rot?: V3; at: number; from?: V3; tint?: number; /** Pièce manquante quand le toit est usé. */ worn?: boolean };

/** Pièces identiques posées l'une après l'autre : `at` (0 à 1) dit quand chacune arrive. */
class Stack {
  mesh: THREE.InstancedMesh;
  private last = -1;
  private gone = false;
  private q: THREE.Quaternion[];
  constructor(geo: THREE.BufferGeometry, mat: THREE.Material, private items: Item[], private span = 0.16) {
    this.mesh = new THREE.InstancedMesh(geo, mat, items.length);
    this.mesh.castShadow = this.mesh.receiveShadow = true;
    this.mesh.frustumCulled = false;
    this.q = items.map((i) => new THREE.Quaternion().setFromEuler(new THREE.Euler(...(i.rot ?? [0, 0, 0]))));
    const c = new THREE.Color();
    items.forEach((i, n) => this.mesh.setColorAt(n, c.setScalar(1 + (i.tint ?? 0))));
    this.set(1);
  }
  set(p: number, gone = false) {
    if (Math.abs(p - this.last) < 0.0004 && gone === this.gone) return false;
    this.last = p; this.gone = gone;
    const m = new THREE.Matrix4(), v = new THREE.Vector3(), s = new THREE.Vector3(), q = new THREE.Quaternion(), spin = new THREE.Quaternion(), e = new THREE.Euler();
    this.items.forEach((it, n) => {
      const t = out(clamp((p * (1 + this.span) - it.at) / this.span)), k = 1 - t, f = it.from ?? [0, 1.6, 0];
      v.set(it.pos[0] + f[0] * k, it.pos[1] + f[1] * k, it.pos[2] + f[2] * k);
      s.set(it.size[0], it.size[1], it.size[2]).multiplyScalar(t < 0.001 || (gone && it.worn) ? 0 : 0.35 + 0.65 * t);
      q.copy(this.q[n]);
      if (k > 0.001) q.multiply(spin.setFromEuler(e.set(k * 1.1 * ((n % 5) - 2) * 0.4, k * 0.9 * ((n % 3) - 1), k * 0.7 * ((n % 4) - 1.5))));
      this.mesh.setMatrixAt(n, m.compose(v, q, s));
    });
    this.mesh.visible = p > 0.001;
    this.mesh.instanceMatrix.needsUpdate = true;
    return true;
  }
}

/** Tuyaux et câbles : chaque ligne se tire d'un bout à l'autre. */
class Runs {
  group = new THREE.Group();
  private segs: { mesh: THREE.Mesh; a: THREE.Vector3; d: THREE.Vector3; len: number; from: number; to: number }[] = [];
  private paths: { pts: THREE.Vector3[]; len: number }[] = [];
  private dots?: THREE.InstancedMesh;
  private last = -1;
  constructor(lines: V3[][], r: number, mat: THREE.Material, dot?: THREE.Material) {
    const cyl = new THREE.CylinderGeometry(r, r, 1, 8).translate(0, 0.5, 0), ball = new THREE.SphereGeometry(r * 1.25, 10, 8);
    for (const line of lines) {
      const pts = line.map((p) => new THREE.Vector3(...p));
      const total = pts.slice(1).reduce((s, p, i) => s + p.distanceTo(pts[i]), 0);
      this.paths.push({ pts, len: total });
      let run = 0;
      for (let i = 1; i < pts.length; i++) {
        const a = pts[i - 1], d = pts[i].clone().sub(a), len = d.length();
        d.normalize();
        const mesh = new THREE.Mesh(cyl, mat), elbow = new THREE.Mesh(ball, mat);
        mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), d);
        mesh.position.copy(a);
        mesh.castShadow = true;
        mesh.add(elbow);
        this.group.add(mesh);
        this.segs.push({ mesh, a, d, len, from: run / total, to: (run + len) / total });
        run += len;
      }
    }
    if (dot) {
      this.dots = new THREE.InstancedMesh(new THREE.SphereGeometry(r * 2.1, 10, 8), dot, this.paths.length * 3);
      this.dots.frustumCulled = false;
      this.group.add(this.dots);
    }
  }
  set(p: number) {
    if (Math.abs(p - this.last) < 0.0004) return false;
    this.last = p;
    this.group.visible = p > 0.001;
    for (const s of this.segs) {
      const t = clamp((p - s.from) / (s.to - s.from));
      s.mesh.visible = t > 0;
      s.mesh.scale.set(1, Math.max(0.001, s.len * t), 1);
      s.mesh.children[0].scale.set(1, 1 / Math.max(0.001, s.len * t), 1);
    }
    return true;
  }
  /** Ce qui circule dans les tuyaux ou les câbles. */
  flow(time: number) {
    if (!this.dots || !this.group.visible) return;
    const m = new THREE.Matrix4(), v = new THREE.Vector3();
    this.paths.forEach((path, i) => {
      for (let k = 0; k < 3; k++) {
        let left = ((time * 1.5) / path.len + k / 3 + i * 0.17) % 1 * path.len, j = 1;
        while (j < path.pts.length - 1 && left > path.pts[j].distanceTo(path.pts[j - 1])) left -= path.pts[j].distanceTo(path.pts[j - 1]), j++;
        v.copy(path.pts[j]).sub(path.pts[j - 1]).normalize().multiplyScalar(left).add(path.pts[j - 1]);
        const show = this.last > 0.98 ? 1 : 0;
        this.dots!.setMatrixAt(i * 3 + k, m.makeScale(show, show, show).setPosition(v));
      }
    });
    this.dots.instanceMatrix.needsUpdate = true;
  }
}

/* ------------------------------------------------------------------ Cotes de la maison (mètres) */
const X = 5, Z = 3.2, H = 2.75, T = 0.2;
const PITCH = (42 * Math.PI) / 180, RISE = Z * Math.tan(PITCH);
const EX = 9.2, EZ0 = -2.2, EZ1 = 2.4, EH = 2.7;
type Hole = { a: number; b: number; y0: number; y1: number; kind: "window" | "door" | "bay"; shutters?: boolean };
type Wall = { axis: "x" | "z"; at: number; a: number; b: number; h: number; gable?: boolean; out: 1 | -1; holes: Hole[]; clad?: boolean };
const walls: Wall[] = [
  { axis: "x", at: Z, a: -X, b: X, h: H, out: 1, holes: [{ a: -4.1, b: -3, y0: 0.9, y1: 2.15, kind: "window", shutters: true }, { a: -1.5, b: -0.5, y0: 0, y1: 2.15, kind: "door" }, { a: 1.3, b: 3.7, y0: 0, y1: 2.2, kind: "bay" }] },
  { axis: "x", at: -Z, a: -X, b: X, h: H, out: -1, holes: [{ a: -3.6, b: -2.4, y0: 0.9, y1: 2.15, kind: "window", shutters: true }, { a: 0.4, b: 1.6, y0: 0.9, y1: 2.15, kind: "window", shutters: true }] },
  { axis: "z", at: X, a: -Z, b: Z, h: H, gable: true, out: 1, holes: [{ a: -0.55, b: 0.55, y0: 3.5, y1: 4.5, kind: "window" }] },
  { axis: "z", at: -X, a: -Z, b: Z, h: H, gable: true, out: -1, holes: [{ a: -0.6, b: 0.6, y0: 0.9, y1: 2.15, kind: "window", shutters: true }, { a: -0.55, b: 0.55, y0: 3.5, y1: 4.5, kind: "window" }] },
  { axis: "x", at: EZ1, a: X + 0.1, b: EX, h: EH, out: 1, clad: true, holes: [{ a: 5.7, b: 8.6, y0: 0, y1: 2.25, kind: "bay" }] },
  { axis: "x", at: EZ0, a: X + 0.1, b: EX, h: EH, out: -1, clad: true, holes: [] },
  { axis: "z", at: EX, a: EZ0, b: EZ1, h: EH, out: 1, clad: true, holes: [{ a: -1.2, b: 0.9, y0: 0.9, y1: 2.1, kind: "window" }] },
];
const place = (w: Wall, u: number, y: number, off = 0): V3 => (w.axis === "x" ? [u, y, w.at - w.out * (T / 2) + w.out * off] : [w.at - w.out * (T / 2) + w.out * off, y, u]);
const dims = (w: Wall, l: number, h: number, t: number): V3 => (w.axis === "x" ? [l, h, t] : [t, h, l]);

export type House = {
  set(pose: Pose, time: number): void;
  /** Partie touchée à cet endroit de l'écran (-1 à 1). */
  pick(x: number, y: number): Part | null;
  mark(parts: Part[]): void;
  yaw(v: number): void;
  resize(w: number, h: number, dpr: number): void;
  render(): void;
  /** Place à l'écran d'un point de la maison, en pixels. */
  /** Remplace les volumes par de vrais meubles, une fois la page affichée. */
  furnish(dir: string): void;
  project(at: V3): { x: number; y: number; front: boolean };
  moving(): boolean;
  dispose(): void;
};

export async function buildHouse(canvas: HTMLCanvasElement, brand: string, light: boolean, base: string, redraw: () => void): Promise<House> {
  const shots = await loadShots(base);
  seed = 7;
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: "high-performance" });
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1;
  renderer.localClippingEnabled = true;
  const scene = new THREE.Scene();
  const time = { value: 0 };
  const land = valley(shots, TURN);
  scene.add(land.box);
  // La vallée éclaire la maison : ses reflets et ses ombres viennent de la photo.
  const pmrem = new THREE.PMREMGenerator(renderer), dome = new THREE.Scene();
  dome.add(land.box); land.uniforms.gain.value = 1.5;
  const env = pmrem.fromScene(dome, 0.02, 0.1, 400).texture;
  land.uniforms.gain.value = 1;
  scene.add(land.box);
  scene.environment = env;
  pmrem.dispose();
  const camera = new THREE.PerspectiveCamera(33, 1, 0.5, 400);

  const sun = new THREE.DirectionalLight(0xffe6c2, 4);
  sun.position.set(13, 14, 12);
  sun.castShadow = true;
  sun.shadow.mapSize.setScalar(light ? 1024 : 3072);
  Object.assign(sun.shadow.camera, { left: -15, right: 15, top: 13, bottom: -12, near: 1, far: 50 });
  sun.shadow.normalBias = 0.035;
  sun.shadow.radius = 3;
  renderer.shadowMap.autoUpdate = false;
  const sky = new THREE.HemisphereLight(0xcfe2ff, 0x6c7450, 0.35);
  scene.add(sun, sky);

  /* Matières, une série par partie pour pouvoir l'éclairer seule. */
  const mats: Record<Part, THREE.MeshStandardMaterial[]> = { murs: [], charpente: [], toit: [], fenetres: [], eau: [], electricite: [], jardin: [] };
  const std = (part: Part, color: THREE.ColorRepresentation, o: THREE.MeshStandardMaterialParameters = {}) => {
    const m = new THREE.MeshStandardMaterial({ color, roughness: 0.82, metalness: 0, ...o });
    mats[part].push(m);
    return m;
  };
  const rise = new THREE.Plane(new THREE.Vector3(0, -1, 0), 99), cut = new THREE.Plane(new THREE.Vector3(0, -1, 0), 99);
  const block = std("murs", "#a9a8a2", { roughness: 0.95, clippingPlanes: [cut], clipShadows: true });
  const plaster = std("murs", "#f1ede3", { roughness: 0.96, clippingPlanes: [cut, rise], clipShadows: true, side: THREE.DoubleSide });
  const cladding = std("murs", "#b98552", { roughness: 0.75, clippingPlanes: [cut], clipShadows: true, side: THREE.DoubleSide });
  const inner = std("murs", "#dfdcd4", { roughness: 0.95 });
  const concrete = std("murs", "#a9a9a5", { roughness: 0.95 });
  const oak = std("charpente", "#d9a868", { roughness: 0.7 });
  const batten = std("toit", "#d8b68a", { roughness: 0.8 });
  const slate = std("toit", "#555556", { roughness: 0.5, metalness: 0.1 });
  const zinc = std("toit", "#9ba3a8", { roughness: 0.35, metalness: 0.75 });
  const brick = std("toit", "#a9573c", { roughness: 0.9 });
  const frame = std("fenetres", "#23272c", { roughness: 0.45 });
  const paint = std("fenetres", brand, { roughness: 0.55 });
  const glass = std("fenetres", "#24323a", { roughness: 0.04, metalness: 0.25, transparent: true, opacity: 0.6, depthWrite: false, envMapIntensity: 1.6 });
  const copper = std("eau", "#d07a4a", { roughness: 0.22, metalness: 0.95 });
  const cold = std("eau", "#2f7de0", { roughness: 0.4, emissive: "#2f7de0", emissiveIntensity: 0.25 });
  const warm = std("eau", "#e2472f", { roughness: 0.4, emissive: "#e2472f", emissiveIntensity: 0.25 });
  const white = std("eau", "#fbfbf9", { roughness: 0.3 });
  const wire = std("electricite", "#ffc82e", { roughness: 0.4, emissive: "#ffb300", emissiveIntensity: 0.9 });
  const bulb = std("electricite", "#fff4d6", { emissive: "#ffcf7a", emissiveIntensity: 0.4 });
  const spark = new THREE.MeshBasicMaterial({ color: "#fff6d8" });
  const drop = new THREE.MeshBasicMaterial({ color: "#ffffff" });
  const trunk = std("jardin", "#6b5846", { roughness: 1 });
  const gravel = std("jardin", "#a39c8f", { roughness: 1 });
  const deck = std("jardin", "#a98260", { roughness: 0.75 });
  const stone = std("jardin", "#b5b1a7", { roughness: 0.95 });
  const soft = std("murs", "#dcd8ce", { roughness: 1 });
  const accent = std("murs", brand, { roughness: 0.9 });
  const plank = std("murs", "#b98650", { roughness: 0.7 });

  const steel = std("jardin", "#a7adb2", { roughness: 0.35, metalness: 0.85 });
  real(block, shots.enduit, shots.enduitN, 0.9, false, 1.6); real(plaster, shots.enduit, shots.enduitN, 2.4, false, 0.5); plaster.map = null; real(inner, shots.enduit, shots.enduitN, 2.4, false, 0.4); inner.map = null; real(concrete, shots.enduit, shots.enduitN, 1.6);
  real(brick, shots.enduit, shots.enduitN, 0.5, false, 1.5);
  for (const m of [cladding, oak, batten, deck, plank]) real(m, shots.bois, shots.boisN, m === plank ? 1.4 : 0.9, true);
  real(slate, shots.ardoise, shots.ardoiseN, 0.7, false, 1.3); real(gravel, shots.gravier, shots.gravierN, 1.3, false, 1.4); real(stone, shots.ardoise, shots.ardoiseN, 1.1); real(trunk, shots.ardoise, shots.ardoiseN, 0.8, false, 2);

  const box = new THREE.BoxGeometry(1, 1, 1);
  const parts: Record<Part, THREE.Group> = { murs: new THREE.Group(), charpente: new THREE.Group(), toit: new THREE.Group(), fenetres: new THREE.Group(), eau: new THREE.Group(), electricite: new THREE.Group(), jardin: new THREE.Group() };
  (Object.keys(parts) as Part[]).forEach((k) => { parts[k].userData.part = k; scene.add(parts[k]); });
  const add = (g: THREE.Group, mat: THREE.Material, pos: V3, size: V3, rot?: V3) => {
    const m = new THREE.Mesh(box, mat);
    m.position.set(...pos); m.scale.set(...size);
    if (rot) m.rotation.set(...rot);
    m.castShadow = m.receiveShadow = true;
    g.add(m);
    return m;
  };

  /* ---------------------------------------------------------------- Terrain */
  const turf = new THREE.Mesh(new THREE.CircleGeometry(24, 64).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ map: shots.herbe, color: "#8f9440", roughness: 1, transparent: true, depthWrite: false }));
  shots.herbe.repeat.set(16, 16);
  // Le bord de la pelouse se fond dans la photo.
  (turf.material as THREE.MeshStandardMaterial).onBeforeCompile = (sh) => {
    sh.vertexShader = `varying vec2 ici;\n${sh.vertexShader}`.replace("#include <begin_vertex>", "#include <begin_vertex>\n ici = position.xz;");
    sh.fragmentShader = `varying vec2 ici;\n${sh.fragmentShader}`.replace("#include <opaque_fragment>", "diffuseColor.a = smoothstep(24., 12., length(ici));\n#include <opaque_fragment>");
  };
  turf.position.set(1.5, 0.005, 2.5); turf.receiveShadow = true; turf.renderOrder = -5; scene.add(turf);
  for (const [x, z, l, d] of [[0, 0, 11.4, 7.8], [7.3, 0.1, 5.2, 6]] as const) { const g = new THREE.Mesh(box, gravel); g.position.set(x, 0, z); g.scale.set(l, 0.05, d); g.receiveShadow = true; parts.jardin.add(g); }
  const garden: Item[] = [], stones: Item[] = [], wood: Item[] = [];
  for (let i = 0; i < 24; i++) garden.push({ pos: [0.95 + i * 0.36, 0.06, 4.95], size: [0.335, 0.09, 2.7], at: i / 24, from: [0, 1.2, 1], tint: rnd() * 0.2 - 0.1 });
  for (let i = 0; i < 9; i++) stones.push({ pos: [-1 + Math.sin(i) * 0.12, 0.03, 4.3 + i * 0.72], size: [1.15, 0.07, 0.56], at: i / 9, from: [0, 0.9, 0], tint: rnd() * 0.16 - 0.08 });
  const crowns: Parameters<typeof leaves>[0] = [], few = light ? 0.4 : 1;
  for (const [tx, tz, s] of [[-9.4, 1.4, 1.5], [-8.6, -5.4, 1.25], [12.6, -5.2, 1.7], [-15, -9, 1.9], [14.5, 3.4, 1.05]]) {
    wood.push({ pos: [tx, 1.1 * s, tz], size: [0.17 * s, 2.3 * s, 0.17 * s], at: 0 });
    for (let i = 0; i < 4; i++) { const a = i * 1.7 + tx; wood.push({ pos: [tx + Math.cos(a) * 0.42 * s, 2.35 * s, tz + Math.sin(a) * 0.42 * s], size: [0.07 * s, 1.5 * s, 0.07 * s], rot: [Math.sin(a) * 0.6, 0, -Math.cos(a) * 0.6], at: 0 }); }
    for (let i = 0; i < 9; i++) { const a = i * 2.4, d = i ? 0.95 * s : 0; crowns.push({ at: [tx + Math.cos(a) * d, (2.75 + (i % 3) * 0.72) * s, tz + Math.sin(a) * d], r: [s * (0.85 + rnd() * 0.35), s * (0.7 + rnd() * 0.3), s * (0.85 + rnd() * 0.35)], n: Math.round(210 * few) }); }
  }
  for (const [x, z, s] of [[-5.9, 4.4, 0.55], [-4.6, 4.35, 0.42], [-3.4, 4.45, 0.5], [10.3, 3.3, 0.6], [10.5, 1.6, 0.48], [10.4, -0.6, 0.55]]) crowns.push({ at: [x, s * 0.75, z], r: [s, s * 0.8, s], n: Math.round(130 * few) });
  crowns.push({ at: [1, 0.75, -8.6], r: [11, 0.8, 0.55], n: Math.round(1900 * few), square: true });
  const foliage = leaves(crowns, light ? 0.62 : 0.44, time);
  parts.jardin.add(foliage);
  const free = (x: number, z: number) => !((Math.abs(x) < 5.75 && Math.abs(z) < 3.95) || (x > 4.6 && x < 9.95 && z > -2.95 && z < 3.15) || (x > 0.7 && x < 9.5 && z > 3 && z < 6.35) || (Math.abs(x + 1) < 0.62 && z > 3 && z < 10.4));
  const blades = lawn(light ? 9000 : 42000, free, time);
  parts.jardin.add(blades);
  const gardens = [new Stack(box, deck, garden), new Stack(box, stone, stones), new Stack(new THREE.CylinderGeometry(0.62, 1, 1, 9), trunk, wood)];
  gardens.forEach((g) => parts.jardin.add(g.mesh));

  /* ---------------------------------------------------------------- Dalle, intérieur */
  add(parts.murs, concrete, [0, 0, 0], [2 * X + 0.3, 0.22, 2 * Z + 0.3]);
  add(parts.murs, concrete, [(X + EX) / 2 + 0.1, 0, (EZ0 + EZ1) / 2], [EX - X + 0.2, 0.22, EZ1 - EZ0 + 0.3]);
  const planks: Item[] = [];
  for (let i = 0; i < 40; i++) planks.push({ pos: [-4.7 + (i % 20) * 0.494, 0.125, i < 20 ? -1.5 : 1.5], size: [0.47, 0.04, 2.95], at: (i % 20) / 20, from: [0, 0.8, 0], tint: rnd() * 0.16 - 0.08 });
  for (let i = 0; i < 9; i++) planks.push({ pos: [5.42 + i * 0.44, 0.125, 0.1], size: [0.425, 0.04, EZ1 - EZ0 - 0.4], at: 0.5 + i / 20, from: [0, 0.8, 0], tint: rnd() * 0.16 - 0.08 });
  const floor = new Stack(box, plank, planks);
  parts.murs.add(floor.mesh);
  const room = new THREE.Group();
  parts.murs.add(room);
  // Cloisons
  for (const [x, z, l, d] of [[-1.9, -1.55, 0.1, 2.9], [-3.45, -0.1, 3, 0.1], [2.2, -1.55, 0.1, 2.9], [2.9, -0.1, 1.4, 0.1]] as const) add(room, inner, [x, 1.25, z], [l, 2.3, d]);
  // Séjour, cuisine, chambre, salle de bains : volumes simples, comme sur une maquette d'architecte.
  const rb = new RoundedBoxGeometry(1, 1, 1, 3, 0.12);
  const round = (mat: THREE.Material, pos: V3, size: V3) => { const m = new THREE.Mesh(rb, mat); m.position.set(...pos); m.scale.set(...size); m.castShadow = m.receiveShadow = true; room.add(m); };
  const rough = new THREE.Group(); room.add(rough);
  const keep0 = room.children.length;
  round(accent, [2.4, 0.38, 0.75], [2.1, 0.45, 0.9]); round(accent, [2.4, 0.72, 0.4], [2.1, 0.6, 0.25]);
  round(soft, [2.4, 0.3, 1.95], [1.1, 0.25, 0.6]);
  round(plank, [-3.4, 0.82, 1.5], [1.9, 0.07, 0.95]);
  for (const dx of [-0.6, 0, 0.6]) for (const dz of [-0.75, 0.75]) round(soft, [-3.4 + dx, 0.45, 1.5 + dz], [0.42, 0.5, 0.42]);
  round(soft, [-3.4, 0.38, -1.8], [1.6, 0.4, 2]); round(accent, [-3.4, 0.55, -1.4], [1.66, 0.16, 1.2]); round(inner, [-3.4, 0.66, -2.55], [1.3, 0.18, 0.4]);
  round(plank, [7.4, 0.55, -1.4], [1.8, 0.08, 0.7]); round(accent, [6.6, 0.4, 0.9], [0.85, 0.55, 0.85]);
  room.children.slice(keep0).forEach((m) => rough.add(m));
  // Restent : tapis, cuisine, carrelage de la salle de bains.
  const rug = std("murs", "#cfc8ba", { roughness: 1 }), tile = std("murs", "#e3e4e0", { roughness: 0.25 });
  add(room, rug, [2.4, 0.165, 1.6], [3, 0.03, 2.1]); add(room, tile, [3.55, 0.15, -1.55], [2.6, 0.03, 2.8]);
  add(room, soft, [0.2, 0.55, -2.75], [3.4, 0.86, 0.6]); add(room, slate, [0.2, 1.0, -2.75], [3.46, 0.05, 0.66]);
  for (let i = 0; i < 5; i++) add(room, frame, [-1.15 + i * 0.68, 0.9, -2.44], [0.4, 0.02, 0.02]);

  /* ---------------------------------------------------------------- Murs, parpaing par parpaing */
  const blocks: Item[] = [], clad: Item[] = [], shell: THREE.Mesh[] = [];
  const course = 0.25, len = 0.5;
  const top = H + RISE;
  for (const w of walls) {
    const max = w.gable ? top : w.h;
    for (let row = 0, y = 0.12; y < max - 0.02; row++, y += course) {
      const h = Math.min(course, max - y), mid = y + h / 2;
      const inset = w.gable && mid > H ? (mid - H) / Math.tan(PITCH) : 0;
      let free: [number, number][] = [[w.a + inset + (w.axis === "z" && !w.clad ? T : 0), w.b - inset - (w.axis === "z" && !w.clad ? T : 0)]];
      for (const o of w.holes) if (mid > o.y0 && mid < o.y1) free = free.flatMap(([a, b]): [number, number][] => (o.b <= a || o.a >= b ? [[a, b]] : [[a, o.a], [o.b, b]]));
      for (const [a, b] of free) {
        for (let u = a - (row % 2 ? len / 2 : 0); u < b - 0.01; u += len) {
          const l = Math.max(a, u), r = Math.min(b, u + len);
          if (r - l < 0.03) continue;
          blocks.push({ pos: place(w, (l + r) / 2, mid), size: dims(w, r - l - 0.014, h - 0.014, T), at: ((y / top) * 0.92 + rnd() * 0.05) * 0.95, tint: rnd() * 0.16 - 0.08 });
        }
      }
    }
    if (w.clad) {
      const n = Math.round((w.b - w.a) / 0.14), step = (w.b - w.a) / n;
      for (let i = 0; i < n; i++) {
        const u = w.a + (i + 0.5) * step, o = w.holes.find((q) => u > q.a && u < q.b);
        for (const [y0, y1] of o ? [[0.1, o.y0], [o.y1, w.h + 0.12]] : [[0.1, w.h + 0.12]]) if (y1 - y0 > 0.12) clad.push({ pos: place(w, u, (y0 + y1) / 2, T / 2 + 0.03), size: dims(w, step - 0.022, y1 - y0, 0.05), at: i / n, from: w.axis === "x" ? [0, 0.4, w.out * 1.4] : [w.out * 1.4, 0.4, 0], tint: rnd() * 0.24 - 0.12 });
      }
    } else {
      const sh = new THREE.Shape();
      const a = w.a - (w.axis === "x" ? 0.05 : 0), b = w.b + (w.axis === "x" ? 0.05 : 0);
      sh.moveTo(a, 0.1); sh.lineTo(b, 0.1); sh.lineTo(b, w.h + 0.1);
      if (w.gable) sh.lineTo((a + b) / 2, top + 0.08);
      sh.lineTo(a, w.h + 0.1); sh.closePath();
      for (const o of w.holes) {
        const y0 = Math.max(o.y0, 0.1001);
        sh.holes.push(new THREE.Path([[o.a, y0], [o.a, o.y1], [o.b, o.y1], [o.b, y0]].map(([x, y]) => new THREE.Vector2(x, y))));
      }
      const m = new THREE.Mesh(new THREE.ExtrudeGeometry(sh, { depth: 0.05, bevelEnabled: false }), plaster);
      if (w.axis === "x") m.position.z = w.out > 0 ? w.at : w.at - 0.05;
      else { m.rotation.y = -Math.PI / 2; m.position.x = w.out > 0 ? w.at + 0.05 : w.at; }
      m.castShadow = m.receiveShadow = true;
      shell.push(m); parts.murs.add(m);
    }
  }
  const masonry = new Stack(box, block, blocks, 0.05), wooden = new Stack(box, cladding, clad, 0.3);
  parts.murs.add(masonry.mesh, wooden.mesh);

  /* ---------------------------------------------------------------- Fenêtres */
  const frames: Item[] = [], panes: Item[] = [], shutters: Item[] = [];
  let wi = 0;
  for (const w of walls) for (const o of w.holes) {
    const at = (wi++ % 9) / 9, y0 = Math.max(o.y0, 0.12), h = o.y1 - y0, m = (o.a + o.b) / 2, my = (y0 + o.y1) / 2, l = o.b - o.a, f = 0.07;
    const from: V3 = w.axis === "x" ? [0, 0, w.out * 2.2] : [w.out * 2.2, 0, 0];
    const bar = (u: number, y: number, bl: number, bh: number, d = 0.12) => frames.push({ pos: place(w, u, y, T / 2 - 0.02), size: dims(w, bl, bh, d), at, from });
    bar(m, y0 + f / 2, l, f); bar(m, o.y1 - f / 2, l, f); bar(o.a + f / 2, my, f, h); bar(o.b - f / 2, my, f, h);
    if (o.kind === "door") {
      shutters.push({ pos: place(w, m, my, T / 2 - 0.03), size: dims(w, l - 0.14, h - 0.14, 0.07), at, from });
      bar(o.a + 0.2, my, 0.04, 0.6, 0.18);
      continue;
    }
    if (o.kind === "bay") for (let i = 1; i < 3; i++) bar(o.a + (l * i) / 3, my, f, h); else bar(m, my, 0.06, h);
    panes.push({ pos: place(w, m, my, T / 2 - 0.02), size: dims(w, l - 0.1, h - 0.1, 0.025), at, from });
    if (o.shutters) for (const s of [-1, 1]) {
      const u = s < 0 ? o.a - l / 4 - 0.02 : o.b + l / 4 + 0.02;
      shutters.push({ pos: place(w, u, my, T / 2 + 0.09), size: dims(w, l / 2 - 0.02, h + 0.06, 0.05), at, from });
      for (const dy of [-0.35, 0.35]) shutters.push({ pos: place(w, u, my + dy, T / 2 + 0.125), size: dims(w, l / 2 - 0.1, 0.09, 0.03), at, from });
    }
  }
  const windows = [new Stack(box, frame, frames, 0.4), new Stack(box, glass, panes, 0.4), new Stack(box, paint, shutters, 0.4)];
  windows[1].mesh.castShadow = false;
  windows.forEach((s) => parts.fenetres.add(s.mesh));

  /* ---------------------------------------------------------------- Charpente */
  const beams: Item[] = [], over = 0.42, slope = (Z + over) / Math.cos(PITCH);
  const beam = (pos: V3, size: V3, at: number, rot?: V3, from: V3 = [0, 3, 0]) => beams.push({ pos, size, rot, at, from, tint: rnd() * 0.18 - 0.09 });
  const W = 2 * X + 0.7;
  for (const s of [-1, 1]) beam([0, H + 0.17, s * (Z - 0.1)], [W, 0.14, 0.2], 0.02);
  for (const x of [-2.6, 2.6]) {
    beam([x, H + 0.34, 0], [0.14, 0.24, 2 * Z - 0.1], 0.14);
    beam([x, H + 0.4 + RISE / 2 - 0.15, 0], [0.16, RISE - 0.35, 0.16], 0.24);
    for (const s of [-1, 1]) {
      beam([x, H + 0.98, s * 0.86], [0.12, 0.13, 1.9], 0.3, [s * 0.72, 0, 0]);
      beam([x, H + RISE / 2 + 0.02, s * (Z / 2)], [0.14, 0.2, Z / Math.cos(PITCH) - 0.1], 0.36, [s * PITCH, 0, 0]);
    }
  }
  beam([0, H + RISE + 0.03, 0], [W, 0.24, 0.13], 0.45);
  for (const s of [-1, 1]) beam([0, H + RISE / 2 + 0.17, s * (Z / 2)], [W, 0.2, 0.13], 0.5, [s * PITCH, 0, 0]);
  const rafters = 20;
  for (let i = 0; i <= rafters; i++) for (const s of [-1, 1]) {
    const c = slope / 2, y = H + RISE + 0.3 - c * Math.sin(PITCH), z = s * c * Math.cos(PITCH);
    beam([-W / 2 + 0.04 + (i * (W - 0.08)) / rafters, y, z], [0.075, 0.15, slope], 0.55 + (i / rafters) * 0.4, [s * PITCH, 0, 0], [0, 2.4, s * 1.2]);
  }
  const timber = new Stack(box, oak, beams, 0.2);
  parts.charpente.add(timber.mesh);

  /* ---------------------------------------------------------------- Couverture, ardoise par ardoise */
  const tiles: Item[] = [], battens: Item[] = [], metal: Item[] = [], bricks: Item[] = [];
  const cols = light ? 26 : 34, rows = light ? 15 : 19, tw = (W + 0.1) / cols, th = slope / rows;
  const onRoof = (s: number, d: number, lift: number): [number, number] => [H + RISE + 0.4 - d * Math.sin(PITCH) + lift * Math.cos(PITCH), s * (d * Math.cos(PITCH) + lift * Math.sin(PITCH))];
  const sky2 = [{ x: -2.4, s: 1, d: 1.9 }, { x: 0.6, s: 1, d: 1.9 }];
  for (const s of [-1, 1]) for (let r = 0; r < rows; r++) {
    const d = slope - (r + 0.5) * th, [by, bz] = onRoof(s, d, 0);
    const holes = sky2.filter((k) => k.s === s && Math.abs(k.d - d) < 0.66).map((k) => k.x).sort((a, b) => a - b);
    let left = -W / 2 + 0.07;
    for (const hx of [...holes, W / 2 + 0.38]) { const l = hx - 0.45 - left; if (l > 0.1) battens.push({ pos: [left + l / 2, by, bz], size: [l, 0.035, 0.05], rot: [s * PITCH, 0, 0], at: (r / rows) * 0.25, from: [0, 1.2, s * 0.6] }); left = hx + 0.45; }
    for (let c = 0; c < cols; c++) {
      const x = -W / 2 - 0.05 + (c + 0.5 + (r % 2 ? 0.25 : -0.25)) * tw;
      if (Math.abs(x) > W / 2 + 0.06) continue;
      if (sky2.some((k) => k.s === s && Math.abs(k.x - x) < 0.5 && Math.abs(k.d - d) < 0.72)) continue;
      const [y, z] = onRoof(s, d, 0.05);
      tiles.push({ pos: [x, y, z], size: [tw - 0.014, 0.028, th * 1.55], rot: [s * PITCH - s * 0.045, 0, 0], at: 0.2 + (r / rows) * 0.62 + (c / cols) * 0.1, from: [0, 1.5, s * 1.1], tint: rnd() * 0.5 - 0.2, worn: (s > 0 && ((x - 2.9) / 0.95) ** 2 + ((d - 2.55) / 0.75) ** 2 < 0.75 + rnd() * 0.6) || rnd() < 0.035 });
    }
  }
  for (const k of sky2) {
    const [y, z] = onRoof(k.s, k.d, 0.1);
    for (const [dx, dd, l, d] of [[-0.42, 0, 0.09, 1.3], [0.42, 0, 0.09, 1.3], [0, 0.62, 0.92, 0.09], [0, -0.62, 0.92, 0.09]]) metal.push({ pos: [k.x + dx, y - dd * Math.sin(PITCH), z + dd * Math.cos(PITCH)], size: [l, 0.13, d], rot: [k.s * PITCH, 0, 0], at: 0.8, from: [0, 1.6, 1] });
  }
  metal.push({ pos: [0, H + RISE + 0.52, 0], size: [W + 0.14, 0.05, 0.3], at: 0.92, from: [0, 2, 0] });
  for (const s of [-1, 1]) {
    const [y, z] = onRoof(s, slope + 0.07, -0.06);
    metal.push({ pos: [0, y, z], size: [W + 0.14, 0.12, 0.13], at: 0.95, from: [0, 0.4, s * 1.6] });
    for (const x of [-X - 0.02, X + 0.02]) if (x < 0 || s < 0) metal.push({ pos: [x, y / 2, s * (Z + 0.14)], size: [0.085, y, 0.085], at: 0.97, from: [0, 0, s * 1.6] });
  }
  for (let r = 0; r < 13; r++) for (let c = 0; c < 4; c++) bricks.push({ pos: [-3.5 + (c % 2 ? 0.17 : -0.17), H + 1.5 + r * 0.15 + 0.6, -0.95 + (c < 2 ? 0.15 : -0.15)], size: [0.33, 0.135, 0.29], at: 0.55 + (r / 13) * 0.35, from: [0, 1.5, 0], tint: rnd() * 0.36 - 0.18 });
  bricks.push({ pos: [-3.5, H + 4.12, -0.95], size: [0.86, 0.09, 0.78], at: 0.95, tint: -0.3 });
  const skyGlass = new Stack(box, glass, sky2.map((k) => { const [y, z] = onRoof(k.s, k.d, 0.1); return { pos: [k.x, y, z] as V3, size: [0.78, 0.04, 1.18] as V3, rot: [k.s * PITCH, 0, 0] as V3, at: 0.85, from: [0, 1.6, 1] as V3 }; }));
  // Planches de rive : elles ferment les côtés du toit.
  const trims: Item[] = [];
  for (const x of [-W / 2 - 0.09, W / 2 + 0.09]) for (const s of [-1, 1]) { const [y, z] = onRoof(s, slope / 2, -0.07); trims.push({ pos: [x, y, z], size: [0.035, 0.27, slope + 0.05], rot: [s * PITCH, 0, 0], at: 0.72, from: [Math.sign(x) * 1.6, 0.4, 0] }); }
  for (const s of [-1, 1]) { const [y, z] = onRoof(s, slope - 0.02, -0.17); trims.push({ pos: [0, y, z], size: [W + 0.1, 0.2, 0.03], at: 0.7, from: [0, 0, s * 1.6] }); }
  // Toit plat de l'extension
  metal.push({ pos: [(X + EX) / 2 + 0.13, EH + 0.2, (EZ0 + EZ1) / 2], size: [EX - X + 0.3, 0.2, EZ1 - EZ0 + 0.4], at: 0.6, from: [0, 2.6, 0] });
  const roof = [new Stack(box, batten, battens), new Stack(box, slate, tiles, 0.1), new Stack(box, zinc, metal), new Stack(box, brick, bricks), skyGlass, new Stack(box, frame, trims)];
  roof.forEach((s) => parts.toit.add(s.mesh));

  /* ---------------------------------------------------------------- Eau et chauffage */
  const tank = new THREE.Mesh(new THREE.CapsuleGeometry(0.3, 0.9, 8, 20), white);
  tank.position.set(3.9, 1.05, -2.6); tank.castShadow = true;
  const fit = new THREE.Group();
  fit.add(tank);
  const rad: Item[] = [];
  for (const [x, z, ry] of [[-4.72, 1.6, 1], [-3, -2.88, 0], [4.72, 1.5, 1], [0.1, 2.86, 0]] as const) for (let i = 0; i < 9; i++) rad.push({ pos: ry ? [x, 0.55, z + (i - 4) * 0.12] : [x + (i - 4) * 0.12, 0.55, z], size: [0.09, 0.62, 0.09], at: 0.5 + i * 0.03, from: [0, 0.8, 0] });
  const radiators = new Stack(rb, white, rad);
  const tub = new THREE.Mesh(rb, white); tub.scale.set(1.5, 0.52, 0.75); tub.position.set(3.4, 0.4, -0.65); tub.castShadow = true;
  const basin = new THREE.Mesh(rb, white); basin.scale.set(0.55, 0.16, 0.42); basin.position.set(2.55, 0.9, -1.9); basin.castShadow = true;
  fit.add(tub, basin);
  parts.eau.add(fit, radiators.mesh);
  const y1 = 0.24;
  const pipes = [
    new Runs([[[3.8, 0.7, -2.5], [3.8, y1, -2.5], [3.8, y1, 0.25], [4.62, y1, 0.25], [4.62, y1, 1.5], [4.62, 0.5, 1.5]], [[3.8, y1, 0.25], [-4.5, y1, 0.25], [-4.5, y1, 1.6], [-4.62, 0.5, 1.6]], [[0.4, y1, 0.25], [0.4, y1, 2.75], [0.1, 0.5, 2.75]]], 0.05, warm, drop),
    new Runs([[[3.95, 0.7, -2.4], [3.95, y1, -2.4], [3.95, y1, 0.45], [-1.7, y1, 0.45], [-1.7, y1, -2.7], [-3, y1, -2.7], [-3, 0.5, -2.8]], [[-4.9, y1, 2.2], [-4.3, y1, 2.2], [-4.3, y1, 0.65], [2.9, y1, 0.65], [2.9, y1, -0.65]], [[1.9, y1, 0.65], [1.9, y1, -2.5], [1.2, y1, -2.5], [1.2, 1.15, -2.55]]], 0.05, cold, drop),
    new Runs([[[3.9, 1.8, -2.6], [3.9, 2.05, -2.6], [2.55, 2.05, -2.6], [2.55, 2.05, -1.98], [2.55, 1.05, -1.98]], [[3.9, 2.05, -2.6], [4.75, 2.05, -2.6], [4.75, 2.05, -0.65], [4.15, 2.05, -0.65], [4.15, 0.7, -0.65]]], 0.042, copper),
  ];
  pipes.forEach((p) => parts.eau.add(p.group));

  /* ---------------------------------------------------------------- Électricité */
  const lampsAt: V3[] = [[2.4, 2.05, 0.9], [-3.4, 1.95, 1.5], [-3.4, 2.05, -1.7], [0.2, 2.05, -1.9], [7.2, 2, 0.1], [3.6, 2.05, -1.6]];
  const panel: V3 = [-1.72, 1.55, -0.6], yc = 2.42;
  const board = add(parts.electricite, white, [-1.8, 1.5, -0.6], [0.1, 0.7, 0.46]);
  const cables = new Runs(lampsAt.map(([x, y, z], i): V3[] => [panel, [-1.72, yc + i * 0.02, -0.6], [-1.72, yc + i * 0.02, z], [x, yc + i * 0.02, z], [x, y, z]]).concat([
    [[-1.78, 1.2, -0.6], [-1.78, 0.35, -0.6], [-1.78, 0.35, -2.95], [-0.8, 0.35, -2.95]],
    [[-1.78, 0.35, -0.6], [-1.78, 0.35, 0.02], [4.75, 0.35, 0.02], [4.75, 0.35, 0.9]],
  ]), 0.022, wire, spark);
  parts.electricite.add(cables.group);
  const lamps: THREE.PointLight[] = [];
  const shades = lampsAt.map(([x, y, z], i) => {
    const m = new THREE.Mesh(new THREE.SphereGeometry(0.14, 18, 14), bulb);
    m.position.set(x, y - 0.1, z);
    parts.electricite.add(m);
    if (i !== 5 && !(light && i > 2)) { const l = new THREE.PointLight(0xffb765, 0, 7.5, 1.7); l.position.set(x, y - 0.35, z); scene.add(l); lamps.push(l); }
    return m;
  });
  const porch = new THREE.PointLight(0xffb765, 0, 6, 1.6); porch.position.set(-1, 2.45, 3.9); scene.add(porch);
  const solar: Item[] = [];
  for (let i = 0; i < 6; i++) { const [y, z] = onRoof(1, i < 3 ? 1.35 : 3.05, 0.16); solar.push({ pos: [2.25 + (i % 3) * 1.02, y, z], size: [0.98, 0.05, 1.62], rot: [PITCH, 0, 0], at: i / 6, from: [0, 2, 1.6] }); }
  const pv = std("electricite", "#14223f", { roughness: 0.16, metalness: 0.55 });
  const sunPanels = new Stack(box, pv, solar, 0.4);
  parts.electricite.add(sunPanels.mesh);

  /* ---------------------------------------------------------------- Chantier : échafaudage, échelle, matériaux */
  const tubes: Item[] = [], boards: Item[] = [], pallet: Item[] = [];
  const pole = (a: V3, b: V3, at: number) => {
    const d = new THREE.Vector3(...b).sub(new THREE.Vector3(...a)), e = new THREE.Euler().setFromQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.clone().normalize()));
    tubes.push({ pos: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2], size: [0.052, d.length(), 0.052], rot: [e.x, e.y, e.z], at, from: [0, 0.8, 1.6] });
  };
  const z0 = Z + 0.62, z1 = Z + 1.5, xs = [-5.4, -2.7, 0, 2.7, 5.4];
  xs.forEach((x, i) => { for (const z of [z0, z1]) pole([x, 0, z], [x, z === z1 ? 3.95 : 2.9, z], i * 0.05); for (const y of [0.35, 2.55]) pole([x, y, z0], [x, y, z1], 0.25 + i * 0.03); });
  for (const y of [0.35, 2.55, 3.2, 3.85]) pole([xs[0], y, z1], [xs[4], y, z1], 0.4);
  pole([xs[0], 0.35, z1], [xs[1], 2.55, z1], 0.5); pole([xs[4], 0.35, z1], [xs[3], 2.55, z1], 0.5);
  for (let k = 0; k < 3; k++) for (let i = 0; i < 4; i++) boards.push({ pos: [xs[i] + 1.35, 2.62, z0 + 0.15 + k * 0.29], size: [2.68, 0.045, 0.27], at: 0.55 + i * 0.05, from: [0, 0.6, 1.5], tint: rnd() * 0.2 });
  for (const dx of [-0.2, 0.2]) pole([4.1 + dx, 0, z1 + 1.1], [4.1 + dx, 4, z1 - 0.02], 0.7);
  for (let i = 1; i < 12; i++) pole([3.9, i / 3, z1 + 1.1 * (1 - i / 12)], [4.3, i / 3, z1 + 1.1 * (1 - i / 12)], 0.75);
  // Palette d'ardoises
  for (let i = 0; i < 5; i++) boards.push({ pos: [-3.4 + 0, 0.13, 6.2 + i * 0.22], size: [1.2, 0.03, 0.16], at: 0.3 });
  for (const dx of [-0.5, 0, 0.5]) boards.push({ pos: [-3.4 + dx, 0.07, 6.64], size: [0.1, 0.1, 1.05], at: 0.3 });
  for (let i = 0; i < 22; i++) for (const dz of [0, 0.5]) pallet.push({ pos: [-3.9 + i * 0.047, 0.31, 6.38 + dz], size: [0.03, 0.34, 0.44], rot: [0, 0, 0.12], at: 0.4 + i * 0.02, tint: rnd() * 0.4 - 0.2 });
  const works = [new Stack(new THREE.CylinderGeometry(0.5, 0.5, 1, 8), steel, tubes), new Stack(box, batten, boards), new Stack(box, slate, pallet)];
  works.forEach((g) => scene.add(g.mesh));

  /* ---------------------------------------------------------------- Pluie, fuite d'eau, halos */
  const rain = downpour(light ? 1400 : 4200, time);
  const hits: V3[] = [];
  for (let i = 0; i < (light ? 160 : 420); i++) { const s = rnd() < 0.75 ? 1 : -1, d = rnd() * slope, [y, z] = onRoof(s, d, 0.1); hits.push(rnd() < 0.72 ? [rnd() * W - W / 2, y, z] : [1 + rnd() * 8.4, 0.12, 3.7 + rnd() * 2.5]); }
  const splash = splashes(hits, time);
  scene.add(rain.mesh, splash.mesh);
  const pool = new THREE.Mesh(new THREE.CircleGeometry(1, 40).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ color: "#2c7fa8", roughness: 0.03, metalness: 0.1, transparent: true, opacity: 0.72 }));
  { const q = pool.geometry.attributes.position; for (let i = 1; i < q.count; i++) { const a = (i / 40) * 6.283, k = 1 + 0.16 * Math.sin(a * 3) + 0.1 * Math.sin(a * 5 + 1); q.setX(i, q.getX(i) * k); q.setZ(i, q.getZ(i) * k); } }
  pool.position.set(3.3, 0.176, -1.15);
  const drips = splashes(Array.from({ length: 26 }, (): V3 => [3.3 + (rnd() - 0.5) * 1.6, 0.2, -1.15 + (rnd() - 0.5) * 1.2]), time);
  scene.add(pool, drips.mesh);
  const haloMat = halo(), halos = [...lampsAt.slice(0, 5), [-1, 2.45, 3.6] as V3].map(([x, y, z]) => { const h = new THREE.Sprite(haloMat); h.position.set(x, y - 0.1, z); h.scale.setScalar(3.1); scene.add(h); return h; });

  /* ---------------------------------------------------------------- Mise en scène */
  const sunDay = new THREE.Color(0xffe6c2), sunNight = new THREE.Color(0x7f9dff), sunRain = new THREE.Color(0xb9c8d8), fresh = slate.color.clone(), old = new THREE.Color("#57574a");
  const raw = block.color.clone(), painted = new THREE.Color("#fffdf6");
  const shine = [slate, deck, gravel, stone, zinc].map((m) => ({ m, r: m.roughness }));
  const glow = new THREE.Color("#ffb457");
  const marked = new Set<Part>();
  const level: Record<Part, number> = { murs: 0, charpente: 0, toit: 0, fenetres: 0, eau: 0, electricite: 0, jardin: 0 };
  const keep = new Map<THREE.MeshStandardMaterial, { c: THREE.Color; i: number }>();
  Object.values(mats).flat().forEach((m) => keep.set(m, { c: m.emissive.clone(), i: m.emissiveIntensity }));
  const lit = new THREE.Color(brand).lerp(new THREE.Color("#ffffff"), 0.25);
  let shape = "";
  let turn = 0, size = { w: 1, h: 1, dpr: 1 }, busy = false, night = 0;

  const view = (pose: Pose) => {
    const tall = size.w / size.h < 0.85, wide = Math.max(0, 1.5 - size.w / size.h);
    const az = ((pose.az + turn) * Math.PI) / 180, el = (pose.el * Math.PI) / 180;
    const d = pose.dist * (tall ? 1.95 : 1.08 + wide * 0.45);
    const t = new THREE.Vector3(pose.at[0], pose.at[1], pose.at[2]);
    camera.position.set(t.x + Math.sin(az) * Math.cos(el) * d, t.y + Math.sin(el) * d, t.z + Math.cos(az) * Math.cos(el) * d);
    camera.position.y = Math.max(0.9, camera.position.y);
    camera.lookAt(t);
    // Laisse la place du texte : à côté sur ordinateur, en dessous sur téléphone.
    camera.setViewOffset(size.w, size.h, tall ? 0 : -pose.side * size.w * 0.2, tall ? size.h * pose.down : 0, size.w, size.h);
  };

  let gone = false;
  if (!light) void loadWide(base).then((t) => { if (gone) return t.dispose(); land.uniforms.day.value = t; redraw(); }).catch(() => {});
  return {
    set(pose, now) {
      const p = pose.p, worn = p.usure > 0.6;
      time.value = now;
      let moved = [masonry.set(p.murs), wooden.set(p.bardage), ...windows.map((s) => s.set(p.fenetres)), timber.set(p.charpente), ...roof.map((s) => s.set(p.toit, worn)), floor.set(p.sol), radiators.set(p.eau), sunPanels.set(p.solaire), ...gardens.map((g, i) => g.set(i < 2 ? p.jardin : p.arbres)), ...works.map((g) => g.set(p.echafaudage))].some(Boolean);
      rise.constant = p.enduit >= 0.999 ? 99 : p.enduit * (top + 0.2);
      // Coupe au niveau d'un joint : on voit le dessus des parpaings, jamais l'intérieur d'un bloc.
      cut.constant = p.coupe <= 0.001 ? 99 : top + 0.2 - p.coupe * (top + 0.2 - 1.121);
      shell.forEach((m) => (m.visible = p.enduit > 0.01));
      room.visible = p.pieces > 0.01; room.scale.set(1, Math.max(0.01, p.pieces), 1); room.position.y = 0.13 * (1 - p.pieces);
      for (const r of pipes) moved = r.set(p.coupe > 0.01 || p.fenetres < 0.5 ? p.eau : 0) || moved; fit.visible = p.pieces > 0.3 && p.coupe > 0.01;
      block.color.lerpColors(raw, painted, p.coupe);
      moved = cables.set(p.electricite) || moved; board.visible = p.electricite > 0.05; shades.forEach((m) => (m.visible = p.electricite > 0.9 || pose.night > 0.05));
      parts.charpente.position.y = pose.lift * 2.6; parts.toit.position.y = pose.lift * 4.6; sunPanels.mesh.position.y = pose.lift * 5.4;
      pipes.forEach((r) => r.flow(now)); cables.flow(now);

      night = pose.night;
      const wet = pose.rain, sig = `${p.enduit.toFixed(3)}|${p.coupe.toFixed(3)}|${p.pieces.toFixed(3)}|${pose.lift.toFixed(3)}|${p.eau.toFixed(3)}`;
      if (moved || sig !== shape) { renderer.shadowMap.needsUpdate = true; shape = sig; }
      sun.color.lerpColors(sunDay, sunRain, wet).lerp(sunNight, night);
      sun.intensity = (4 - wet * 3.1) * (1 - night) + night * 0.95;
      sky.intensity = 0.35 + wet * 0.25 - night * 0.22;
      scene.environmentIntensity = (0.95 - wet * 0.42) * (1 - night) + night * 0.13;
      land.uniforms.rain.value = wet; land.uniforms.night.value = night;
      rain.set(wet * (p.coupe > 0.3 ? 0 : 1)); splash.set(wet * p.toit * (p.coupe > 0.3 ? 0 : 1), size.dpr * (size.h / 900));
      slate.color.lerpColors(fresh, old, clamp((p.usure - 0.4) / 0.3)).multiplyScalar(1 - wet * 0.3);
      for (const { m, r } of shine) m.roughness = r * (1 - wet * 0.55);
      pool.visible = drips.mesh.visible = p.fuite > 0.02; pool.scale.setScalar(0.1 + p.fuite * 0.92); drips.set(p.fuite, size.dpr * (size.h / 900));
      warm.emissiveIntensity = 0.25 + p.chaud * 0.9; white.emissive.set("#ff5a1f"); white.emissiveIntensity = p.chaud * 0.55;
      const lampOn = Math.max(night, wet * 0.75) * (pose.dark ? p.electricite : 1);
      lamps.forEach((l, i) => (l.intensity = 15 * (pose.dark ? clamp(p.electricite * 6 - i) : lampOn))); porch.intensity = lampOn * 7;
      haloMat.opacity = night * lampOn * 0.75; halos.forEach((h) => (h.visible = haloMat.opacity > 0.02));

      busy = false;
      for (const k of Object.keys(level) as Part[]) {
        const want = marked.has(k) ? 1 : 0;
        if (Math.abs(want - level[k]) > 0.004) busy = true;
        level[k] += (want - level[k]) * 0.14;
        for (const m of mats[k]) {
          const o = keep.get(m)!;
          if (level[k] <= 0.01) { if (m !== warm && m !== white) { m.emissive.copy(o.c); m.emissiveIntensity = o.i; } continue; }
          if (level[k] > 0.01) { m.emissive.copy(o.c).multiplyScalar(o.i).lerp(lit, level[k] * 0.55); m.emissiveIntensity = 1; }
        }
      }
      if (level.fenetres < 0.01) { glass.emissive.copy(glow); glass.emissiveIntensity = lampOn * 0.6; }
      glass.opacity = 0.62 - p.coupe * 0.3;
      if (level.electricite < 0.01) bulb.emissiveIntensity = 0.3 + lampOn * 4;
      view(pose);
    },
    pick(x, y) {
      const ray = new THREE.Raycaster();
      ray.setFromCamera(new THREE.Vector2(x, y), camera);
      for (const m of [masonry, wooden, timber, floor, ...windows, ...roof, ...gardens, sunPanels, radiators]) m.mesh.boundingSphere = null;
      const hit = ray.intersectObjects(Object.values(parts), true).find((h) => h.object.visible && h.object !== foliage && h.object !== blades);
      let o: THREE.Object3D | null = hit?.object ?? null;
      while (o && !o.userData.part) o = o.parent;
      return (o?.userData.part as Part) ?? null;
    },
    mark(list) { marked.clear(); list.forEach((k) => marked.add(k)); busy = true; },
    yaw(v) { turn = v; },
    resize(w, h, dpr) { size = { w, h, dpr }; camera.aspect = w / h; renderer.setPixelRatio(dpr); renderer.setSize(w, h, false); camera.updateProjectionMatrix(); },
    render() { renderer.render(scene, camera); },
    furnish(dir) {
      const put: [string, V3, number][] = [["canape-3", [2.4, 0.18, 0.75], 0], ["table-basse", [2.4, 0.18, 1.95], 0], ["table-repas", [-3.4, 0.145, 1.5], 0], ["lit-160", [-3.4, 0.145, -1.75], 0], ["linge-160", [-3.4, 0.145, -1.75], 0], ["lounge", [6.7, 0.145, 0.9], 0.6], ["commode", [7.4, 0.145, -2.3], 0], ...[-0.45, 0.45].flatMap((dx): [string, V3, number][] => [["chaise", [-3.4 + dx, 0.145, 0.85], 0], ["chaise", [-3.4 + dx, 0.145, 2.15], Math.PI]])];
      void import("three/examples/jsm/loaders/GLTFLoader.js").then(async ({ GLTFLoader }) => {
        const l = new GLTFLoader(), names = [...new Set(put.map((x) => x[0]))];
        const got = new Map(await Promise.all(names.map(async (n) => [n, (await l.loadAsync(`${dir}${n}.glb`)).scene] as const)));
        if (gone) return;
        for (const [n, at, turn] of put) { const m = got.get(n)!.clone(); m.position.set(...at); m.rotation.y = turn; m.traverse((o) => { o.castShadow = o.receiveShadow = true; }); room.add(m); }
        rough.visible = false; shape = ""; redraw();
      }).catch(() => { /* Les volumes simples restent. */ });
    },
    project(at) {
      const v = new THREE.Vector3(...at).project(camera);
      return { x: ((v.x + 1) / 2) * size.w, y: ((1 - v.y) / 2) * size.h, front: v.z < 1 };
    },
    moving: () => busy,
    dispose() {
      scene.traverse((o) => { if (o instanceof THREE.Mesh) o.geometry.dispose(); });
      Object.values(mats).flat().forEach((m) => m.dispose());
      Object.values(shots).forEach((t) => t.dispose()); env.dispose(); renderer.dispose(); gone = true;
    },
  };
}
