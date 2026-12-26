import type * as T from "three";
import { GroundedSkybox } from "three/examples/jsm/objects/GroundedSkybox.js";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import { assemble, type Panel } from "./house-model";
import { Matters, type Matter, type Pile } from "./furniture-3d";
import { bulbShape } from "./bulbs-3d";
import type { Bulb } from "./styles-3d";
import { Daylight, type Echo, type Look } from "./daylight-3d";
import { backdrop, type View3D } from "./three-view";
import { NETWORKS, bounds, routeNetwork, type DrawingData, type Room } from "@/lib/drawing";
import { def, doorSwings, footprint, roomGaps } from "@/lib/furniture";

/** Heure de la vue. `changed` est posé par la vue : à appeler après avoir changé `evening`. */
export interface Hour { evening: boolean; changed?: () => void }

/** Maison meublée d'un plan : vue d'ensemble sans plafond, et visite à pied. Tout est fixe, les ombres ne sont calculées qu'une fois. */
export async function buildHouse(v: View3D, d: DrawingData, startRoom: () => string | null, hour: Hour = { evening: false }) {
  const { THREE, scene, renderer } = v;
  const matters = new Matters(THREE, Math.min(8, renderer.capabilities.getMaxAnisotropy()), () => { if (!v.closed()) v.draw(); }, d.style);
  await matters.load(d.items.map((i) => i.kind));
  const phone = matchMedia("(pointer: coarse)").matches;
  const light = new Daylight(THREE, phone ? 5 : 9, phone ? 40 : 128, phone ? 3e6 : 20e6);
  const { own, all, outside, onFoot, mask, slab, cover, panels, solid, dark } = assemble(THREE, d, matters.models);
  const house = new THREE.Group(), out = new THREE.Group(), foot = new THREE.Group();
  const lay = ({ matter, corners, uv, ao, room, roof, shade }: Panel) => {
    const paint = matter.startsWith("paint:") ? matter.slice(6) : null;
    let m: T.Material = paint != null || matter === "faience" ? wallOf(matter) : matters.get(matter as Matter);
    if (shade) m = Object.assign(m.clone(), { aoMap: grey(shade.w, shade.h, shade.at), aoMapIntensity: 1 });
    const g = new THREE.BufferGeometry().setFromPoints(corners.map(([x, y, z]) => new THREE.Vector3(x, z, y)));
    g.setIndex([0, 1, 2, 0, 2, 3]);
    g.setAttribute("uv", new THREE.Float32BufferAttribute(uv.flat(), 2));
    g.setAttribute("uv1", new THREE.Float32BufferAttribute(ao.flat(), 2));
    g.computeVertexNormals();
    const mesh = new THREE.Mesh(g, m);
    mesh.receiveShadow = true;
    (roof ? foot : house).add(mesh);
    light.panel(mesh, corners.map(([x, y, z]) => [x, z, y]), paint != null ? new THREE.Color(paint) : matters.tint(matter as Matter), room, roof);
  };
  const grey = (w: number, h: number, at: (u: number, v: number) => number) => {
    const px = new Uint8Array(w * h * 4);
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) px.fill(Math.round(255 * at((i + 0.5) / w, (j + 0.5) / h)), (j * w + i) * 4, (j * w + i) * 4 + 4);
    const t = matters.keep(new THREE.DataTexture(px, w, h));
    t.minFilter = t.magFilter = THREE.LinearFilter;
    t.channel = 1;
    t.needsUpdate = true;
    return t;
  };
  // Assombrissement doux des angles : c'est ce qui donne du volume à une pièce.
  const wallShade = grey(64, 64, (x, z) => 1 - 0.32 * Math.exp(-Math.min(x, 1 - x) * 18) - 0.26 * Math.exp(-z * 12) - 0.24 * Math.exp(-(1 - z) * 10));
  const wallMatter = new Map<string, T.MeshStandardMaterial>();
  const wallOf = (k: string) => {
    const old = wallMatter.get(k);
    if (old) return old;
    const m = k === "faience" ? matters.get("faience").clone() : new THREE.MeshStandardMaterial({ color: k.slice(6), roughness: 0.92, normalMap: matters.photo("mur-relief", 3), normalScale: new THREE.Vector2(0.5, 0.5) });
    m.aoMap = wallShade;
    wallMatter.set(k, m);
    return m;
  };
  panels.forEach(lay);
  // Dessous des sols : noir, sinon la lumière du jour remonte sous les meubles.
  dark.forEach((c) => light.dark(c));

  // Réseaux au-dessus des murs pour rester visibles.
  d.networks.forEach((n, i) => {
    const m = new THREE.MeshStandardMaterial({ color: NETWORKS[n.kind].color }), z = d.height + 0.05 + i * 0.05;
    for (const s of routeNetwork(d, n)?.segments ?? []) {
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(Math.abs(s.x1 - s.x0) + 0.05, 0.05, Math.abs(s.y1 - s.y0) + 0.05), m);
      mesh.position.set((s.x0 + s.x1) / 2, z + 0.025, (s.y0 + s.y1) / 2);
      out.add(mesh);
    }
  });
  const add = (g: T.Group, p: Pile, room?: string, roof = false) => {
    for (const mesh of p.meshes(matters, room == null ? {} : { fine: phone ? 0.6 : 0.35 })) {
      g.add(mesh);
      const k = mesh.userData.matter;
      // Un tapis n'arrête pas la lumière : sinon il laisse un halo sombre au sol.
      if (room != null && k !== "glass" && k !== "lamp") light.solid(mesh, matters.tint(k), room, { stops: k !== "rug" && !/^model:(lamp|suspension)/.test(k), roof, grid: k.startsWith("model:") ? 0.06 : /^(sofa|duvet|accent|cream|linen|curtain)$/.test(k) ? 0.035 : 0.015 });
    }
  };
  add(house, all, "");
  for (const [id, p] of own) add(house, p, id);
  add(out, outside);
  house.add(out);
  scene.add(house);

  const b = bounds(d), mid = new THREE.Vector3((b.x0 + b.x1) / 2, 0, (b.y0 + b.y1) / 2), reach = Math.hypot(b.x1 - b.x0, b.y1 - b.y0, d.height) / 2 + 0.5;
  // Vue d'ensemble : un sol invisible qui ne garde que l'ombre de la maison.
  const shadow = new THREE.Mesh(new THREE.PlaneGeometry(reach * 8, reach * 8).rotateX(-Math.PI / 2), new THREE.ShadowMaterial({ opacity: 0.16 }));
  shadow.position.set(mid.x, -0.052, mid.z);
  shadow.receiveShadow = true;
  add(foot, onFoot, "", true);
  add(foot, cover, "", true);
  // Vrai jardin photographié tout autour, posé au sol.
  const garden = new GroundedSkybox(matters.photo(phone ? "jardin-2k" : "jardin", 1, true), 2.6, 70);
  garden.position.set(mid.x, 2.6 - 0.07, mid.z);
  garden.rotation.y = -0.7;
  foot.add(garden);
  // Ces volumes ne sont pas dessinés : ils ne font que de l'ombre.
  const unseen = new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false, side: THREE.DoubleSide });
  for (const [g, p] of [[house, mask], [foot, slab]] as const) for (const m of p.meshes(matters)) { m.material = unseen; m.receiveShadow = false; g.add(m); }
  foot.visible = false;
  scene.add(foot);
  // Ampoules et abat-jour allumés, visibles le soir seulement.
  const lit = new THREE.MeshBasicMaterial(), night = [new THREE.Group(), new THREE.Group()], bulbs: Bulb[] = [...[...own.values()].flatMap((p) => p.bulbs), ...onFoot.bulbs];
  for (const [g, list] of [[night[0], [...own.values()].flatMap((p) => p.bulbs)], [night[1], onFoot.bulbs]] as const) for (const b of list) g.add(new THREE.Mesh(bulbShape(THREE, b), lit));
  house.add(night[0]);
  foot.add(night[1]);

  // Lumière du jour : soleil avec ombres, ciel, reflets doux d'une pièce claire.
  renderer.toneMapping = THREE.NeutralToneMapping;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.shadowMap.autoUpdate = false;
  const pmrem = new THREE.PMREMGenerator(renderer), env = pmrem.fromScene(new RoomEnvironment(), 0.04), kept: { dispose: () => void }[] = [pmrem, env];
  scene.environment = env.texture;
  const sun = new THREE.DirectionalLight("#fff3e0", 1), toSun = new THREE.Vector3(-0.55, 1.15, 0.6).normalize();
  sun.position.copy(mid).addScaledVector(toSun, reach * 3);
  sun.target.position.copy(mid);
  sun.castShadow = true;
  sun.shadow.mapSize.set(phone ? 2048 : 4096, phone ? 2048 : 4096);
  Object.assign(sun.shadow.camera, { left: -reach, right: reach, top: reach, bottom: -reach, near: reach, far: reach * 5 });
  sun.shadow.normalBias = 0.03;
  sun.shadow.bias = -0.0004;
  sun.shadow.radius = 3;
  const sky = new THREE.HemisphereLight("#ffffff", "#d8d2c8", 1);
  scene.add(sun, sun.target, sky);
  const day = new THREE.Color(backdrop()), blue = new THREE.Color("#d6e6f3"), dusk = new THREE.Color("#1d2740"), deep = new THREE.Color("#4a566e");

  // Lumière réelle, calculée en arrière-plan pour chacune des deux vues : l'image simple reste affichée en attendant.
  // Une lumière par vue (à pied ou d'ensemble) et par heure (jour ou soir).
  type State = { walking: boolean; evening: boolean };
  const name = (s: State) => `${s.walking}${s.evening}`, looks = new Map<string, Look | "busy" | "failed">(), echoes = { day: new Map<string, Echo>(), night: new Map<string, Echo>() };
  const now: State = { walking: false, evening: hour.evening };
  const SUN = { over: [3.4, 3.1, 2.7], foot: [9, 8.2, 7] } as const, SKY: [number, number, number][] = [[0.95, 1.1, 1.35], [1.5, 1.55, 1.6], [0.48, 0.5, 0.42]], DUSK: [number, number, number][] = [[0.026, 0.034, 0.06], [0.036, 0.045, 0.074], [0.004, 0.005, 0.008]];
  // Pose, et tout ce qui doit garder la même clarté à l'image quand elle change. Dehors, elle baisse en s'éloignant de la porte, comme l'œil s'habitue.
  let base = 1, outdoors = 0;
  const expose = (s: State = now, far = outdoors) => {
    const { walking, evening } = s, real = typeof looks.get(name(s)) === "object", pose = walking && real ? base * (evening ? 0.4 : OPEN_AIR / base) ** far : base;
    renderer.toneMappingExposure = pose;
    scene.background = evening ? (walking ? dusk : deep).clone().multiplyScalar(1 / pose) : walking ? blue : day;
    lit.color.setRGB(1.5 / pose, 1.16 / pose, 0.78 / pose);
    // Dehors est bien plus lumineux que dedans : le jardin est assombri pour rester lisible par la fenêtre.
    if (evening) garden.material.color.setRGB(0.075 / pose, 0.12 / pose, 0.25 / pose);
    else garden.material.color.setScalar(real ? 2 / pose : 0.95);
  };
  const relight = ({ walking, evening }: State = now, far = outdoors) => {
    const look = looks.get(name({ walking, evening })), real = typeof look === "object";
    const power = walking ? SUN.foot : SUN.over;
    if (real) sun.color.setRGB(look.white[0], (power[1] / power[0]) * look.white[1], (power[2] / power[0]) * look.white[2]);
    sun.intensity = evening ? 0 : real ? power[0] : walking ? 3 : 2;
    sky.intensity = real ? 0 : (walking ? 1.15 : 0.7) * (evening ? 0.5 : 1);
    sky.color.set(walking ? "#dfe2e4" : "#ffffff");
    scene.environmentIntensity = evening && !walking ? 0.1 : walking ? 0.5 : 0.45;
    // Le soir, la pose se règle sur les pièces éclairées, comme un appareil photo.
    const seen = real && evening ? [...look.mean].filter(([id]) => id) : [], shine = seen.length ? seen.reduce((s, [, e]) => s + Math.log(e + 0.02), 0) / seen.length : 0;
    base = real ? (evening ? Math.min(12, Math.max(0.6, EVENING / Math.exp(shine))) : walking ? 4.8 : 0.78) : 1;
    expose({ walking, evening }, far);
    night.forEach((g) => { g.visible = evening; });
    (shadow.material as T.ShadowMaterial).opacity = evening ? 0 : 0.16;
    renderer.shadowMap.needsUpdate = true;
    if (real) light.show(look, walking ? echoes[evening ? "night" : "day"] : new Map());
    v.draw();
  };
  const bake = async () => {
    const state = { ...now }, { walking: roof, evening } = state, id = name(state);
    if (looks.has(id)) return;
    looks.set(id, "busy");
    v.note("Calcul de la lumière…");
    try {
      const power = roof ? SUN.foot : SUN.over;
      const lamps = evening ? bulbs.flatMap((b) => { const k = b.power * 0.11; return [b.x, b.y - (b.shape === "disc" ? 0.02 : 0), b.z, b.r, k, k * 0.74, k * 0.46]; }) : roof ? d.items.filter((i) => i.kind === "light").flatMap((i) => { const r = d.rooms.find((x) => x.id === i.roomId)!; return [r.x + i.x, d.height - 0.09, r.y + i.y, i.w / 2, 1.85, 1.7, 1.5]; }) : [];
      const [look] = await Promise.all([light.bake({ key: JSON.stringify([d, roof, evening, phone, matters.models.size]), roof, sun: toSun, light: evening ? [0, 0, 0] : [...power], sky: evening ? DUSK : SKY, lamps, warm: evening }), matters.ready()]);
      if (v.closed()) return;
      looks.set(id, look);
      if (roof) {
        // Reflets : la pièce éclairée est photographiée depuis son centre.
        relight(state, 0);
        for (const r of d.rooms) {
          const cube = new THREE.WebGLCubeRenderTarget(phone ? 128 : 256, { type: THREE.HalfFloatType }), eye = new THREE.CubeCamera(0.05, 200, cube);
          eye.position.set(r.x + r.w / 2, 1.5, r.y + r.d / 2);
          scene.add(eye);
          eye.update(renderer, scene);
          scene.remove(eye);
          const seen = pmrem.fromCubemap(cube.texture);
          cube.dispose();
          kept.push(seen);
          echoes[evening ? "night" : "day"].set(r.id, { texture: seen.texture, center: eye.position, min: new THREE.Vector3(r.x, 0, r.y), max: new THREE.Vector3(r.x + r.w, d.height, r.y + r.d) });
        }
      }
    } catch (e) {
      // Sans ce calcul, la vue simple reste utilisable.
      console.error("[3d] lumière", e);
      looks.set(id, "failed");
    }
    if ([...looks.values()].every((x) => x !== "busy")) v.note(null);
    if (!v.closed()) relight();
  };
  v.ownLight((on) => {
    now.walking = on;
    relight();
    void bake();
  });
  hour.changed = () => {
    now.evening = hour.evening;
    relight();
    void bake();
  };
  v.fit(new THREE.Box3().setFromObject(house), [0.32, 1.15, 0.62]);
  scene.add(shadow);

  v.offerWalk({
    enter: () => {
      const r = d.rooms.find((x) => x.id === startRoom()) ?? d.rooms.reduce((a, x) => (x.w * x.d > a.w * a.d ? x : a));
      out.visible = shadow.visible = false;
      foot.visible = true;
      const { x, y, yaw, pitch } = standing(d, r);
      return {
        triangles: new Float32Array(solid),
        ground: 0,
        start: { x, y: 0, z: y },
        yaw,
        pitch,
        where: (px, pz) => {
          const far = Math.min(...d.rooms.map((o) => Math.hypot(Math.max(o.x - px, 0, px - o.x - o.w), Math.max(o.y - pz, 0, pz - o.y - o.d)))) - d.wall;
          outdoors = Math.min(1, Math.max(0, far / 2.5));
          expose();
          return d.rooms.find((o) => px >= o.x && px <= o.x + o.w && pz >= o.y && pz <= o.y + o.d)?.name ?? (far > 0 ? "Jardin" : null);
        },
      };
    },
    leave: () => {
      outdoors = 0;
      out.visible = shadow.visible = true;
      foot.visible = false;
    },
  });
  return () => {
    hour.changed = undefined;
    light.dispose();
    matters.dispose();
    kept.forEach((x) => x.dispose());
  };
}

/** Éclairement moyen visé le soir, une fois la pose réglée. */
const EVENING = 1.9;
/** Pose de jour dans le jardin. */
const OPEN_AIR = 0.9;

/** Départ de la visite : dans la pièce ou sur le pas d'une porte, là où l'on voit le plus de meubles d'un coup d'œil. */
export function standing(d: DrawingData, r: Room) {
  const items = d.items.filter((i) => i.roomId === r.id && !def(i.kind).layer).map((i) => footprint(i));
  const swings = doorSwings(d).map((s) => ({ x0: Math.min(s.hinge[0], s.open[0], s.closed[0]) - r.x, x1: Math.max(s.hinge[0], s.open[0], s.closed[0]) - r.x, y0: Math.min(s.hinge[1], s.open[1], s.closed[1]) - r.y, y1: Math.max(s.hinge[1], s.open[1], s.closed[1]) - r.y }));
  const spots: { x: number; y: number }[] = [];
  // Une très petite pièce se regarde depuis sa porte.
  const tiny = r.w * r.d < 3;
  for (const room of tiny ? [] : [0.45, 0.26]) {
    for (let x = room; x <= r.w - room; x += 0.15) for (let y = room; y <= r.d - room; y += 0.15) {
      if ([...items, ...swings].every((t) => Math.hypot(Math.max(t.x0 - x, 0, x - t.x1), Math.max(t.y0 - y, 0, y - t.y1)) >= room)) spots.push({ x, y });
    }
    if (spots.length) break;
  }
  if (!spots.length) for (const g of roomGaps(d, r)) if (g.kind === "door") {
    const a = (g.a0 + g.a1) / 2, t = 0.1;
    spots.push(g.side === "n" ? { x: a, y: -t } : g.side === "s" ? { x: a, y: r.d + t } : g.side === "w" ? { x: -t, y: a } : { x: r.w + t, y: a });
  }
  if (!spots.length) spots.push({ x: r.w / 2, y: r.d / 2 });
  const seen = (items.length ? items : [{ x0: 0, y0: 0, x1: r.w, y1: r.d }]).map((t) => ({ x: (t.x0 + t.x1) / 2, y: (t.y0 + t.y1) / 2, size: Math.sqrt((t.x1 - t.x0) * (t.y1 - t.y0)) }));
  // Un battant ouvert cache ce qui est derrière lui.
  const leaves = doorSwings(d).map((l) => [l.hinge[0] - r.x, l.hinge[1] - r.y, l.open[0] - r.x, l.open[1] - r.y]);
  const side = (ax: number, ay: number, bx: number, by: number, x: number, y: number) => (bx - ax) * (y - ay) - (by - ay) * (x - ax) > 0;
  const hidden = (s: { x: number; y: number }, t: { x: number; y: number }) => leaves.some(([ax, ay, bx, by]) => side(ax, ay, bx, by, s.x, s.y) !== side(ax, ay, bx, by, t.x, t.y) && side(s.x, s.y, t.x, t.y, ax, ay) !== side(s.x, s.y, t.x, t.y, bx, by));
  let best = { x: r.w / 2, y: r.d / 2, yaw: 0 }, top = -1;
  for (const s of spots) for (let k = 0; k < 24; k++) {
    const yaw = (k * Math.PI) / 12;
    let score = 0;
    for (const t of seen) {
      const [dx, dy] = [t.x - s.x, t.y - s.y], far = Math.hypot(dx, dy);
      const off = Math.acos(Math.max(-1, Math.min(1, (-Math.sin(yaw) * dx - Math.cos(yaw) * dy) / (far || 1))));
      // Vu de trop près, un meuble cache tout le reste.
      if (off < 0.55 && !hidden(s, t)) score += t.size * Math.min(1, far / 2.2) * (1 - off * 0.6);
    }
    if (score > top) { top = score; best = { ...s, yaw }; }
  }
  return { x: r.x + best.x, y: r.y + best.y, yaw: best.yaw, pitch: tiny ? -0.45 : -0.16 };
}
