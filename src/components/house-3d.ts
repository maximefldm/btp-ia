import type * as T from "three";
import { GroundedSkybox } from "three/examples/jsm/objects/GroundedSkybox.js";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import { assemble, ground, places, type Panel } from "./house-model";
import { roof3d } from "./roof-3d";
import { Matters, type Matter, type Pile } from "./furniture-3d";
import { bulbShape } from "./bulbs-3d";
import type { Bulb } from "./styles-3d";
import { Daylight, type Echo, type Look } from "./daylight-3d";
import { backdrop, type View3D } from "./three-view";
import { NETWORKS, bounds, routeNetwork, type DrawingData, type Room } from "@/lib/drawing";
import { def, doorSwings, footprint, roomGaps, roomUses } from "@/lib/furniture";
import { allItems, allRooms, levelOf } from "@/lib/levels";

/** Réglages de la vue. `level` : niveau regardé, ceux du dessus retirés ; null : maison entière, toit posé. `changed` est posé par la vue : à appeler après un changement. */
export interface Sight { evening: boolean; level: number | null; changed?: () => void }

/** Maison meublée d'un plan : vue d'ensemble de chaque niveau ou de la maison entière, et visite à pied de tous les étages. Tout est fixe, les ombres ne sont calculées qu'une fois. */
export async function buildHouse(v: View3D, d: DrawingData, startRoom: () => string | null, sight: Sight = { evening: false, level: null }) {
  const { THREE, scene, renderer } = v;
  const matters = new Matters(THREE, Math.min(8, renderer.capabilities.getMaxAnisotropy()), () => { if (!v.closed()) v.draw(); }, d.style);
  await matters.load(allItems(d).map((i) => i.kind));
  await v.breathe();
  const phone = matchMedia("(pointer: coarse)").matches;
  const light = new Daylight(THREE, phone ? 5 : 9, phone ? 40 : 128, phone ? 3e6 : 20e6);
  const levels = places(d).map((s) => ({ ...s, model: assemble(THREE, s.data, matters.models, false, undefined, s.place), house: new THREE.Group(), out: new THREE.Group(), gates: new THREE.Group(), foot: new THREE.Group() })), last = levels.length - 1;
  const lay = (into: T.Group) => ({ matter, corners, uv, ao, room, shade }: Panel) => {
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
    into.add(mesh);
    light.panel(mesh, corners.map(([x, y, z]) => [x, z, y]), paint != null ? new THREE.Color(paint) : matters.tint(matter as Matter), room);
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
  const add = (g: T.Group, p: Pile, room?: string, fine = phone ? 0.6 : 0.35) => {
    for (const mesh of p.meshes(matters, room == null ? {} : { fine })) {
      g.add(mesh);
      const k = mesh.userData.matter;
      // Un tapis n'arrête pas la lumière : sinon il laisse un halo sombre au sol.
      if (room != null && k !== "glass" && k !== "lamp") light.solid(mesh, matters.tint(k), room, { stops: k !== "rug" && !/^model:(lamp|suspension)/.test(k), grid: k.startsWith("model:") ? 0.06 : /^(sofa|duvet|accent|cream|linen|curtain)$/.test(k) ? 0.035 : 0.015 });
    }
  };
  // Ces volumes ne sont pas dessinés : ils ne font que de l'ombre.
  const unseen = new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false, side: THREE.DoubleSide });
  /** Étapes de la lumière : chaque niveau sans son plafond, puis la maison entière. */
  const steps: number[] = [];
  await v.breathe();
  for (const { data, model: m, house, out, gates, foot, z } of levels) {
    m.panels.filter((p) => !p.roof).forEach(lay(house));
    // Dessous des sols : noir, sinon la lumière du jour remonte sous les meubles.
    m.dark.forEach((c) => light.dark(c));
    // Réseaux au-dessus des murs pour rester visibles.
    data.networks.forEach((n, i) => {
      const matter = new THREE.MeshStandardMaterial({ color: NETWORKS[n.kind].color }), high = z + data.height + 0.05 + i * 0.05;
      for (const s of routeNetwork(data, n)?.segments ?? []) {
        const mesh = new THREE.Mesh(new THREE.BoxGeometry(Math.abs(s.x1 - s.x0) + 0.05, 0.05, Math.abs(s.y1 - s.y0) + 0.05), matter);
        mesh.position.set((s.x0 + s.x1) / 2, high + 0.025, (s.y0 + s.y1) / 2);
        out.add(mesh);
      }
    });
    add(house, m.all, "");
    await v.breathe();
    for (const [id, p] of m.own) { add(house, p, id); await v.breathe(); }
    add(out, m.outside);
    add(gates, m.gate);
    steps.push(light.mark());
    await v.breathe();
    m.panels.filter((p) => p.roof).forEach(lay(foot));
    add(foot, m.onFoot, "");
    add(foot, m.cover, "");
    for (const [g, p] of [[house, m.mask], [foot, m.slab]] as const) for (const x of p.meshes(matters)) { x.material = unseen; x.receiveShadow = false; g.add(x); }
    house.add(out, gates);
    scene.add(house, foot);
  }
  const crown = new THREE.Group(), tiled = roof3d(THREE, d);
  if (tiled) add(crown, tiled, "", phone ? 1.2 : 0.7);
  scene.add(crown);
  const whole = light.mark();
  await v.breathe();

  const each = levels.filter((l) => l.data.rooms.length).map((l) => bounds(l.data)), b = each.reduce((a, c) => ({ x0: Math.min(a.x0, c.x0), y0: Math.min(a.y0, c.y0), x1: Math.max(a.x1, c.x1), y1: Math.max(a.y1, c.y1) }));
  const ceiling = levels[last].z + levels[last].data.height, crownBox = tiled ? new THREE.Box3().setFromObject(crown) : null, peak = crownBox ? crownBox.max.y : ceiling + 0.42;
  const mid = new THREE.Vector3((b.x0 + b.x1) / 2, 0, (b.y0 + b.y1) / 2), reach = Math.hypot(b.x1 - b.x0, b.y1 - b.y0, peak) / 2 + 0.7;
  // Vue d'ensemble : un sol invisible qui ne garde que l'ombre de la maison.
  const shadow = new THREE.Mesh(new THREE.PlaneGeometry(reach * 8, reach * 8).rotateX(-Math.PI / 2), new THREE.ShadowMaterial({ opacity: 0.16 }));
  shadow.position.set(mid.x, -0.052, mid.z);
  shadow.receiveShadow = true;
  // Vrai jardin photographié tout autour, posé au sol.
  const garden = new GroundedSkybox(matters.photo(phone ? "jardin-2k" : "jardin", 1, true), 2.6, 70);
  garden.position.set(mid.x, 2.6 - 0.07, mid.z);
  garden.rotation.y = -0.7;
  scene.add(garden);
  if (levels[0].z < 0) {
    // Sous-sol : la pelouse s'arrête au bord de la maison, sinon elle le traverse.
    // Elle cache aussi les murs enterrés.
    garden.material.depthWrite = true;
    const hole = new THREE.Vector4(b.x0, b.y0, b.x1, b.y1);
    garden.material.onBeforeCompile = (s) => {
      s.uniforms.hole = { value: hole };
      s.vertexShader = s.vertexShader.replace("#include <common>", "#include <common>\nvarying vec3 vSpot;").replace("#include <begin_vertex>", "#include <begin_vertex>\nvSpot = ( modelMatrix * vec4( position, 1.0 ) ).xyz;");
      s.fragmentShader = s.fragmentShader.replace("#include <common>", "#include <common>\nvarying vec3 vSpot; uniform vec4 hole;").replace("#include <map_fragment>", "if ( vSpot.y < 0.5 && vSpot.x > hole.x && vSpot.z > hole.y && vSpot.x < hole.z && vSpot.z < hole.w ) discard;\n#include <map_fragment>");
    };
  }
  // Ampoules et abat-jour allumés, visibles le soir seulement.
  const lit = new THREE.MeshBasicMaterial(), night: T.Group[] = [];
  for (const { house, foot, model } of levels) for (const [g, list] of [[house, [...model.own.values()].flatMap((p) => p.bulbs)], [foot, model.onFoot.bulbs]] as const) {
    const lamps = new THREE.Group();
    for (const x of list) lamps.add(new THREE.Mesh(bulbShape(THREE, x), lit));
    g.add(lamps);
    night.push(lamps);
  }

  // Lumière du jour : soleil avec ombres, ciel, reflets doux d'une pièce claire.
  renderer.toneMapping = THREE.NeutralToneMapping;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.shadowMap.autoUpdate = false;
  const pmrem = new THREE.PMREMGenerator(renderer), env = pmrem.fromScene(new RoomEnvironment(), 0.04), kept: { dispose: () => void }[] = [pmrem, env];
  scene.environment = env.texture;
  await v.breathe();
  const sun = new THREE.DirectionalLight("#fff3e0", 1), toSun = new THREE.Vector3(-0.55, 1.15, 0.6).normalize();
  sun.position.copy(mid).setY(peak / 2).addScaledVector(toSun, reach * 3);
  sun.target.position.copy(mid).setY(peak / 2);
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
  // Une lumière par vue (maison entière, ou ouverte à un niveau) et par heure (jour ou soir).
  type State = { walking: boolean; evening: boolean; level: number | null };
  /** À pied ou maison entière : tout est posé, le soleil et le ciel éclairent du dehors. */
  const closed = (s: State) => s.walking || s.level == null;
  const name = (s: State) => `${closed(s) ? "maison" : s.level}${s.evening}`, looks = new Map<string, Look | "busy" | "failed">(), echoes = { day: new Map<string, Echo>(), night: new Map<string, Echo>() };
  const clamp = (k: number | null) => (k == null ? null : Math.min(last, Math.max(0, k)));
  const now: State = { walking: false, evening: sight.evening, level: clamp(sight.level) };
  const SUN = { over: [3.4, 3.1, 2.7], foot: [9, 8.2, 7] } as const, SKY: [number, number, number][] = [[0.95, 1.1, 1.35], [1.5, 1.55, 1.6], [0.48, 0.5, 0.42]], DUSK: [number, number, number][] = [[0.026, 0.034, 0.06], [0.036, 0.045, 0.074], [0.004, 0.005, 0.008]];
  // Pose, et tout ce qui doit garder la même clarté à l'image quand elle change. Dehors, elle baisse en s'éloignant de la porte, comme l'œil s'habitue.
  // `eye` : de jour, à pied, l'œil s'habitue aussi à une pièce plus sombre.
  let base = 1, outdoors = 0, eye = 0;
  const expose = (s: State = now, far = outdoors) => {
    const walking = closed(s), { evening } = s, dim = s.walking && !evening ? base * (eye || 1) : base; if (walking && !s.walking) far = 1;
    const real = typeof looks.get(name(s)) === "object", whole = !s.walking && s.level == null, pose = walking && real ? dim * (evening ? (whole ? 0.6 : 0.4) : ((whole ? 0.62 : 1) * OPEN_AIR) / dim) ** far : base;
    renderer.toneMappingExposure = pose;
    scene.background = evening ? (walking ? dusk : deep).clone().multiplyScalar(1 / pose) : walking ? blue : day;
    lit.color.setRGB(1.5 / pose, 1.16 / pose, 0.78 / pose);
    // Dehors est bien plus lumineux que dedans : le jardin est assombri pour rester lisible par la fenêtre.
    if (evening) garden.material.color.setRGB(0.075 / pose, 0.12 / pose, 0.25 / pose);
    else garden.material.color.setScalar(real ? (whole ? 1.5 : 2) / pose : 0.95);
  };
  /** Montre les niveaux voulus. */
  const reveal = (s: State = now) => {
    const all = closed(s), top = all ? last : s.level!;
    levels.forEach((l, k) => {
      l.house.visible = k <= top;
      l.foot.visible = all || k < top;
      l.out.visible = !all && k === top;
      l.gates.visible = !s.walking;
    });
    crown.visible = garden.visible = all;
    shadow.visible = !s.walking;
    shadow.position.y = all ? -0.05 : levels[Math.min(top, levels.length - 1)].z < 0 ? levels[0].z - 0.052 : -0.052;
  };
  const relight = (s: State = now, far = outdoors) => {
    const walking = closed(s), { evening } = s;
    reveal(s);
    const look = looks.get(name(s)), real = typeof look === "object";
    const power = walking ? SUN.foot : SUN.over;
    if (real) sun.color.setRGB(look.white[0], (power[1] / power[0]) * look.white[1], (power[2] / power[0]) * look.white[2]);
    sun.intensity = evening ? 0 : real ? power[0] : walking ? 3 : 2;
    sky.intensity = real ? 0 : (walking ? 1.15 : 0.7) * (evening ? 0.5 : 1);
    sky.color.set(walking ? "#dfe2e4" : "#ffffff");
    scene.environmentIntensity = evening && !walking ? 0.1 : walking ? 0.5 : 0.45;
    // Le soir, la pose se règle sur les pièces éclairées, comme un appareil photo.
    const seen = real && evening ? [...look.mean].filter(([id, e]) => id && e > 1e-4) : [], shine = seen.length ? seen.reduce((s, [, e]) => s + Math.log(e + 0.02), 0) / seen.length : 0;
    base = real ? (evening ? Math.min(12, Math.max(0.6, EVENING / Math.exp(shine))) : walking ? 4.8 : 0.78) : 1;
    expose(s, far);
    night.forEach((g) => { g.visible = evening; });
    (shadow.material as T.ShadowMaterial).opacity = evening ? 0 : walking ? 0.4 : 0.16;
    renderer.shadowMap.needsUpdate = true;
    if (real) light.show(look, walking ? echoes[evening ? "night" : "day"] : new Map());
    else light.plain();
    v.draw();
  };
  const bake = async () => {
    const state = { ...now }, { evening } = state, roof = closed(state), id = name(state), top = state.level ?? last;
    if (looks.has(id)) return;
    looks.set(id, "busy");
    v.note("Calcul de la lumière…");
    try {
      const power = roof ? SUN.foot : SUN.over;
      const lamps = levels.flatMap(({ data, model, z }, k) => {
        if (!roof && k > top) return [];
        const over = roof || k < top;
        if (evening) return [...[...model.own.values()].flatMap((p) => p.bulbs), ...(over ? model.onFoot.bulbs : [])].flatMap((x: Bulb) => { const p = x.power * 0.11; return [x.x, x.y - (x.shape === "disc" ? 0.02 : 0), x.z, x.r, p, p * 0.74, p * 0.46]; });
        return over ? data.items.filter((i) => i.kind === "light").flatMap((i) => { const r = data.rooms.find((x) => x.id === i.roomId)!; return [r.x + i.x, z + data.height - 0.09, r.y + i.y, i.w / 2, 1.85, 1.7, 1.5]; }) : [];
      });
      const [look] = await Promise.all([light.bake({ key: JSON.stringify([d, id, phone, matters.models.size]), until: roof ? whole : steps[top], sun: toSun, light: evening ? [0, 0, 0] : [...power], sky: evening ? DUSK : SKY, lamps, warm: evening }), matters.ready()]);
      if (v.closed()) return;
      looks.set(id, look);
      if (roof) {
        // Reflets : la pièce éclairée est photographiée depuis son centre.
        relight({ ...state, walking: true }, 0);
        for (const { z, data } of levels) for (const r of data.rooms) {
          const cube = new THREE.WebGLCubeRenderTarget(phone ? 128 : 256, { type: THREE.HalfFloatType }), eye = new THREE.CubeCamera(0.05, 200, cube);
          eye.position.set(r.x + r.w / 2, z + 1.5, r.y + r.d / 2);
          scene.add(eye);
          eye.update(renderer, scene);
          scene.remove(eye);
          const seen = pmrem.fromCubemap(cube.texture);
          cube.dispose();
          kept.push(seen);
          echoes[evening ? "night" : "day"].set(r.id, { texture: seen.texture, center: eye.position, min: new THREE.Vector3(r.x, z, r.y), max: new THREE.Vector3(r.x + r.w, z + data.height, r.y + r.d) });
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
  /** Cadre ce qui est montré : la maison de trois quarts, ou un niveau vu de haut. */
  const frame = () => {
    const box = new THREE.Box3(new THREE.Vector3(b.x0, now.level == null ? 0 : levels[now.level].z, b.y0), new THREE.Vector3(b.x1, now.level == null ? peak : levels[now.level].z + levels[now.level].data.height, b.y1));
    if (now.level == null && crownBox) box.union(crownBox);
    // Maison entière : jamais sous la pelouse.
    v.controls.maxPolarAngle = now.level == null ? 1.53 : Math.PI;
    v.fit(box, now.level == null ? [0.62, 0.42, 0.95] : [0.32, 1.15, 0.62]);
  };
  sight.changed = () => {
    now.evening = sight.evening;
    const level = clamp(sight.level), moved = level !== now.level;
    now.level = level;
    if (moved && !now.walking) frame();
    relight();
    void bake();
  };
  frame();
  scene.add(shadow);

  const triangles = new Float32Array([...levels.flatMap((l) => l.model.solid), ...ground(d)]);
  v.offerWalk({
    enter: () => {
      const id = startRoom(), front = levels.find((l) => Math.abs(l.z) < 0.01) ?? levels[last], rooms = front.data.rooms.length ? front.data.rooms : allRooms(d);
      const r = allRooms(d).find((x) => x.id === id && (now.level == null || levelOf(d, id) === now.level)) ?? (now.level == null ? rooms : levels[now.level].data.rooms).reduce((a, x) => (x.w * x.d > a.w * a.d ? x : a), rooms[0]);
      const at = levels[levelOf(d, r.id)], { x, y, yaw, pitch } = standing(at.data, r);
      return {
        triangles,
        ground: null,
        start: { x, y: at.z, z: y },
        yaw,
        pitch,
        where: (px, pz, py) => {
          const l = levels.findLast((o) => o.z <= py + 0.5) ?? levels[0];
          const far = Math.min(...l.data.rooms.map((o) => Math.hypot(Math.max(o.x - px, 0, px - o.x - o.w), Math.max(o.y - pz, 0, pz - o.y - o.d)))) - d.wall;
          outdoors = Math.min(1, Math.max(0, far / 2.5));
          const room = l.data.rooms.find((o) => px >= o.x && px <= o.x + o.w && pz >= o.y && pz <= o.y + o.d), look = looks.get(name(now)), clear = room && typeof look === "object" ? look.mean.get(room.id) : null;
          if (clear) { const to = Math.min(2, Math.max(1, (DAYTIME / clear) ** 0.8)); eye += (to - eye) * (eye ? 0.12 : 1); }
          expose();
          return room ? (last && !roomUses(room.name).includes("outside") ? `${l.name} · ${room.name}` : room.name) : far > 0 ? "Jardin" : null;
        },
      };
    },
    leave: () => { outdoors = 0; eye = 0; },
  });
  return () => {
    sight.changed = undefined;
    light.dispose();
    matters.dispose();
    kept.forEach((x) => x.dispose());
  };
}

/** Éclairement moyen visé le soir, une fois la pose réglée. */
const EVENING = 1.9;
/** Éclairement moyen de jour en dessous duquel l'image s'éclaircit pendant la visite. */
const DAYTIME = 0.21;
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
