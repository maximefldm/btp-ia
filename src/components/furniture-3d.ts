import type * as T from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import { TessellateModifier } from "three/examples/jsm/modifiers/TessellateModifier.js";
import { mergeGeometries, mergeVertices } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { BULBS, STYLE_3D, type Bulb } from "./styles-3d";
import { def, type Item, type ItemKind, type Room, type StyleKind } from "@/lib/furniture";

type Three = typeof T;

// ---------- Matières ----------

/** Suite pseudo-aléatoire fixe : la même maison a toujours le même aspect. */
const random = (seed: number) => () => {
  seed = (seed * 16807) % 2147483647;
  return seed / 2147483647;
};
const shade = (hex: string, k: number) => `rgb(${[1, 3, 5].map((i) => Math.max(0, Math.min(255, Math.round(parseInt(hex.slice(i, i + 2), 16) * k)))).join()})`;

type Paint = (g: CanvasRenderingContext2D, w: number, h: number, rnd: () => number) => void;
const speckle = (g: CanvasRenderingContext2D, w: number, h: number, rnd: () => number, n: number, alpha: number, size: number) => {
  for (let i = 0; i < n; i++) {
    g.fillStyle = rnd() > 0.5 ? `rgba(255,255,255,${alpha * rnd()})` : `rgba(40,40,50,${alpha * rnd()})`;
    g.fillRect(rnd() * w, rnd() * h, size * (0.5 + rnd()), size * (0.5 + rnd()));
  }
};
const tiles = (color: string, joint: string, cols: number, rows: number, noise = 0.05): Paint => (g, w, h, rnd) => {
  for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) {
    g.fillStyle = shade(color, 0.985 + rnd() * 0.03);
    g.fillRect((i * w) / cols, (j * h) / rows, w / cols + 1, h / rows + 1);
  }
  speckle(g, w, h, rnd, 5000, noise, 5);
  g.fillStyle = joint;
  for (let i = 0; i < cols; i++) g.fillRect((i * w) / cols, 0, 2.5, h);
  for (let j = 0; j < rows; j++) g.fillRect(0, (j * h) / rows, w, 2.5);
};
/** Motif, taille réelle du motif en mètres (largeur, hauteur), rugosité. */
const TEXTURED = {
  tile: [tiles("#cbc6bc", "#a39d93", 2, 2), 1.2, 1.2, 0.35],
  stone: [tiles("#a9acaf", "#86898c", 2, 2, 0.09), 1.2, 1.2, 0.4],
  faience: [tiles("#e4dfd6", "#c5bfb4", 1, 2, 0.03), 1.2, 1.2, 0.25],
} satisfies Record<string, [Paint, number, number, number]>;
/** Photos de vraies matières (Poly Haven, CC0), servies depuis public/3d. `tint` : couleur moyenne linéaire, pour la lumière renvoyée. */
const PHOTO = {
  parquet: { file: "parquet", size: 1.7, tint: [0.329, 0.217, 0.126], relief: 0.8, gloss: true, roughness: 0.9 },
  oak: { file: "chene", size: 1, turn: true, tint: [0.279, 0.191, 0.123], relief: 0.4, gloss: true, roughness: 0.95 },
  walnut: { file: "chene", size: 1, turn: true, tint: [0.279, 0.191, 0.123], color: "#8a6249", relief: 0.4, gloss: true, roughness: 0.9 },
  marble: { file: "marbre", size: 1.7, tint: [0.87, 0.86, 0.84], relief: 0, roughness: 0.14 },
  deck: { file: "terrasse", size: 1.8, tint: [0.35, 0.16, 0.074], relief: 1, roughness: 0.8 },
  concrete: { file: "beton", size: 2, tint: [0.269, 0.243, 0.196], color: "#f2f4f8", relief: 0.4, roughness: 0.8 },
  sofa: { file: "laine", size: 0.27, tint: [0.676, 0.676, 0.676], color: "#b5ada0", relief: 1, roughness: 1 },
  accent: { file: "laine", size: 0.27, tint: [0.676, 0.676, 0.676], color: "#94836f", relief: 1, roughness: 1 },
  cream: { file: "lin", size: 0.27, tint: [0.749, 0.749, 0.749], color: "#efe8dc", relief: 1, roughness: 1 },
  duvet: { file: "lin", size: 0.27, tint: [0.749, 0.749, 0.749], color: "#d9d3c7", relief: 1, roughness: 1 },
  linen: { file: "lin", size: 0.27, tint: [0.749, 0.749, 0.749], color: "#ffffff", relief: 0.8, roughness: 1 },
  curtain: { file: "lin", size: 0.27, tint: [0.749, 0.749, 0.749], color: "#f1ece3", relief: 0.8, roughness: 1 },
  clay: { file: "tuile", size: 2.6, tint: [0.342, 0.114, 0.047], relief: 1.6, roughness: 0.85 },
  dark: { file: "tuile-sombre", like: "tuile", size: 2.6, tint: [0.051, 0.055, 0.064], relief: 1.6, roughness: 0.6 },
  slate: { file: "ardoise", size: 3, high: 2.275, tint: [0.156, 0.15, 0.133], color: "#a9b4c4", relief: 1.2, roughness: 0.6 },
  rug: { file: "tapis", size: 0.5, tint: [0.814, 0.648, 0.498], color: "#eee9e2", relief: 1.4, roughness: 1 },
} satisfies Record<string, { file: string; /** Taille réelle de la photo, en mètres. */ size: number; /** Hauteur, si la photo n'est pas carrée. */ high?: number; /** Relief d'une autre photo. */ like?: string; /** Veines dans l'autre sens. */ turn?: boolean; tint: [number, number, number]; color?: string; relief: number; gloss?: boolean; roughness: number }>;
const PLAIN = {
  render: { color: "#e2ddd3", roughness: 0.95 },
  cut: { color: "#4b5058", roughness: 0.9 },
  ceiling: { color: "#ffffff", roughness: 1, emissive: "#ffffff", emissiveIntensity: 0.42 },
  white: { color: "#efefec", roughness: 0.45 },
  /** Façades de cuisine et de rangement : laque mate. */
  lacquer: { color: "#d6cfc3", roughness: 0.55 },
  /** Menuiseries en aluminium anthracite. */
  frame: { color: "#2f3134", roughness: 0.5, metalness: 0.2 },
  ceramic: { color: "#ffffff", roughness: 0.12 },
  worktop: { color: "#46484c", roughness: 0.35 },
  steel: { color: "#c9ccd0", roughness: 0.32, metalness: 0.9 },
  chrome: { color: "#e6e9ec", roughness: 0.12, metalness: 1 },
  mirror: { color: "#eef3f6", roughness: 0.04, metalness: 1 },
  black: { color: "#202226", roughness: 0.5 },
  screen: { color: "#0d0f13", roughness: 0.12 },
  leaf: { color: "#5d8a55", roughness: 0.7, side: 2 as T.Side },
  pot: { color: "#c9b7a3", roughness: 0.85 },
  car: { color: "#5d7288", roughness: 0.25, metalness: 0.35 },
  lamp: { color: "#fff6e3", emissive: "#ffe9c4", emissiveIntensity: 0.9 },
  art1: { color: "#b98f68", roughness: 1 },
  art2: { color: "#53708a", roughness: 1 },
  book1: { color: "#a08770", roughness: 0.9 },
  book2: { color: "#4a4f52", roughness: 0.9 },
  book3: { color: "#e2dacb", roughness: 0.9 },
  glass: { color: "#cfe3ee", roughness: 0.05, transparent: true, opacity: 0.22, depthWrite: false },
} satisfies Record<string, T.MeshStandardMaterialParameters>;
export type Matter = keyof typeof TEXTURED | keyof typeof PHOTO | keyof typeof PLAIN | `model:${string}`;

// ---------- Modèles 3D détaillés : vrais meubles du commerce (render/meubles.py), objets Poly Haven, tissus simulés par render/tissus.py ----------

/** Taille réelle en mètres (largeur, profondeur) des modèles faits maison, tissu qui dépasse non compris. */
const SEWN: Record<string, readonly [number, number]> = { "lit-90": [0.96, 2.09], "linge-160": [1.58, 2.18], "linge-160-bois": [1.84, 2.37], "linge-160-metal": [1.57, 2.12] };
/** Hauteur de l'assise (ou du matelas) et recul des coussins depuis le dos, à la taille d'origine du meuble. */
const SEAT: Record<string, readonly [number, number]> = {
  "canape-3": [0.47, 0.49], "canape-3-bois": [0.43, 0.42], "canape-3-metal": [0.53, 0.34], "canape-2": [0.47, 0.47], "canape-2-metal": [0.45, 0.4], "canape-angle": [0.4, 0.36], "canape-angle-bois": [0.47, 0.42], "canape-angle-metal": [0.53, 0.38],
  "lit-160": [0.7, 0.56], "lit-160-bois": [0.51, 0.84], "lit-160-metal": [0.53, 0.6],
};
/** Hauteur du plan de travail d'un bureau à dosseret, à sa taille d'origine. */
const TOP: Record<string, number> = { "bureau-bois": 0.89, "bureau-metal": 0.76 };
type Product = "canape-3" | "canape-2" | "canape-angle" | "fauteuil" | "lounge" | "chaise" | "tabouret" | "table-repas" | "table-basse" | "meuble-tv" | "buffet" | "lit-160" | "chevet" | "commode" | "commode-haute" | "bureau" | "chaise-bureau" | "lampe-chevet" | "lampe-bureau" | "lampadaire" | "suspension" | "suspension-dome" | "vases" | "vase-gres" | "coussin-blanc" | "coussin-sable" | "tableau" | "tableau-large" | "miroir" | "paniers" | "pouf" | "plateau" | "horloge-metal";
export type Model = Product | "plante" | "plante-basse" | "succulente" | "vase" | "vase-haut" | "poires" | "planche" | "coupe" | "lit-90" | "linge-160";
const table: Model[] = ["table-repas", "chaise", "suspension", "coupe", "vase-gres"];
const USES: Partial<Record<ItemKind, Model[]>> = {
  armchair: ["fauteuil", "lounge"], coffee: ["table-basse", "succulente", "plateau"], tv: ["meuble-tv", "vases"], plant: ["plante"], table6: table, table4: table, bedside: ["chevet", "lampe-chevet"],
  dresser: ["commode", "commode-haute", "vase-gres"], sideboard: ["buffet", "vases", "lampe-chevet"], shoes: ["vase-gres", "coupe"], base: ["planche", "poires", "plante-basse"], basin: ["succulente"], basin2: ["succulente"], island: ["coupe", "suspension-dome", "tabouret"], desk: ["bureau", "chaise-bureau", "lampe-bureau", "plante-basse"], floorlamp: ["lampadaire"],
  shelf: ["succulente", "vase", "vase-gres", "vases"], sofa: ["canape-3", "canape-2", "coussin-blanc", "coussin-sable"], corner: ["canape-angle", "coussin-blanc", "coussin-sable"], bed: ["lit-160", "linge-160", "coussin-sable", "coussin-blanc"], bed1: ["lit-90"], art: ["tableau", "tableau-large"], mirror: ["miroir"], basket: ["paniers"], pouf: ["pouf"], clock: ["horloge-metal"],
};
interface Loaded { /** Fichier, donc produit réel, qui dépend du style. */ file: string; parts: { geometry: T.BufferGeometry; matter: Matter }[]; size: T.Vector3 }

export class Matters {
  private readonly made = new Map<Matter, T.MeshStandardMaterial>();
  private readonly textures: T.Texture[] = [];
  private readonly waiting: Promise<unknown>[] = [];
  private readonly files = new Map<string, T.Texture>();
  readonly models = new Map<Model, Loaded>();
  /** `drawn` : appelé à l'arrivée de chaque photo, pour redessiner. */
  constructor(private readonly three: Three, private readonly sharp: number, private readonly drawn: () => void = () => {}, private readonly style: StyleKind = "modern") {}
  /** Teinte du style pour une matière, s'il en a une. */
  private tone(name: Matter) {
    const t = STYLE_3D[this.style].tones[name];
    return t == null ? null : typeof t === "string" ? new this.three.Color(t) : new this.three.Color().setRGB(...t);
  }

  /** Charge les modèles utiles à ces meubles. Un modèle absent n'empêche rien : le meuble est dessiné plus simplement. */
  async load(kinds: ItemKind[]) {
    const names = [...new Set(kinds.flatMap((k) => USES[k] ?? []))].filter((n) => !this.models.has(n));
    if (!names.length) return;
    const { GLTFLoader } = await import("three/examples/jsm/loaders/GLTFLoader.js"), loader = new GLTFLoader();
    await Promise.all(names.map(async (name) => {
      try {
        const file = STYLE_3D[this.style].models[name] ?? name, { scene } = await loader.loadAsync(`/3d/${file}.glb`), sewn = SEWN[file] ?? null, box = new this.three.Box3().setFromObject(scene), parts: Loaded["parts"] = [];
        const shift = sewn ? new this.three.Matrix4() : new this.three.Matrix4().makeTranslation(-(box.min.x + box.max.x) / 2, -box.min.y, -(box.min.z + box.max.z) / 2);
        scene.updateMatrixWorld(true);
        scene.traverse((o) => {
          const mesh = o as T.Mesh;
          if (!mesh.isMesh) return;
          // Un tissu fait maison prend la matière de l'app qui porte son nom.
          if (sewn) return void parts.push({ geometry: mesh.geometry.applyMatrix4(mesh.matrixWorld), matter: (mesh.material as T.Material).name as Matter });
          const material = mesh.material as T.MeshStandardMaterial, matter: Matter = `model:${file}/${material.name}`;
          for (const t of [material.map, material.normalMap, material.roughnessMap]) if (t) { t.anisotropy = this.sharp; this.textures.push(t); }
          // Verre et bois dans une même matière : sans profondeur, l'arrière du meuble passerait devant.
          if (material.transparent) material.depthWrite = true;
          if (material.name.includes("globe")) Object.assign(material, { emissive: new this.three.Color("#ffe9c4"), emissiveIntensity: 0.8 });
          this.made.set(matter, material);
          parts.push({ geometry: mesh.geometry.applyMatrix4(mesh.matrixWorld).applyMatrix4(shift), matter });
        });
        this.models.set(name, { file, parts, size: box.getSize(new this.three.Vector3()).setX(sewn?.[0] ?? box.max.x - box.min.x).setZ(sewn?.[1] ?? box.max.z - box.min.z) });
      } catch (e) {
        console.error("[3d]", name, e);
      }
    }));
  }
  /** Attend que toutes les photos demandées soient là. */
  ready() { return Promise.allSettled(this.waiting); }
  /** Photo de public/3d. `color` : image en couleur, sinon relief ou brillance. */
  photo(file: string, size: number, color = false, turn = false, high = size): T.Texture {
    const key = `${file}${turn}`, old = this.files.get(key);
    if (old) return old;
    const { three } = this, t = new three.Texture();
    this.waiting.push(new three.ImageLoader().loadAsync(`/3d/${file}.webp`).then((image) => { t.image = image; t.needsUpdate = true; this.drawn(); }));
    t.wrapS = t.wrapT = three.RepeatWrapping;
    t.repeat.set(1 / size, 1 / high);
    if (turn) t.rotation = Math.PI / 2;
    if (color) t.colorSpace = three.SRGBColorSpace;
    t.anisotropy = this.sharp;
    this.files.set(key, t);
    this.textures.push(t);
    return t;
  }
  get(name: Matter): T.MeshStandardMaterial {
    const old = this.made.get(name);
    if (old) return old;
    const { three } = this;
    let m: T.MeshStandardMaterial;
    if (name in TEXTURED) {
      const [paint, w, h, roughness] = TEXTURED[name as keyof typeof TEXTURED];
      const canvas = document.createElement("canvas");
      canvas.width = 1024;
      canvas.height = 512;
      if (Math.abs(w - h) < 0.1) canvas.width = canvas.height = w > 1 ? 1024 : 256;
      paint(canvas.getContext("2d")!, canvas.width, canvas.height, random(name.length * 7919 + 13));
      const map = new three.CanvasTexture(canvas);
      map.wrapS = map.wrapT = three.RepeatWrapping;
      map.repeat.set(1 / w, 1 / h);
      map.colorSpace = three.SRGBColorSpace;
      map.anisotropy = this.sharp;
      this.textures.push(map);
      m = new three.MeshStandardMaterial({ map, roughness });
    } else if (name in PHOTO) {
      const p: { file: string; like?: string; size: number; high?: number; turn?: boolean; color?: string; relief: number; gloss?: boolean; roughness: number } = PHOTO[name as keyof typeof PHOTO];
      m = new three.MeshStandardMaterial({ color: p.color ?? "#ffffff", roughness: p.roughness, map: this.photo(p.file, p.size, true, p.turn, p.high), ...(p.relief ? { normalMap: this.photo(`${p.like ?? p.file}-relief`, p.size, false, p.turn, p.high), normalScale: new three.Vector2(p.relief, p.relief) } : {}) });
      if (p.gloss) m.roughnessMap = this.photo(`${p.file}-brillance`, p.size, false, p.turn);
    } else m = new three.MeshStandardMaterial(PLAIN[name as keyof typeof PLAIN]);
    const tone = this.tone(name);
    if (tone) m.color.copy(tone);
    // Le mur brut reste derrière sa peinture, même vu de très loin.
    if (name === "render") Object.assign(m, { polygonOffset: true, polygonOffsetFactor: 2, polygonOffsetUnits: 8 });
    this.made.set(name, m);
    return m;
  }
  /** Couleur moyenne, pour la lumière renvoyée aux autres surfaces. */
  tint(name: Matter): T.Color {
    const m = this.get(name);
    if (name in PHOTO) return new this.three.Color(...PHOTO[name as keyof typeof PHOTO].tint).multiply(m.color);
    const img = m.map?.image as HTMLCanvasElement | undefined;
    if (!img) return m.color.clone();
    const c = document.createElement("canvas");
    c.width = c.height = 8;
    const g = c.getContext("2d")!;
    g.drawImage(img, 0, 0, 8, 8);
    const px = g.getImageData(0, 0, 8, 8).data, sum = [0, 0, 0];
    for (let i = 0; i < px.length; i++) if (i % 4 < 3) sum[i % 4] += px[i] / 64 / 255;
    return new this.three.Color().setRGB(sum[0], sum[1], sum[2], this.three.SRGBColorSpace).multiply(m.color);
  }
  keep<X extends T.Texture>(t: X): X { this.textures.push(t); return t; }
  dispose() { for (const t of this.textures) t.dispose(); }
}

// ---------- Volumes, réunis par matière : quelques appels de dessin pour toute la maison ----------

export class Pile {
  private readonly parts = new Map<Matter, T.BufferGeometry[]>();
  private readonly m: T.Matrix4;
  /** Avec `record` : modèles posés, nom et matrice, sans recopier leur volume. */
  readonly placed: { name: string; matrix: number[] }[] = [];
  /** Parties lumineuses des luminaires posés, dans le repère de la maison : allumées le soir. */
  readonly bulbs: Bulb[] = [];
  private count = 0;
  /** Hauteur du niveau : tout ce qui est posé ensuite monte d'autant. */
  lift = 0;
  constructor(readonly three: Three, readonly models?: Matters["models"], readonly record = false) { this.m = new three.Matrix4(); }
  /** Pose les volumes suivants dans le repère d'un objet : x largeur, y profondeur (dos en négatif), z hauteur. */
  at(x: number, y: number, z: number, degrees: number) {
    this.m.makeRotationY((-degrees * Math.PI) / 180).setPosition(x, z + this.lift, y);
  }
  add(matter: Matter, g: T.BufferGeometry, own = matter.startsWith("model:")) {
    const flat = g.index ? g.toNonIndexed() : g;
    if (flat !== g) g.dispose();
    // Un modèle garde son propre placage.
    if (own) {
      for (const k of Object.keys(flat.attributes)) if (!["position", "normal", "uv"].includes(k)) flat.deleteAttribute(k);
      return this.push(matter, flat);
    }
    // Motif à l'échelle réelle, dans le sens de la plus grande longueur de chaque face.
    const p = flat.getAttribute("position"), n = flat.getAttribute("normal"), uv = new Float32Array(p.count * 2);
    flat.computeBoundingBox();
    const s = flat.boundingBox!.getSize(new this.three.Vector3());
    // Marbre et bois se suivent d'un meuble au voisin, au lieu de répéter le même dessin.
    const marble = matter === "marble", e = this.m.elements, [ox, oz] = marble || matter === "oak" || matter === "walnut" ? [e[0] * e[12] + e[2] * e[14], e[8] * e[12] + e[10] * e[14]] : [0, 0];
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i) + ox, y = p.getY(i), z = p.getZ(i) + oz;
      const [ax, ay, az] = [Math.abs(n.getX(i)), Math.abs(n.getY(i)), Math.abs(n.getZ(i))];
      let [u, v] = ay >= ax && ay >= az ? [x, z] : ax >= az ? [z, y] : [x, y];
      const [lu, lv] = ay >= ax && ay >= az ? [s.x, s.z] : ax >= az ? [s.z, s.y] : [s.x, s.y];
      if (lv > lu && !marble) [u, v] = [v, u];
      uv[i * 2] = u; uv[i * 2 + 1] = v;
    }
    for (const k of Object.keys(flat.attributes)) if (k !== "position" && k !== "normal") flat.deleteAttribute(k);
    flat.setAttribute("uv", new this.three.BufferAttribute(uv, 2));
    this.push(matter, flat);
  }
  private push(matter: Matter, flat: T.BufferGeometry) {
    flat.applyMatrix4(this.m);
    const list = this.parts.get(matter);
    if (list) list.push(flat);
    else this.parts.set(matter, [flat]);
  }
  /** Point lumineux, dans le repère de l'objet posé. */
  light(b: Bulb, at?: T.Matrix4) {
    const m = at ? this.m.clone().multiply(at) : this.m, p = new this.three.Vector3(b.x, b.y, b.z).applyMatrix4(m), k = m.getMaxScaleOnAxis(), e = m.elements;
    this.bulbs.push({ ...b, x: p.x, y: p.y, z: p.z, r: b.r * k, h: b.h * Math.hypot(e[4], e[5], e[6]) });
  }
  /** Hauteur de l'assise ou du matelas, et place des coussins, d'un meuble posé. */
  seat(name: Model, h: number) {
    const m = this.models!.get(name)!, k = h / m.size.y, [top, from] = SEAT[m.file];
    return { k, top: top * k, from: from * k };
  }
  /** Pose un modèle détaillé, ramené à la taille demandée (h absent : proportions gardées). Faux s'il n'est pas chargé. */
  model(name: Model, x: number, y: number, z: number, w: number, d: number, h?: number, degrees = 0): boolean {
    const m = this.models?.get(name);
    if (!m) return false;
    const turned = degrees % 180 !== 0, sx = (turned ? d : w) / m.size.x, sz = (turned ? w : d) / m.size.z;
    const at = new this.three.Matrix4().makeRotationY((degrees * Math.PI) / 180).setPosition(x, z, y).scale(new this.three.Vector3(sx, h == null ? (sx + sz) / 2 : h / m.size.y, sz));
    for (const b of BULBS[m.file] ?? []) this.light(b, at);
    if (this.record) { this.placed.push({ name: m.file, matrix: this.m.clone().multiply(at).toArray() }); return true; }
    for (const p of m.parts) this.add(p.matter, p.geometry.clone().applyMatrix4(at), true);
    return true;
  }
  /**
   * Pose un vrai meuble sans le déformer : même échelle partout, au plus 12 % d'écart entre largeur et profondeur, jamais agrandi de plus de 15 %.
   * `back` : dos posé sur cette ligne (y), sinon centré sur y. Rend sa taille, ou null s'il n'est pas chargé.
   */
  real(name: Model, x: number, y: number, z: number, w = Infinity, d = Infinity, { degrees = 0, back, tilt = 0 }: { degrees?: number; back?: number; tilt?: number } = {}): { w: number; d: number; h: number } | null {
    const m = this.models?.get(name);
    if (!m) return null;
    const [kw, kd] = [w / m.size.x, d / m.size.z], k = Math.min(kw, kd, 1.15), [sx, sz] = [Math.min(kw, k * 1.12, 1.15), Math.min(kd, k * 1.12, 1.15)], size = { w: m.size.x * sx, d: m.size.z * sz, h: m.size.y * k };
    const at = new this.three.Matrix4().makeRotationY((degrees * Math.PI) / 180).multiply(new this.three.Matrix4().makeRotationX(tilt)).setPosition(x, z, back == null ? y : back + size.d / 2).scale(new this.three.Vector3(sx, k, sz));
    for (const b of BULBS[m.file] ?? []) this.light(b, at);
    if (this.record) this.placed.push({ name: m.file, matrix: this.m.clone().multiply(at).toArray() });
    else for (const p of m.parts) this.add(p.matter, p.geometry.clone().applyMatrix4(at), true);
    return size;
  }
  /** Petit objet du quotidien, à sa taille réelle, présent seulement sur le serveur d'images (render/matieres.py). `nom#partie` : un seul objet d'un lot. */
  extra(name: string, x: number, y: number, z: number, degrees = 0) {
    if (this.record) this.placed.push({ name, matrix: this.m.clone().multiply(new this.three.Matrix4().makeRotationY((degrees * Math.PI) / 180).setPosition(x, z, y)).toArray() });
    return this.record;
  }
  /** Coussin rebondi. `puff` : hauteur du bombé. */
  puff(matter: Matter, x: number, y: number, z: number, w: number, d: number, h: number, { r = 0.05, puff = 0.03, tilt = 0, spin = 0 } = {}) {
    const g = new this.three.BoxGeometry(2, 2, 2, 12, 5, 12), p = g.getAttribute("position"), half = [w / 2, h / 2, d / 2], k = Math.min(r, h / 2.02, w / 2.02, d / 2.02), seed = (x * 13.7 + y * 7.3) % 6;
    for (let i = 0; i < p.count; i++) {
      // Points resserrés vers les bords, là où le coussin s'arrondit.
      const u = [0, 1, 2].map((c) => { const v = p.getComponent(i, c); return Math.sign(v) * Math.abs(v) ** 0.55; });
      const q = u.map((v, c) => v * half[c]), core = q.map((v, c) => Math.max(-(half[c] - k), Math.min(half[c] - k, v))), out = q.map((v, c) => v - core[c]), l = Math.hypot(...out) || 1;
      const at = core.map((v, c) => v + (out[c] / l) * k), swell = (1 - u[0] ** 2) * (1 - u[2] ** 2);
      at[1] += u[1] * puff * swell + 0.0035 * Math.sin(at[0] * 23 + seed) * Math.sin(at[2] * 19 + seed * 2);
      at[0] += u[0] * puff * 0.3 * (1 - u[2] ** 2) * (1 - u[1] ** 2);
      at[2] += u[2] * puff * 0.3 * (1 - u[0] ** 2) * (1 - u[1] ** 2);
      p.setXYZ(i, at[0], at[1], at[2]);
    }
    for (const n of ["uv", "normal"]) g.deleteAttribute(n);
    const soft = mergeVertices(g, 1e-4);
    soft.computeVertexNormals();
    if (tilt) soft.rotateX(tilt);
    if (spin) soft.rotateY(spin);
    soft.translate(x, z + h / 2, y);
    this.add(matter, soft);
  }
  /** Rideau plissé, tendu le long de x : tissu fermé sur lui-même, plis plus ouverts en bas. */
  drape(matter: Matter, x0: number, x1: number, y: number, z0: number, z1: number, seed = 0) {
    const w = x1 - x0, folds = Math.max(2, Math.round(w / 0.075)), nx = folds * 8, nz = 14, t = 0.0025, pos: number[] = [], uv: number[] = [], ix: number[] = [];
    const deep = (u: number, v: number) => (0.016 + 0.014 * (1 - v)) * Math.sin(u * folds * 2 * Math.PI + 0.5 * Math.sin(u * 7 + seed) + 0.35 * Math.sin(v * 3 + u * 5 + seed)) + 0.008 * Math.sin(u * 9 + seed + v * 2) * (1 - v);
    for (const s of [1, -1]) for (let j = 0; j <= nz; j++) for (let i = 0; i <= nx; i++) {
      const [u, v] = [i / nx, j / nz];
      pos.push(x0 + u * w, z0 + v * (z1 - z0), y + deep(u, v) + s * t);
      uv.push(u * w * 1.9, v * (z1 - z0));
    }
    const row = nx + 1, back = row * (nz + 1);
    for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
      const [a, b, c, d] = [j * row + i, j * row + i + 1, (j + 1) * row + i + 1, (j + 1) * row + i];
      ix.push(a, b, c, a, c, d, back + a, back + c, back + b, back + a, back + d, back + c);
    }
    const g = new this.three.BufferGeometry();
    g.setAttribute("position", new this.three.Float32BufferAttribute(pos, 3));
    g.setAttribute("uv", new this.three.Float32BufferAttribute(uv, 2));
    g.setIndex(ix);
    g.computeVertexNormals();
    this.add(matter, g, true);
  }
  /** Bloc : centre au sol (x, y), dessous z, dimensions, arrondi. */
  box(matter: Matter, x: number, y: number, z: number, w: number, d: number, h: number, r = 0, tilt = 0, spin = 0) {
    // Serveur d'images : deux faces exactement confondues y donnent une tache noire. Chaque bloc grossit d'un rien différent.
    if (this.record) { const e = (++this.count % 9) * 0.0001; w += e; d += e; h += e; }
    const k = Math.min(r, w / 2.01, d / 2.01, h / 2.01);
    const g: T.BufferGeometry = k > 0.002 ? new RoundedBoxGeometry(w, h, d, k > 0.035 ? 2 : 1, k) : new this.three.BoxGeometry(w, h, d);
    if (tilt) g.rotateX(tilt);
    if (spin) g.rotateY(spin);
    g.translate(x, z + h / 2, y);
    this.add(matter, g);
  }
  /** Cylindre ou cône vertical, éventuellement ovale (`oval` : profondeur / largeur). */
  tube(matter: Matter, x: number, y: number, z: number, r: number, h: number, top = r, oval = 1, sides = 20) {
    const g = new this.three.CylinderGeometry(top, r, h, sides);
    g.scale(1, 1, oval);
    if (oval !== 1) g.computeVertexNormals();
    g.translate(x, z + h / 2, y);
    this.add(matter, g);
  }
  /** Cylindre couché : le long de x, ou face vers l'avant. */
  rod(matter: Matter, x: number, y: number, z: number, r: number, l: number, along: "x" | "y" = "x", sides = 10) {
    const g = new this.three.CylinderGeometry(r, r, l, sides);
    if (along === "x") g.rotateZ(Math.PI / 2);
    else g.rotateX(Math.PI / 2);
    g.translate(x, z, y);
    this.add(matter, g);
  }
  /** Volume tourné autour d'un axe vertical : suite de points [rayon, hauteur]. */
  lathe(matter: Matter, x: number, y: number, z: number, profile: [number, number][], oval = 1) {
    // Profil toujours parcouru dans le même sens : sinon le volume est retourné comme un gant.
    const turn = profile.reduce((sum, [r, h], i) => { const [r2, h2] = profile[(i + 1) % profile.length]; return sum + r * h2 - r2 * h; }, 0);
    const g = new this.three.LatheGeometry((turn < 0 ? [...profile].reverse() : profile).map(([a, b]) => new this.three.Vector2(a, b)), 28);
    g.scale(1, 1, oval);
    g.computeVertexNormals();
    g.translate(x, z, y);
    this.add(matter, g);
  }
  meshes(matters: Matters, { cast = true, fine = 0 } = {}): (T.Mesh & { userData: { matter: Matter } })[] {
    return [...this.parts].map(([k, list]) => {
      let g = mergeGeometries(list);
      // Grandes faces découpées : la lumière est calculée aux sommets.
      // Assez de passes pour finir le découpage : arrêté en route, il laisse des fentes d'un pixel entre triangles voisins.
      if (fine && !k.startsWith("model:")) g = new TessellateModifier(fine, 16).modify(g);
      list.forEach((x) => x.dispose());
      const mesh = new this.three.Mesh(g, matters.get(k));
      mesh.castShadow = cast && k !== "glass" && k !== "lamp";
      mesh.receiveShadow = k !== "glass";
      if (k === "glass") mesh.renderOrder = 1;
      return Object.assign(mesh, { userData: { matter: k } });
    });
  }
}

// ---------- Meubles ----------

interface Around { /** Mur au ras du côté gauche ou droit. */ left: boolean; right: boolean; /** Fenêtre derrière : ni miroir ni crédence. */ window: boolean; ceiling: number }

export function furnish3d(p: Pile, ceilingPile: Pile, room: Room, i: Item, around: Around) {
  const { h, z: up = 0 } = def(i.kind);
  const { w, d } = i;
  const into = i.kind === "light" ? ceilingPile : p;
  into.at(room.x + i.x, room.y + i.y, up, i.angle);
  const back = -d / 2, front = d / 2, L = -w / 2, R = w / 2;
  const legs = (m: Matter, lw: number, ld: number, lh: number, t = 0.04, cx = 0, cy = 0) => {
    for (const a of [-1, 1]) for (const b of [-1, 1]) p.box(m, cx + a * (lw / 2 - t / 2), cy + b * (ld / 2 - t / 2), 0, t, t, lh);
  };
  /** Façades sans poignée : panneaux séparés par un joint, prise de main en creux noire au-dessus de chaque rang. */
  const fronts = (m: Matter, z: number, height: number, cols: number, rows: number, grip = true, face = front) => {
    const cw = w / cols, rh = height / rows, g = grip ? 0.022 : 0.004;
    if (grip) p.box("black", 0, face - 0.016, z, w - 0.002, 0.012, height);
    for (let c = 0; c < cols; c++) for (let r = 0; r < rows; r++) p.box(m, L + (c + 0.5) * cw, face - 0.01, z + r * rh + 0.002, cw - 0.004, 0.02, rh - g, 0.002);
  };
  const chair = (x: number, y: number, turned: 1 | -1) => {
    // Une chaise n'est jamais parfaitement alignée.
    if (p.real("chaise", x, y, 0, 0.58, 0.6, { degrees: (turned === 1 ? 0 : 180) + Math.sin(x * 31 + y * 17) * 5 })) return;
    p.box("cream", x, y, 0.43, 0.42, 0.42, 0.05, 0.02);
    p.box("cream", x, y - turned * 0.19, 0.5, 0.4, 0.035, 0.34, 0.015, turned * -0.1);
    legs("oak", 0.4, 0.4, 0.43, 0.032, x, y);
  };
  const tap = (x: number, y: number, z: number, reach: number, height: number) => {
    p.tube("chrome", x, y, z, 0.013, height, 0.013, 1, 10);
    p.rod("chrome", x, y + reach / 2, z + height, 0.011, reach, "y");
    p.tube("chrome", x, y + reach, z + height - 0.025, 0.011, 0.03, 0.011, 1, 10);
  };
  const kitchen = (body: () => void, top = true) => {
    p.box("black", 0, back + (d - 0.08) / 2, 0, w, d - 0.1, 0.1);
    p.box("lacquer", 0, back + (d - 0.05) / 2, 0.1, w, d - 0.07, 0.78);
    body();
    if (top) p.box("marble", 0, 0, 0.88, w, d, 0.04, 0.003);
    if (!around.window) p.box("marble", 0, back + 0.006, 0.92, w, 0.012, 0.53);
  };
  const cushions = (m: Matter, x0: number, x1: number, y0: number, y1: number, n: number) => {
    const cw = (x1 - x0) / n;
    for (let k = 0; k < n; k++) p.puff(m, x0 + (k + 0.5) * cw, (y0 + y1) / 2, 0.29, cw - 0.012, y1 - y0, 0.16, { r: 0.045, puff: 0.022 });
  };
  /** Coussin carré posé debout, plus fin sur les bords. */
  const pad = (m: Matter, x: number, y: number, z: number, pw: number, ph: number, tilt: number, spin = 0) => p.puff(m, x, y, z + ph / 2 - 0.04, pw, ph, 0.08, { r: 0.035, puff: 0.05, tilt: Math.PI / 2 + tilt, spin });
  const seat = (m: Matter, arm: number, n: number, pillow: Matter | null) => {
    legs("walnut", w - 0.1, d - 0.1, 0.1, 0.05);
    p.box(m, 0, 0, 0.09, w - 0.02, d - 0.04, 0.22, 0.04);
    p.box(m, 0, back + 0.11, 0.2, w, 0.2, h - 0.28, 0.07);
    for (const a of [-1, 1]) p.box(m, a * (w / 2 - arm / 2), 0.01, 0.09, arm, d - 0.03, 0.5, 0.06);
    cushions(m, L + arm, R - arm, back + 0.2, front, n);
    const cw = (w - 2 * arm) / n;
    for (let k = 0; k < n; k++) p.puff(m, L + arm + (k + 0.5) * cw, back + 0.29, 0.42, cw - 0.015, 0.17, 0.38, { r: 0.07, puff: 0.02, tilt: -0.16 });
    if (pillow) for (const a of [-1, 1]) pad(pillow, a * (w / 2 - arm - 0.24), back + 0.43, 0.44, 0.42, 0.4, -0.3, a * -0.25);
  };
  const lamp = (x: number, y: number, z: number) => {
    p.tube("black", x, y, z, 0.06, 0.015);
    p.tube("black", x, y, z, 0.01, 0.2, 0.01, 1, 8);
    p.tube("lamp", x, y, z + 0.18, 0.12, 0.18, 0.085);
    p.light({ shape: "drum", x, y: z + 0.18, z: y, r: 0.121, h: 0.18, power: 5 });
  };

  /** Suspension au-dessus d'une table, câble compris. */
  const pendant = (name: Model, x: number, y: number, top: number) => {
    const m = p.models?.get(name)?.size;
    if (!m) return;
    const bottom = Math.max(top + 0.62, Math.min(top + 0.95, around.ceiling - m.y)), h = around.ceiling - bottom;
    if (h < 0.4) return;
    ceilingPile.at(room.x + i.x, room.y + i.y, 0, i.angle);
    ceilingPile.model(name, x, y, bottom, m.x, m.z, h);
  };

  switch (i.kind) {
    case "basin": case "basin2": case "handbasin": {
      const small = i.kind === "handbasin";
      p.box("oak", 0, -0.01, small ? 0.5 : 0.32, w - 0.02, d - 0.04, small ? 0.28 : 0.46, 0.006);
      if (!small) fronts("oak", 0.33, 0.44, i.kind === "basin2" ? 2 : 1, 2, true, front - 0.015);
      p.box("ceramic", 0, 0, 0.79, w, d, 0.035, 0.012);
      const r = small ? 0.13 : 0.19, oval = small ? 0.7 : 0.82;
      for (const x of i.kind === "basin2" ? [-w / 4, w / 4] : [0]) {
        p.lathe("ceramic", x, 0.035, 0.82, [[0, 0.025], [r * 0.55, 0.03], [r * 0.88, 0.075], [r * 0.96, 0.12], [r, 0.12], [r * 0.95, 0.06], [r * 0.7, 0], [0, 0]], oval);
        p.tube("chrome", x, 0.035, 0.844, 0.018, 0.004);
        tap(x, back + 0.045, 0.82, small ? 0.08 : 0.13, 0.2);
      }
      if (!small) {
        const x = w / 2 - 0.07;
        p.lathe("pot", x, back + 0.09, 0.825, [[0, 0], [0.032, 0], [0.034, 0.01], [0.034, 0.1], [0.026, 0.115], [0.012, 0.12], [0, 0.12]]);
        p.tube("black", x, back + 0.09, 0.945, 0.004, 0.04, 0.004, 1, 8);
        p.box("black", x, back + 0.105, 0.982, 0.016, 0.05, 0.01, 0.003);
        if (w >= 0.75) p.model("succulente", -w / 2 + 0.085, back + 0.09, 0.825, 0.11, 0.12);
      }
      if (!around.window) {
        p.box("black", 0, back + 0.012, 1.1, w * 0.96, 0.02, small ? 0.6 : 0.8, 0.004);
        p.box("mirror", 0, back + 0.022, 1.115, w * 0.96 - 0.03, 0.006, small ? 0.57 : 0.77);
        if (!small) p.box("lamp", 0, back + 0.05, 1.94, w * 0.6, 0.04, 0.03, 0.01);
      }
      break;
    }
    case "wc": {
      p.box("ceramic", 0, back + 0.085, 0.38, w * 0.98, 0.17, 0.42, 0.03);
      p.box("ceramic", 0, back + 0.085, 0.79, w, 0.18, 0.025, 0.01);
      p.tube("chrome", 0, back + 0.085, 0.815, 0.028, 0.008);
      p.box("ceramic", 0, back + 0.16, 0, w * 0.55, 0.3, 0.38, 0.04);
      const len = d - 0.17, cy = back + 0.17 + len / 2;
      p.lathe("ceramic", 0, cy, 0, [[0.115, 0], [0.12, 0.12], [0.165, 0.3], [w * 0.48, 0.38], [w * 0.48, 0.4], [0, 0.4]], len / (w * 0.96));
      p.tube("white", 0, cy, 0.4, w * 0.49, 0.03, w * 0.47, len / (w * 0.98), 28);
      p.box("white", w / 2 + 0.12, back + 0.03, 0.62, 0.12, 0.012, 0.1);
      p.rod("linen", w / 2 + 0.12, back + 0.085, 0.66, 0.05, 0.1, "x", 16);
      break;
    }
    case "shower": {
      p.box("ceramic", 0, 0, 0, w, d, 0.045, 0.015);
      p.tube("chrome", 0, 0, 0.044, 0.05, 0.005);
      p.tube("chrome", 0, back + 0.05, 0.95, 0.012, 1.15, 0.012, 1, 10);
      p.rod("chrome", 0, back + 0.17, 2.1, 0.011, 0.26, "y");
      p.tube("chrome", 0, back + 0.29, 2.065, 0.12, 0.015, 0.12, 1, 24);
      p.rod("chrome", 0, back + 0.05, 1.05, 0.022, 0.26);
      // Tablette et flacons.
      p.box("black", w * 0.27, back + 0.05, 1.15, 0.28, 0.09, 0.012, 0.003);
      for (const [x, m, tall] of [[-0.08, "pot", 0.17], [0, "black", 0.2], [0.08, "white", 0.15]] as const) p.lathe(m, w * 0.27 + x, back + 0.05, 1.162, [[0, 0], [0.03, 0], [0.031, tall - 0.04], [0.012, tall - 0.025], [0.012, tall], [0, tall]]);
      if (!around.left) p.box("glass", L + 0.01, 0, 0.045, 0.008, d, 1.95);
      if (!around.right) p.box("glass", R - 0.01, 0, 0.045, 0.008, d, 1.95);
      const side = around.left && !around.right ? 1 : -1;
      p.box("glass", side * (w * 0.22), front - 0.01, 0.045, w * 0.54, 0.008, 1.95);
      p.box("chrome", side * (w * 0.22), front - 0.01, 0.045, w * 0.54, 0.016, 0.018);
      p.rod("chrome", side * (w * 0.22 - w * 0.22), front + 0.02, 1.05, 0.011, 0.06, "y", 16);
      break;
    }
    case "bath": {
      const t = 0.07;
      p.box("white", 0, front - 0.02, 0, w, 0.03, h - 0.03);
      if (!around.left) p.box("white", L + 0.02, 0, 0, 0.03, d, h - 0.03);
      if (!around.right) p.box("white", R - 0.02, 0, 0, 0.03, d, h - 0.03);
      p.box("ceramic", 0, 0, 0.1, w - 0.1, d - 0.1, 0.06, 0.02);
      for (const a of [-1, 1]) {
        p.box("ceramic", 0, a * (d / 2 - t / 2), 0.12, w, t, h - 0.12, 0.025);
        p.box("ceramic", a * (w / 2 - t / 2), 0, 0.12, t, d, h - 0.12, 0.025);
        p.box("ceramic", a * (w / 2 - t - 0.05), 0, 0.12, 0.16, d - 0.16, h - 0.2, 0.05, 0, 0);
      }
      p.tube("chrome", L + 0.1, 0, h - 0.02, 0.014, 0.16, 0.014, 1, 10);
      p.rod("chrome", L + 0.17, 0, h + 0.13, 0.012, 0.15);
      p.box("linen", w * 0.2, front - 0.03, h - 0.28, 0.42, 0.09, 0.3, 0.02);
      break;
    }
    case "towel":
      for (const a of [-1, 1]) p.box("white", a * (w / 2 - 0.02), 0.02, 0, 0.03, 0.03, h);
      for (let k = 0; k < 14; k++) if (k % 5 !== 4) p.rod("white", 0, 0.02, 0.06 + (k * (h - 0.12)) / 13, 0.011, w - 0.04);
      p.box("accent", 0, 0.04, h * 0.42, w * 0.7, 0.05, 0.42, 0.015);
      break;
    case "washer":
      p.box("white", 0, -0.01, 0.01, w, d - 0.03, h - 0.01, 0.015);
      p.rod("steel", 0, front - 0.02, 0.42, 0.19, 0.035, "y", 32);
      p.rod("screen", 0, front - 0.01, 0.42, 0.155, 0.035, "y", 32);
      p.box("black", w * 0.18, front - 0.024, 0.75, 0.2, 0.008, 0.055);
      p.rod("steel", -w * 0.2, front - 0.02, 0.775, 0.028, 0.03, "y", 20);
      break;
    case "base":
      kitchen(() => fronts("lacquer", 0.1, 0.77, 1, 3));
      // Un plan de travail sur deux porte quelque chose, jamais la même chose que son voisin.
      switch (Math.round((i.x + i.y) / 0.6) % 4) {
        case 0: p.model("planche", 0.02, 0.02, 0.92, 0.42, 0.24); p.model("poires", 0, 0, 0.955, 0.15, 0.17); break;
        case 1: p.extra("vin#bordeaux", -w * 0.32, back + 0.1, 0.92, 20); p.extra("vin#alsace", -w * 0.32 + 0.1, back + 0.13, 0.92, 70); break;
        case 2: if (p.extra("bol", 0.05, 0, 0.92, 30)) for (const [x, y, t] of [[-0.02, 0.01, 0], [0.03, -0.015, 100]]) p.extra("citron", 0.05 + x, y, 0.935, t); break;
        case 3: p.model("plante-basse", w * 0.18, back + 0.17, 0.92, 0.26, 0.25);
      }
      break;
    case "dishwasher":
      kitchen(() => fronts("lacquer", 0.1, 0.77, 1, 1));
      break;
    case "sink": {
      kitchen(() => fronts("lacquer", 0.1, 0.77, 2, 1), false);
      const bw = Math.min(0.5, w - 0.12), bd = 0.38, cy = 0.03;
      p.box("marble", 0, (back + cy - bd / 2) / 2, 0.88, w, cy - bd / 2 - back, 0.04);
      p.box("marble", 0, (front + cy + bd / 2) / 2, 0.88, w, front - cy - bd / 2, 0.04);
      for (const a of [-1, 1]) {
        p.box("marble", a * (bw / 2 + (w - bw) / 4), cy, 0.88, (w - bw) / 2, bd, 0.04);
        p.box("steel", a * (bw / 2 - 0.005), cy, 0.885, 0.01, bd, 0.038);
        p.box("steel", 0, cy + a * (bd / 2 - 0.005), 0.885, bw, 0.01, 0.038);
      }
      p.box("steel", 0, cy, 0.879, bw, bd, 0.006);
      p.tube("black", 0, cy, 0.885, 0.035, 0.002);
      tap(0, back + 0.06, 0.92, 0.2, 0.3);
      p.extra("nettoyant", w / 2 - 0.06, back + 0.07, 0.92, 15);
      break;
    }
    case "hob":
      kitchen(() => {
        p.box("screen", 0, front - 0.008, 0.24, w - 0.01, 0.022, 0.5, 0.006);
        p.box("screen", 0, front - 0.008, 0.745, w - 0.01, 0.022, 0.12, 0.003);
        p.box("frame", 0, front + 0.028, 0.695, w * 0.8, 0.014, 0.014, 0.004);
        for (const a of [-0.36, 0.36]) p.box("frame", a * w, front + 0.012, 0.695, 0.012, 0.03, 0.014);
        fronts("lacquer", 0.1, 0.13, 1, 1, false);
      });
      p.box("screen", 0, 0.01, 0.92, w - 0.03, d - 0.12, 0.008, 0.003);
      for (const a of [-1, 1]) for (const b of [-1, 1]) p.tube("cut", a * w * 0.22, 0.01 + b * d * 0.2, 0.9275, a * b > 0 ? 0.1 : 0.075, 0.0015, undefined, 1, 28);
      p.extra("poele", w * 0.2, 0.04, 0.93, 20);
      break;
    case "fridge":
      // Colonne intégrée : façades en chêne du sol au plafond des meubles.
      p.box("black", 0, back + (d - 0.08) / 2, 0, w, d - 0.1, 0.1);
      p.box("oak", 0, -0.02, 0.1, w, d - 0.05, h - 0.1);
      p.box("black", 0, front - 0.02, 0.1, w - 0.004, 0.02, h - 0.1);
      p.box("oak", 0, front - 0.01, 0.102, w - 0.004, 0.02, 0.66, 0.002);
      p.box("oak", 0, front - 0.01, 0.784, w - 0.004, 0.02, h - 0.786, 0.002);
      break;
    case "upper":
      p.box("oak", 0, -0.01, 0, w, d - 0.02, h, 0.002);
      fronts("oak", 0, h, Math.max(1, Math.round(w / 0.5)), 1, false);
      break;
    case "hood":
      p.box("frame", 0, 0, 0, w, d, 0.05, 0.004);
      p.box("frame", 0, back + 0.14, 0.04, 0.26, 0.25, Math.max(0.3, around.ceiling - up - 0.05));
      break;
    case "island": {
      // Marbre en cascade sur les côtés, débord côté tabourets.
      const over = d > 0.8 ? 0.28 : 0, body = d - over, cy = back + body / 2, n = Math.max(1, Math.floor((w - 0.2) / 0.62));
      p.box("black", 0, cy, 0, w - 0.16, body - 0.12, 0.1);
      p.box("oak", 0, cy, 0.1, w - 0.082, body - 0.03, 0.78);
      p.box("marble", 0, 0, 0.88, w, d, 0.04, 0.003);
      for (const a of [-1, 1]) p.box("marble", a * (w / 2 - 0.02), 0, 0, 0.04, d - 0.001, 0.8795, 0.002);
      if (over) for (let k = 0; k < n; k++) p.real("tabouret", L + 0.1 + ((k + 0.5) * (w - 0.2)) / n, front + 0.1, 0, 0.6, 0.6, { degrees: 180 + Math.sin(k * 5 + w) * 9 });
      for (const x of w > 1.5 ? [-w * 0.25, w * 0.25] : [0]) pendant("suspension-dome", x, 0, 0.92);
      if (!p.model("coupe", w * 0.2, 0, 0.92, 0.31, 0.31)) p.lathe("ceramic", w * 0.2, 0, 0.92, [[0, 0.01], [0.09, 0.015], [0.15, 0.07], [0.155, 0.07], [0.07, 0], [0, 0]]);
      break;
    }
    case "sofa": {
      const wide = w > 1.9, s = p.real(wide ? "canape-3" : "canape-2", 0, 0, 0, w, d, { back });
      if (!s) { seat("sofa", 0.17, wide ? 3 : 2, "accent"); break; }
      const { k, top, from } = p.seat(wide ? "canape-3" : "canape-2", s.h), y = back + from;
      p.real("coussin-sable", -s.w / 2 + 0.36 * k, y, top, 0.46, 0.18, { degrees: 14, tilt: -0.3 });
      p.real("coussin-blanc", s.w / 2 - 0.4 * k, y + 0.01, top, 0.47, 0.12, { degrees: -10, tilt: -0.34 });
      break;
    }
    case "armchair": if (!p.real(room.name.length % 2 ? "lounge" : "fauteuil", 0, 0, 0, w, d)) seat("accent", 0.14, 1, null); break;
    case "sideboard": {
      const s = p.real("buffet", 0, 0, 0, w, d, { back });
      if (!s) { p.box("walnut", 0, 0, 0.12, w, d, h - 0.12, 0.004); legs("walnut", w - 0.1, d - 0.08, 0.12); }
      p.real("vases", -w * 0.3, 0, s?.h ?? h);
      p.real("lampe-chevet", w * 0.32, 0, s?.h ?? h);
      p.box("book2", w * 0.05, 0.02, s?.h ?? h, 0.28, 0.2, 0.028, 0.002, 0, 0.08);
      p.box("book3", w * 0.05, 0.02, (s?.h ?? h) + 0.028, 0.23, 0.17, 0.022, 0.002, 0, -0.06);
      break;
    }
    case "floorlamp":
      if (!p.real("lampadaire", 0, 0, 0)) { p.tube("steel", 0, 0, 0, 0.14, 0.02); p.tube("steel", 0, 0, 0, 0.01, h - 0.2); p.tube("lamp", 0, 0, h - 0.25, 0.17, 0.2, 0.12); p.light({ shape: "drum", x: 0, y: h - 0.25, z: 0, r: 0.171, h: 0.2, power: 9 }); }
      break;
    case "corner": {
      const real = p.real("canape-angle", 0, 0, 0, w, d, { back });
      if (real) {
        const { top, from } = p.seat("canape-angle", real.h);
        for (const [name, x, turned] of [["coussin-sable", -0.37, 12], ["coussin-blanc", 0.31, -8]] as const) p.real(name, x * real.w, back + from, top, 0.46, 0.18, { degrees: turned, tilt: -0.3 });
        break;
      }
      const s = 0.92, a = 0.17;
      legs("walnut", w - 0.1, s - 0.1, 0.1, 0.05, 0, back + s / 2);
      p.box("sofa", 0, back + s / 2, 0.09, w - 0.02, s - 0.04, 0.22, 0.04);
      p.box("sofa", R - s / 2, 0, 0.09, s - 0.02, d - 0.04, 0.22, 0.04);
      p.box("sofa", 0, back + 0.11, 0.2, w, 0.2, h - 0.28, 0.07);
      p.box("sofa", R - 0.11, 0, 0.2, 0.2, d, h - 0.28, 0.07);
      p.box("sofa", L + a / 2, back + s / 2, 0.09, a, s - 0.03, 0.5, 0.06);
      cushions("sofa", L + a, R - s, back + 0.2, back + s, 2);
      cushions("sofa", R - s, R - 0.2, back + 0.2, front, 1);
      const cw = (w - s - a) / 2;
      for (let k = 0; k < 2; k++) p.puff("sofa", L + a + (k + 0.5) * cw, back + 0.29, 0.42, cw - 0.015, 0.17, 0.38, { r: 0.07, puff: 0.02, tilt: -0.16 });
      for (const x of [L + a + 0.24, R - 0.5]) pad("accent", x, back + 0.42, 0.44, 0.42, 0.4, -0.3);
      break;
    }
    case "coffee": {
      const s = p.real("table-basse", 0, 0, 0, w, d), z = s?.h ?? h;
      if (!s) {
        p.box("oak", 0, 0, h - 0.045, w, d, 0.045, 0.015);
        legs("black", w - 0.08, d - 0.08, h - 0.04, 0.03);
      }
      p.box("book3", -w * 0.16, -0.01, z, 0.27, 0.2, 0.024, 0.002, 0, 0.2);
      p.box("book2", -w * 0.16, -0.01, z + 0.024, 0.22, 0.16, 0.018, 0.002, 0, -0.1);
      const tray = p.real("plateau", w * 0.2, 0, z, 0.44, 0.38), on = z + (tray ? 0.012 : 0);
      if (tray) for (const [x, y, r, tall] of [[0.09, 0.05, 0.034, 0.1], [0.1, -0.06, 0.028, 0.07]]) {
        p.tube("cream", w * 0.2 + x, y, on, r, tall, r, 1, 24);
        p.tube("black", w * 0.2 + x, y, on + tall, 0.0015, 0.012, 0.0015, 1, 6);
      }
      if (!p.model("succulente", w * 0.18 - (tray ? 0.05 : 0), -0.02, on, 0.13, 0.14)) p.lathe("ceramic", w * 0.18, -0.03, z, [[0.04, 0], [0.065, 0.06], [0.045, 0.15], [0.03, 0.18], [0.035, 0.2], [0, 0.17]]);
      break;
    }
    case "tv": {
      const unit = p.models?.get("meuble-tv"), n = unit ? Math.max(1, Math.round(w / unit.size.x)) : 0, th = unit && unit.file !== "meuble-tv" ? unit.size.y * Math.min(1, w / n / unit.size.x) : 0.45;
      for (let k = 0; k < n; k++) p.model("meuble-tv", L + ((k + 0.5) * w) / n, 0, 0, w / n - (n > 1 ? 0.004 : 0), Math.min(d, 0.42), th);
      if (!n) {
        legs("black", w - 0.1, d - 0.08, 0.12, 0.03);
        p.box("oak", 0, -0.005, 0.12, w, d - 0.02, 0.33, 0.006);
        fronts("oak", 0.13, 0.31, 3, 1, false, front - 0.005);
      }
      p.real("vases", w * 0.4, 0.04, th, 0.31, 0.12, { degrees: 15 });
      p.box("black", 0, back + 0.12, th, 0.4, 0.2, 0.012, 0.004);
      p.box("black", 0, back + 0.09, th + 0.01, 0.06, 0.03, 0.12);
      p.box("black", 0, back + 0.11, th + 0.08, Math.min(1.35, w * 0.8), 0.035, 0.76, 0.006);
      p.box("screen", 0, back + 0.13, th + 0.09, Math.min(1.35, w * 0.8) - 0.02, 0.002, 0.74);
      p.box("book3", -w * 0.41, 0.03, th, 0.2, 0.26, 0.03, 0.002, 0, 0.1);
      p.box("book1", -w * 0.41, 0.03, th + 0.03, 0.17, 0.22, 0.022, 0.002, 0, -0.08);
      break;
    }
    case "table6": case "table4": {
      const t = d - 0.85, n = i.kind === "table6" ? 3 : 2, real = p.models?.get("table-repas");
      // Plateau à la taille dessinée : une table se vend dans toutes les longueurs.
      if (real) p.model("table-repas", 0, 0, 0, w, t, 0.75);
      else {
        p.box("oak", 0, 0, 0.71, w, t, 0.04, 0.012);
        legs("oak", w - 0.1, t - 0.1, 0.71, 0.06);
      }
      for (let k = 0; k < n; k++) for (const s of [1, -1] as const) chair(L + (w * (k + 0.5)) / n, -s * (d / 2 - 0.27), s);
      pendant("suspension", 0, 0, 0.75);
      // Table mise : set, assiettes, serviette et verre à chaque place.
      if (t >= 0.8) for (let k = 0; k < n; k++) for (const s of [1, -1]) {
        const x = L + (w * (k + 0.5)) / n, y = s * (t / 2 - 0.19);
        p.tube("linen", x, y, 0.75, 0.175, 0.003, 0.175, 1, 40);
        p.lathe("ceramic", x, y, 0.753, [[0, 0], [0.08, 0], [0.132, 0.014], [0.134, 0.017], [0.08, 0.006], [0, 0.006]]);
        p.lathe("ceramic", x, y, 0.76, [[0, 0], [0.055, 0], [0.095, 0.012], [0.096, 0.015], [0.055, 0.005], [0, 0.005]]);
        p.box("accent", x, y, 0.767, 0.07, 0.13, 0.007, 0.003, 0, s * 0.12);
        p.lathe("glass", x + s * 0.17, y - s * 0.1, 0.75, [[0, 0], [0.03, 0], [0.036, 0.1], [0.034, 0.1], [0.028, 0.006], [0, 0.006]]);
      }
      if (p.model("coupe", -0.16, 0, 0.75, 0.27, 0.27) && p.real("vase-gres", 0.2, 0.01, 0.75, 0.16, 0.16)) break;
      p.lathe("ceramic", 0, 0, 0.75, [[0, 0.012], [0.08, 0.015], [0.15, 0.06], [0.155, 0.06], [0.07, 0], [0, 0]]);
      for (const [x, y] of [[-0.04, 0.02], [0.05, 0.03], [0, -0.05]]) p.lathe("art1", x, y, 0.765, [[0, 0], [0.03, 0.01], [0.038, 0.035], [0.028, 0.062], [0, 0.068]]);
      break;
    }
    case "shelf": case "rack": {
      const m: Matter = i.kind === "shelf" ? "oak" : "steel", n = i.kind === "shelf" ? 6 : 5, t = i.kind === "shelf" ? 0.022 : 0.015;
      if (i.kind === "shelf") {
        for (const a of [-1, 1]) p.box(m, a * (w / 2 - t / 2), 0, 0, t, d, h);
        p.box("white", 0, back + 0.005, 0.04, w - 0.02, 0.008, h - 0.05);
      } else legs(m, w, d, h, 0.03);
      const rnd = random(Math.round(w * 100) + 31), books: Matter[] = ["book1", "book2", "book3", "linen"], step = (h - 0.06) / (n - 1);
      for (let k = 0; k < n; k++) {
        const z = 0.04 + k * step;
        p.box(m, 0, 0, z, w - 2 * t, d, t);
        if (k === n - 1) break;
        if (i.kind === "rack") {
          for (let x = L + 0.06; x < R - 0.3; x += 0.34) if (rnd() > 0.25) p.box(rnd() > 0.5 ? "pot" : "book2", x + 0.15, 0, z + t, 0.29, d * 0.8, step * (0.45 + rnd() * 0.3), 0.006);
        } else for (let x = L + 0.05; x < R - 0.08;) {
          if (rnd() > 0.88) { if (step > 0.3 && x < R - 0.2) p.model((["vase", "succulente", "vase-gres", "succulente"] as const)[Math.floor(rnd() * 4)], x + 0.08, 0, z + t, 0.13, 0.14); x += 0.16; continue; }
          const bw = 0.02 + rnd() * 0.025;
          p.box(books[Math.floor(rnd() * 4)], x + bw / 2, back + 0.13, z + t, bw - 0.002, 0.17 + rnd() * 0.05, step * (0.55 + rnd() * 0.25));
          x += bw;
        }
      }
      break;
    }
    case "rug":
      // Le serveur d'images y ajoute de vraies fibres.
      p.box("rug", 0, 0, 0.001, w, d, 0.01, 0.003);
      break;
    case "bed": case "bed1": {
      if (i.kind === "bed1" && p.model("lit-90", 0, 0, 0, w, d, h)) break;
      const real = i.kind === "bed" && p.real("lit-160", 0, 0, 0, w, d + 0.1, { back });
      if (real) {
        // Coussins devant les oreillers et plaid au pied du lit.
        const { k, top, from } = p.seat("lit-160", real.h);
        p.real("linge-160", 0, 0, 0, w, d + 0.1, { back });
        for (const a of [-1, 1]) p.real("coussin-sable", a * 0.36 * k, back + from, top - 0.01, 0.46, 0.18, { degrees: a * -6, tilt: -0.42 });
        p.real("coussin-blanc", 0, back + from + 0.14 * k, top - 0.01, 0.47, 0.12, { tilt: -0.5 });
        break;
      }
      const n = i.kind === "bed" ? 2 : 1, body = d - 0.1;
      p.box("sofa", 0, back + 0.045, 0.1, w, 0.09, h - 0.1, 0.03);
      p.box("oak", 0, 0.05, 0.1, w, body, 0.18, 0.02);
      legs("black", w - 0.1, d - 0.2, 0.12, 0.05);
      p.puff("linen", 0, 0.045, 0.26, w - 0.06, body - 0.04, 0.24, { r: 0.05, puff: 0.01 });
      const from = back + 0.72, to = front - 0.01;
      p.puff("duvet", 0, (from + to) / 2, 0.25, w + 0.03, to - from, 0.29, { r: 0.07, puff: 0.035 });
      p.puff("linen", 0, from + 0.05, 0.29, w + 0.04, 0.28, 0.285, { r: 0.05, puff: 0.02 });
      p.puff("accent", 0, to - 0.34, 0.26, w + 0.05, 0.42, 0.31, { r: 0.05, puff: 0.035 });
      const pw = (w - 0.16) / n;
      for (let k = 0; k < n; k++) {
        p.puff("linen", L + 0.08 + (k + 0.5) * pw, back + 0.34, 0.5, pw - 0.06, 0.44, 0.1, { r: 0.045, puff: 0.05, tilt: 0.22 });
        pad("accent", L + 0.08 + (k + 0.5) * pw, back + 0.5, 0.56, pw * 0.6, 0.36, -0.5);
      }
      break;
    }
    case "bedside": {
      const real = p.real("chevet", 0, 0, 0, w, d, { back }), top = real?.h ?? h;
      if (!real) {
        legs("oak", w - 0.04, d - 0.04, 0.16, 0.03);
        p.box("oak", 0, -0.005, 0.15, w, d - 0.02, h - 0.15, 0.008);
        fronts("lacquer", 0.17, h - 0.2, 1, 2, true, front - 0.005);
      }
      if (!p.real("lampe-chevet", 0, -0.02, top)) lamp(0, -0.02, top);
      p.box("book2", w * 0.24, 0.07, top, 0.13, 0.19, 0.02, 0.002, 0, 0.15);
      p.extra("reveil", -w * 0.28, 0.08, top, 12);
      break;
    }
    case "wardrobe": {
      // Grande façade lisse, une porte sur trois en chêne.
      p.box("lacquer", 0, -0.02, 0, w, d - 0.05, h, 0.003);
      p.box("black", 0, front - 0.026, 0.05, w - 0.004, 0.012, h - 0.055);
      const n = Math.max(2, Math.round(w / 0.55));
      for (let k = 0; k < n; k++) p.box(k % 3 === 1 ? "oak" : "lacquer", L + ((k + 0.5) * w) / n, front - 0.012, 0.05, w / n - (k % 2 ? 0.004 : 0.02), 0.022, h - 0.055, 0.002);
      break;
    }
    case "dresser": case "shoes": {
      const real = i.kind === "dresser" && p.real(w > 1.25 ? "commode" : "commode-haute", 0, 0, 0, w, d, { back }), top = real ? real.h : h;
      if (!real) {
        p.box("black", 0, back + (d - 0.06) / 2, 0, w - 0.06, d - 0.08, 0.08);
        p.box("oak", 0, -0.005, 0.08, w, d - 0.02, h - 0.08, 0.003);
        fronts("lacquer", 0.1, h - 0.13, i.kind === "dresser" ? 2 : 1, i.kind === "dresser" ? 3 : 2, true, front - 0.005);
      }
      if (i.kind === "shoes" && p.model("coupe", -w * 0.24, 0, top, 0.24, 0.24)) { p.real("vase-gres", w * 0.28, 0, top, 0.18, 0.18); break; }
      if (!p.real("vase-gres", w * 0.28, 0, top, 0.18, 0.18)) p.lathe("pot", w * 0.28, 0, top, [[0.05, 0], [0.07, 0.07], [0.045, 0.16], [0.03, 0.2], [0.036, 0.22], [0, 0.18]]);
      p.box("book3", -w * 0.22, 0, top, 0.24, 0.17, 0.028, 0.002, 0, 0.15);
      p.box("book2", -w * 0.22, 0, top + 0.028, 0.19, 0.14, 0.018, 0.002, 0, -0.05);
      break;
    }
    case "desk": {
      const t = Math.min(0.6, d), cy = back + t / 2;
      if (p.models?.get("bureau")) { const m = p.models.get("bureau")!; p.model("bureau", 0, cy, 0, w, t, (h * m.size.y) / (TOP[m.file] ?? m.size.y)); }
      else {
        p.box("oak", 0, cy, h - 0.03, w, t, 0.03, 0.006);
        legs("black", w - 0.04, t - 0.06, h - 0.03, 0.035, 0, cy);
      }
      p.box("black", 0, back + 0.14, h, 0.22, 0.16, 0.01, 0.003);
      p.box("black", 0, back + 0.1, h, 0.04, 0.02, 0.2);
      p.box("black", 0, back + 0.12, h + 0.12, 0.6, 0.025, 0.36, 0.005);
      p.box("screen", 0, back + 0.134, h + 0.13, 0.585, 0.002, 0.34);
      p.box("white", 0, back + 0.4, h, 0.42, 0.13, 0.014, 0.004);
      p.model("plante-basse", w / 2 - 0.17, back + 0.17, h, 0.28, 0.27);
      if (!p.real("lampe-bureau", -w / 2 + 0.2, back + 0.27, h, Infinity, Infinity, { degrees: 60 })) lamp(-w / 2 + 0.16, back + 0.18, h);
      p.box("book3", w * 0.24, back + 0.42, h, 0.15, 0.21, 0.012, 0.003, 0, 0.2);
      p.extra("crayons#pencilcup", w / 2 - 0.42, back + 0.13, h);
      const y = front - 0.26;
      if (p.real("chaise-bureau", 0.04, y - 0.05, 0, 0.73, 0.75, { degrees: 172 })) break;
      p.tube("black", 0, y, 0.05, 0.025, 0.38, 0.025, 1, 10);
      for (const s of [0, 1, 2]) p.box("black", 0, y, 0.03, 0.5, 0.04, 0.03, 0.01, 0, (s * Math.PI) / 3);
      for (const s of [0, 1, 2, 3, 4, 5]) p.rod("black", 0.24 * Math.sin((s * Math.PI) / 3 + Math.PI / 2), y + 0.24 * Math.cos((s * Math.PI) / 3 + Math.PI / 2), 0.025, 0.025, 0.03, "x", 12);
      p.puff("sofa", 0, y, 0.42, 0.48, 0.46, 0.085, { r: 0.04, puff: 0.018 });
      p.box("black", 0, y + 0.235, 0.44, 0.05, 0.02, 0.3, 0.006, 0.08);
      p.puff("sofa", 0, y + 0.225, 0.58, 0.43, 0.065, 0.42, { r: 0.03, puff: 0.012, tilt: 0.1 });
      break;
    }
    case "radiator": {
      // Radiateur à colonnes en acier.
      const n = Math.max(3, Math.round(w / 0.046));
      for (let k = 0; k < n; k++) for (const y of [-0.022, 0.022]) p.tube("white", L + ((k + 0.5) * w) / n, y, 0.03, 0.0125, h - 0.06, 0.0125, 1, 10);
      for (const z of [0.03, h - 0.03]) p.rod("white", 0, 0, z, 0.02, w, "x", 14);
      p.tube("chrome", R + 0.03, 0, 0.04, 0.02, 0.09);
      p.tube("white", R + 0.03, 0, -up, 0.008, up + 0.05, 0.008, 1, 8);
      break;
    }
    case "socket":
      p.box("white", 0, 0, 0, w, d * 0.6, h, 0.004);
      p.rod("cut", 0, d * 0.2, h / 2, 0.019, 0.006, "y", 20);
      break;
    case "switch":
      p.box("white", 0, 0, 0, w, d * 0.6, h, 0.004);
      p.box("ceramic", 0, d * 0.3, h * 0.2, w * 0.6, 0.006, h * 0.6, 0.002);
      break;
    case "light":
      into.tube("white", 0, 0, around.ceiling - 0.03, w / 2, 0.03, w / 2, 1, 32);
      into.tube("lamp", 0, 0, around.ceiling - 0.075, w / 2 - 0.025, 0.045, w / 2 - 0.01, 1, 32);
      into.light({ shape: "disc", x: 0, y: around.ceiling - 0.078, z: 0, r: w / 2 - 0.02, h: 0, power: 12 });
      break;
    case "spot":
      into.tube("white", 0, 0, around.ceiling - 0.006, w / 2, 0.006, w / 2, 1, 28);
      into.tube("lamp", 0, 0, around.ceiling - 0.0075, w / 2 - 0.014, 0.004, w / 2 - 0.014, 1, 24);
      into.light({ shape: "disc", x: 0, y: around.ceiling - 0.009, z: 0, r: w / 2 - 0.013, h: 0, power: 2.5 });
      break;
    case "mirror": {
      const r = Math.min(w, h) / 2;
      // Le verre du modèle est une photo : un vrai miroir est posé devant.
      if (p.real("miroir", 0, 0, 0, w, 0.08, { back })) p.rod("mirror", 0, back + 0.075, r, r * 0.62, 0.004, "y", 48);
      else { p.rod("frame", 0, back + 0.012, r, r, 0.02, "y", 64); p.rod("mirror", 0, back + 0.024, r, r - 0.012, 0.004, "y", 64); }
      break;
    }
    case "basket": {
      const m = p.models?.get("paniers")?.size;
      if (!m || !p.real("paniers", 0, 0, 0, ...(m.z > m.x ? [d, w] : [w, d]) as [number, number], { degrees: m.z > m.x ? 90 : 0 })) p.lathe("pot", 0, 0, 0, [[0, 0], [d * 0.4, 0], [d * 0.48, h], [d * 0.45, h], [d * 0.38, 0.02], [0, 0.02]]);
      break;
    }
    case "pouf": if (!p.real("pouf", 0, 0, 0, w, d)) p.puff("accent", 0, 0, 0, w, d, h, { r: 0.08, puff: 0.03 }); break;
    case "clock":
      if (p.real("horloge-metal", 0, 0, 0, w, 0.05, { back })) break;
      p.rod("black", 0, back + 0.012, h / 2, w / 2, 0.02, "y", 48);
      p.rod("white", 0, back + 0.023, h / 2, w / 2 - 0.02, 0.003, "y", 48);
      break;
    case "heater":
      p.lathe("white", 0, 0, 0, [[0, 0], [w / 2 - 0.05, 0], [w / 2, 0.05], [w / 2, h - 0.05], [w / 2 - 0.05, h], [0, h]]);
      for (const a of [-0.08, 0.08]) p.tube("steel", a, 0, -0.35, 0.011, 0.36, 0.011, 1, 8);
      p.rod("cut", 0, front - 0.005, 0.3, 0.035, 0.02, "y", 20);
      break;
    case "panel":
      p.box("white", 0, 0, 0, w, d, h, 0.012);
      p.box("glass", 0, front + 0.002, 0.06, w - 0.06, 0.006, h - 0.12);
      for (let r = 0; r < 3; r++) p.box("black", 0, front, 0.13 + r * 0.19, w - 0.1, 0.004, 0.07);
      break;
    case "plant": {
      if (p.model("plante", 0, 0, 0, w, d, h)) break;
      p.lathe("pot", 0, 0, 0, [[0, 0], [w * 0.27, 0], [w * 0.36, 0.32], [w * 0.32, 0.32], [0, 0.29]]);
      const rnd = random(97);
      for (let k = 0; k < 30; k++) {
        const len = 0.42 + rnd() * 0.5, lean = 0.12 + (k / 30) * 0.75 + rnd() * 0.12;
        const g = new p.three.PlaneGeometry(0.11, len, 2, 6), q = g.getAttribute("position");
        for (let v = 0; v < q.count; v++) {
          const t = q.getY(v) / len + 0.5;
          q.setXYZ(v, q.getX(v) * Math.sin(Math.PI * Math.min(0.97, 0.06 + t * 0.94)), t * len, Math.abs(q.getX(v)) * 0.35 + t * t * len * 0.35);
        }
        g.computeVertexNormals();
        g.rotateX(lean);
        g.rotateY(k * 2.4);
        g.translate(0, 0.3 + (1 - k / 30) * 0.18, 0);
        // Les feuilles restent dans l'emprise dessinée sur le plan.
        g.scale(Math.min(1, w / 0.75), 1, Math.min(1, w / 0.75));
        p.add("leaf", g);
      }
      break;
    }
    case "art":
      {
        // Un petit format se répète en série sur toute la largeur du cadre.
        const name = w >= h ? "tableau-large" : "tableau", m = p.models?.get(name), n = m ? Math.max(1, Math.floor((w + 0.12) / (m.size.x + 0.12))) : 0;
        for (let k = 0; k < n; k++) p.real(k % 2 ? "tableau" : name, (k - (n - 1) / 2) * (w / n), 0, 0, n > 1 ? w / n - 0.06 : w * 1.05, 0.05, { back });
        if (n) break;
      }
      p.box("black", 0, 0, 0, w, 0.025, h, 0.003);
      p.box("linen", 0, 0.012, 0.02, w - 0.04, 0.006, h - 0.04);
      p.box("art2", -w * 0.12, 0.016, h * 0.18, w * 0.42, 0.003, h * 0.36);
      p.box("art1", w * 0.14, 0.018, h * 0.36, w * 0.34, 0.003, h * 0.42);
      p.rod("book3", -w * 0.16, 0.018, h * 0.68, h * 0.13, 0.004, "y", 28);
      break;
    case "car": {
      const side = (pts: [number, number][], width: number, bevel: number) => {
        const s = new p.three.Shape();
        pts.forEach(([a, b], k) => (k ? s.lineTo(a * d, b) : s.moveTo(a * d, b)));
        const g = new p.three.ExtrudeGeometry(s, { depth: width - 2 * bevel, bevelEnabled: true, bevelSize: bevel, bevelThickness: bevel, bevelSegments: 3 });
        g.rotateY(Math.PI / 2);
        g.scale(1, 1, -1);
        g.translate(-width / 2 + bevel, 0, 0);
        const ix = g.getAttribute("position");
        // Le retournement inverse les faces : on rétablit leur sens.
        const a = ix.array as Float32Array;
        for (let k = 0; k < a.length; k += 9) for (let c = 0; c < 3; c++) [a[k + 3 + c], a[k + 6 + c]] = [a[k + 6 + c], a[k + 3 + c]];
        g.computeVertexNormals();
        return g;
      };
      // Capot côté dos, comme sur le plan.
      p.add("car", side([[-0.47, 0.32], [-0.46, 0.68], [-0.25, 0.86], [0.46, 0.9], [0.47, 0.34], [0.42, 0.24], [-0.42, 0.24]], w * 0.96, 0.06));
      p.add("screen", side([[-0.2, 0.88], [-0.07, 1.32], [0.3, 1.36], [0.42, 0.92]], w * 0.82, 0.05));
      p.box("car", 0, d * 0.115, 1.36, w * 0.72, d * 0.33, 0.06, 0.028);
      for (const a of [-1, 1]) {
        for (const b of [-0.3, 0.29]) {
          p.rod("black", a * (w / 2 - 0.12), b * d, 0.32, 0.32, 0.22, "x", 28);
          p.rod("steel", a * (w / 2 - 0.035), b * d, 0.32, 0.19, 0.06, "x", 20);
        }
        p.box("lamp", a * w * 0.33, back + 0.07, 0.6, 0.34, 0.08, 0.1, 0.02);
        p.box("book1", a * w * 0.35, front - 0.09, 0.68, 0.28, 0.08, 0.12, 0.02);
        p.box("car", a * (w / 2 - 0.02), -0.13 * d, 0.92, 0.16, 0.1, 0.12, 0.03);
      }
      break;
    }
  }
}
