import type * as T from "three";
import { GroundedSkybox } from "three/examples/jsm/objects/GroundedSkybox.js";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import { FLOOR, PAINT } from "./finishes-3d";
import { Matters, Pile, furnish3d, type Matter } from "./furniture-3d";
import { Daylight, type Echo, type Look } from "./daylight-3d";
import type { View3D } from "./three-view";
import { NETWORKS, bounds, isWall, openingRect, routeNetwork, wallBoxes, type DrawingData, type Room } from "@/lib/drawing";
import { def, doorSwings, finishes, footprint, roomGaps, roomUses, type WallKind } from "@/lib/furniture";

type Box = { x0: number; x1: number; y0: number; y1: number; z0: number; z1: number };

/** Maison meublée d'un plan : vue d'ensemble sans plafond, et visite à pied. Tout est fixe, les ombres ne sont calculées qu'une fois. */
export async function buildHouse(v: View3D, d: DrawingData, startRoom: () => string | null) {
  const { THREE, scene, renderer } = v;
  const matters = new Matters(THREE, Math.min(8, renderer.capabilities.getMaxAnisotropy()), () => { if (!v.closed()) v.draw(); });
  await matters.load(d.items.map((i) => i.kind));
  const phone = matchMedia("(pointer: coarse)").matches;
  const light = new Daylight(THREE, phone ? 5 : 9, phone ? 40 : 128, phone ? 2.5e6 : 13e6);
  const own = new Map(d.rooms.map((r) => [r.id, new Pile(THREE, matters.models)]));
  const all = new Pile(THREE), outside = new Pile(THREE), onFoot = new Pile(THREE), mask = new Pile(THREE), slab = new Pile(THREE);
  const solid: number[] = [];
  const box = (p: Pile, m: Matter, b: Box, r = 0) => {
    p.at(0, 0, 0, 0);
    p.box(m, (b.x0 + b.x1) / 2, (b.y0 + b.y1) / 2, b.z0, b.x1 - b.x0, b.y1 - b.y0, b.z1 - b.z0, r);
  };
  const stops = (b: Box) => {
    const g = new THREE.BoxGeometry(b.x1 - b.x0, b.z1 - b.z0, b.y1 - b.y0).translate((b.x0 + b.x1) / 2, (b.z0 + b.z1) / 2, (b.y0 + b.y1) / 2).toNonIndexed();
    solid.push(...(g.getAttribute("position").array as Float32Array));
  };

  // Murs. 1 mm de recouvrement : sans lui, un trait clair apparaît entre deux blocs.
  const mm = 0.001;
  const blocks = joined(wallBoxes(d));
  for (const w of blocks) {
    const b = { ...w, x0: w.x0 - mm, x1: w.x1 + mm, y0: w.y0 - mm, y1: w.y1 + mm };
    all.at(0, 0, 0, 0);
    all.add("render", wallGeometry(THREE, b, blocks.filter((o) => o !== w)));
    stops(b);
    // Volume invisible, un peu plus grand : le soleil ne passe pas par les raccords.
    box(mask, "cut", { ...b, z0: w.z0 < 0.01 ? -0.2 : w.z0, z1: w.z1 });
    if (w.z1 > d.height - 0.01) box(outside, "cut", { ...b, z0: d.height, z1: d.height + 0.012 });
  }

  const house = new THREE.Group(), out = new THREE.Group(), foot = new THREE.Group();
  const plane = (m: T.Material, to: T.Group, corners: [number, number, number][], uv: [number, number][], ao: [number, number][], room: string, tint: T.Color, roof = false) => {
    const g = new THREE.BufferGeometry().setFromPoints(corners.map(([x, y, z]) => new THREE.Vector3(x, z, y)));
    g.setIndex([0, 1, 2, 0, 2, 3]);
    g.setAttribute("uv", new THREE.Float32BufferAttribute(uv.flat(), 2));
    g.setAttribute("uv1", new THREE.Float32BufferAttribute(ao.flat(), 2));
    g.computeVertexNormals();
    const mesh = new THREE.Mesh(g, m);
    mesh.receiveShadow = true;
    to.add(mesh);
    light.panel(mesh, corners.map(([x, y, z]) => [x, z, y]), tint, room, roof);
    return mesh;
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
  const wallMatter = new Map<WallKind, T.MeshStandardMaterial>();
  const wallOf = (k: WallKind) => {
    const old = wallMatter.get(k);
    if (old) return old;
    const m = k === "tile" ? matters.get("faience").clone() : new THREE.MeshStandardMaterial({ color: PAINT[k], roughness: 0.92, normalMap: matters.photo("mur-relief", 3), normalScale: new THREE.Vector2(0.5, 0.5) });
    m.aoMap = wallShade;
    wallMatter.set(k, m);
    return m;
  };

  for (const r of d.rooms) {
    const { floor, wall } = finishes(r);
    const x1 = r.x + r.w, y1 = r.y + r.d;
    const items = d.items.filter((i) => i.roomId === r.id);
    // Sol, avec l'ombre de contact des murs et des meubles.
    const feet = items.filter((i) => !def(i.kind).layer && (def(i.kind).z ?? 0) < 0.4).map((i) => footprint(i));
    const n = Math.max(8, Math.min(192, Math.round(r.w * 24))), m = Math.max(8, Math.min(192, Math.round(r.d * 24)));
    const soft = (a: number) => 1 / (1 + Math.exp(-a / 0.045));
    const sides = { w: isWall(d, r.x - d.wall / 2, r.y + r.d / 2), e: isWall(d, x1 + d.wall / 2, r.y + r.d / 2), n: isWall(d, r.x + r.w / 2, r.y - d.wall / 2), s: isWall(d, r.x + r.w / 2, y1 + d.wall / 2) };
    const ao = grey(n, m, (u, w) => {
      const x = u * r.w, y = w * r.d;
      let k = 1;
      for (const [on, far] of [[sides.w, x], [sides.e, r.w - x], [sides.n, y], [sides.s, r.d - y]] as const) if (on) k *= 1 - 0.35 * Math.exp(-far / 0.28);
      for (const f of feet) k *= 1 - 0.65 * soft(x - f.x0) * soft(f.x1 - x) * soft(y - f.y0) * soft(f.y1 - y);
      return k;
    });
    const fm = matters.get(FLOOR[floor]).clone();
    fm.aoMap = ao;
    fm.aoMapIntensity = 1;
    // Lames dans la longueur de la pièce.
    const along = r.w >= r.d;
    const uv = ([x, y]: [number, number]): [number, number] => (along ? [x, y] : [y, x]);
    plane(fm, house, [[r.x, r.y, 0], [r.x, y1, 0], [x1, y1, 0], [x1, r.y, 0]], [uv([0, 0]), uv([0, r.d]), uv([r.w, r.d]), uv([r.w, 0])], [[0, 0], [0, 1], [1, 1], [1, 0]], r.id, matters.tint(FLOOR[floor]));
    if (!roomUses(r.name).includes("outside")) {
      const h = d.height, cm = matters.get("ceiling");
      plane(cm, foot, [[r.x, r.y, h], [x1, r.y, h], [x1, y1, h], [r.x, y1, h]], [[0, 0], [1, 0], [1, 1], [0, 1]], [[0, 0], [1, 0], [1, 1], [0, 1]], r.id, matters.tint("ceiling"), true);
      const e = d.wall;
      box(slab, "cut", { x0: r.x - e, x1: x1 + e, y0: r.y - e, y1: y1 + e, z0: h, z1: h + 0.2 });
    }
    const mine = own.get(r.id)!;
    // Dessous du sol : noir, sinon la lumière du jour remonte sous les meubles.
    light.dark([[r.x - 1, -0.03, r.y - 1], [r.x - 1, -0.03, y1 + 1], [x1 + 1, -0.03, y1 + 1], [x1 + 1, -0.03, r.y - 1]]);

    // Peinture ou faïence de chaque mur, percée par les ouvertures, et plinthes.
    const gaps = roomGaps(d, r);
    for (const s of ["n", "s", "w", "e"] as const) {
      const flat = s === "n" || s === "s", len = flat ? r.w : r.d;
      const line = s === "n" ? r.y : s === "s" ? y1 : s === "w" ? r.x : x1, inward = s === "n" || s === "w" ? 1 : -1;
      const start = flat ? r.x : r.y;
      const near = d.rooms.filter((o) => o.id !== r.id).flatMap((o) => (flat ? [o.x, o.x + o.w] : [o.y, o.y + o.d]).map((c) => c - start));
      const solidAt = (u: number) => { const m = start + u, probe = line - (inward * d.wall) / 2; return isWall(d, flat ? m : probe, flat ? probe : m); };
      const cuts = [...new Set([0, len, ...near, ...gaps.filter((g) => g.side === s).flatMap((g) => [g.a0, g.a1])].filter((c) => c >= 0 && c <= len))].sort((a, b) => a - b)
        // Une pièce voisine ne coupe le panneau que si le mur s'y arrête vraiment.
        .filter((c) => c === 0 || c === len || gaps.some((g) => g.side === s && (g.a0 === c || g.a1 === c)) || solidAt(c - 0.01) !== solidAt(c + 0.01));
      for (let k = 0; k + 1 < cuts.length; k++) {
        const [a, b] = [cuts[k], cuts[k + 1]];
        if (b - a < 0.002) continue;
        if (!solidAt((a + b) / 2)) continue;
        const o = d.openings.find((q) => gaps.some((g) => g.id === q.id && g.side === s && g.a0 < (a + b) / 2 && g.a1 > (a + b) / 2));
        const spans = o ? [[0, o.sill], [Math.min(d.height, o.sill + o.height), d.height]] : [[0, d.height]];
        for (const [z0, z1] of spans) {
          if (z1 - z0 < 0.002) continue;
          const at = (u: number, z: number): [number, number, number] => (flat ? [start + u, line + inward * 0.006, z] : [line + inward * 0.006, start + u, z]);
          // 1 mm de recouvrement entre deux panneaux, pour la même raison que les murs.
          const [p, q] = [Math.max(0, a - mm), Math.min(len, b + mm)];
          const order: [number, number][] = s === "n" || s === "e" ? [[p, z0], [q, z0], [q, z1], [p, z1]] : [[q, z0], [p, z0], [p, z1], [q, z1]];
          plane(wallOf(wall), house, order.map(([u, z]) => at(u, z)), order, order.map(([u, z]) => [u / len, z / d.height]), r.id, wall === "tile" ? matters.tint("faience") : new THREE.Color(PAINT[wall]));
        }
        if (wall !== "tile" && !(o && o.sill < 0.08) && floor !== "concrete" && floor !== "deck") {
          const q = line + inward * 0.013;
          box(mine, "white", { x0: flat ? start + a : Math.min(line, q), x1: flat ? start + b : Math.max(line, q), y0: flat ? Math.min(line, q) : start + a, y1: flat ? Math.max(line, q) : start + b, z0: 0, z1: 0.08 });
        }
      }
    }

    for (const i of items) {
      const f = footprint(i);
      const sidesOf = { 0: [f.x0, r.w - f.x1], 90: [f.y0, r.d - f.y1], 180: [r.w - f.x1, f.x0], 270: [r.d - f.y1, f.y0] }[i.angle];
      const wallSide = { 0: "n", 90: "e", 180: "s", 270: "w" }[i.angle];
      const [a0, a1] = i.angle % 180 ? [f.y0, f.y1] : [f.x0, f.x1];
      furnish3d(mine, onFoot, r, i, { left: sidesOf[0] < 0.05, right: sidesOf[1] < 0.05, window: gaps.some((g) => g.kind === "window" && g.side === wallSide && Math.min(a1, g.a1) - Math.max(a0, g.a0) > 0.03), ceiling: d.height });
      // Un meuble arrête la personne sur toute sa hauteur : on ne monte pas sur une table basse.
      if (!def(i.kind).layer && f.x1 - f.x0 > 0.15 && f.y1 - f.y0 > 0.15 && (def(i.kind).z ?? 0) < 1) stops({ x0: r.x + f.x0, x1: r.x + f.x1, y0: r.y + f.y0, y1: r.y + f.y1, z0: 0, z1: 1.9 });
    }
  }

  // Portes et fenêtres.
  for (const o of d.openings) {
    const r = openingRect(d, o);
    if (!r) continue;
    const flat = o.side === "n" || o.side === "s", top = Math.min(o.sill + o.height, d.height), e = 0.05;
    const [cx, cy] = [(r.x0 + r.x1) / 2, (r.y0 + r.y1) / 2];
    // Boîte de l'ouverture : a le long du mur, t de part et d'autre de son axe.
    const part = (p: Pile, m: Matter, a0: number, a1: number, t0: number, t1: number, z0: number, z1: number, rd = 0) => box(p, m, flat ? { x0: r.x0 + a0, x1: r.x0 + a1, y0: cy + t0, y1: cy + t1, z0, z1 } : { x0: cx + t0, x1: cx + t1, y0: r.y0 + a0, y1: r.y0 + a1, z0, z1 }, rd);
    const len = flat ? r.x1 - r.x0 : r.y1 - r.y0, half = d.wall / 2;
    if (o.kind === "window") {
      const frame = (a0: number, a1: number) => {
        part(all, "white", a0, a1, -0.03, 0.03, o.sill, o.sill + e);
        part(all, "white", a0, a1, -0.03, 0.03, top - e, top);
        part(all, "white", a0, a0 + e, -0.03, 0.03, o.sill + e, top - e);
        part(all, "white", a1 - e, a1, -0.03, 0.03, o.sill + e, top - e);
        part(all, "glass", a0 + e, a1 - e, -0.006, 0.006, o.sill + e, top - e);
      };
      const n = Math.max(1, Math.round(len / 0.95));
      for (let k = 0; k < n; k++) frame((k * len) / n, ((k + 1) * len) / n);
      if (o.sill > 0.2) part(all, "white", -0.03, len + 0.03, -half - 0.03, half + 0.03, o.sill - 0.012, o.sill + 0.012);
      stops({ ...r, z0: 0, z1: d.height });
    } else {
      const host = d.rooms.find((x) => x.id === o.roomId)!;
      part(all, finishes(host).floor === "parquet" ? "oak" : "worktop", 0, len, -half, half, -0.05, 0.002);
      for (const [a0, a1] of [[-0.05, 0.02], [len - 0.02, len + 0.05]]) part(all, "white", a0, a1, -half - 0.012, half + 0.012, 0, top + 0.05);
      part(all, "white", -0.05, len + 0.05, -half - 0.012, half + 0.012, top - 0.02, top + 0.05);
      if (o.width > 2) for (let k = 0; k < 4; k++) part(outside, "white", 0.02, len - 0.02, -0.03, 0.03, (k * top) / 4, ((k + 1) * top) / 4 - 0.012, 0.004);
    }
  }
  for (const s of doorSwings(d)) {
    const o = d.openings.find((x) => x.id === s.id)!, h = Math.min(o.height, d.height) - 0.03;
    const [dx, dy] = [s.open[0] - s.hinge[0], s.open[1] - s.hinge[1]], turned = (Math.atan2(dy, dx) * 180) / Math.PI;
    all.at(s.hinge[0] + dx / 2, s.hinge[1] + dy / 2, 0, turned);
    all.box("white", 0, 0, 0.01, s.leaf - 0.03, 0.04, h, 0.004);
    for (const [z, k] of [[0.18, 0.75], [1.1, h - 1.28]]) if (k > 0.1) for (const t of [-1, 1]) all.box("linen", 0, t * 0.021, z, s.leaf - 0.28, 0.006, k, 0.003);
    for (const t of [-1, 1]) all.rod("steel", s.leaf / 2 - 0.11, t * 0.055, 1.02, 0.009, 0.12);
  }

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
      if (room != null && k !== "glass" && k !== "lamp") light.solid(mesh, matters.tint(k), room, { stops: k !== "rug", roof, grid: k.startsWith("model:") ? 0.04 : 0.015 });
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
  // Vrai jardin photographié tout autour, posé au sol. Tourné pour montrer les massifs plutôt que les constructions.
  const garden = new GroundedSkybox(matters.photo(phone ? "jardin-2k" : "jardin", 1, true), 2.6, 70);
  garden.position.set(mid.x, 2.6 - 0.07, mid.z);
  garden.rotation.y = -0.7;
  foot.add(garden);
  // Ces volumes ne sont pas dessinés : ils ne font que de l'ombre.
  const unseen = new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false, side: THREE.DoubleSide });
  for (const [g, p] of [[house, mask], [foot, slab]] as const) for (const m of p.meshes(matters)) { m.material = unseen; m.receiveShadow = false; g.add(m); }
  foot.visible = false;
  scene.add(foot);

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
  const day = new THREE.Color("#f3f6f9"), blue = new THREE.Color("#d6e6f3");

  // Lumière réelle, calculée en arrière-plan pour chacune des deux vues : l'image simple reste affichée en attendant.
  const looks = new Map<boolean, Look | "busy" | "failed">(), echoes = new Map<string, Echo>();
  let walking = false;
  const SUN = { over: [3.4, 3.1, 2.7], foot: [9, 8.2, 7] } as const, SKY: [number, number, number][] = [[0.95, 1.1, 1.35], [1.5, 1.55, 1.6], [0.48, 0.5, 0.42]];
  const relight = () => {
    const look = looks.get(walking), real = typeof look === "object";
    const power = walking ? SUN.foot : SUN.over;
    if (real) sun.color.setRGB(power[0] / power[0], power[1] / power[0], power[2] / power[0]);
    sun.intensity = real ? power[0] : walking ? 3 : 2;
    sky.intensity = real ? 0 : walking ? 1.15 : 0.7;
    sky.color.set(walking ? "#dfe2e4" : "#ffffff");
    scene.environmentIntensity = walking ? 0.5 : 0.45;
    renderer.toneMappingExposure = real ? (walking ? 3.3 : 0.78) : 1;
    scene.background = walking ? blue : day;
    // Dehors est bien plus lumineux que dedans : le jardin est assombri pour rester lisible par la fenêtre.
    garden.material.color.setScalar(real ? 0.42 : 0.95);
    renderer.shadowMap.needsUpdate = true;
    if (real) light.show(look, walking ? echoes : new Map());
    v.draw();
  };
  const bake = async (roof: boolean) => {
    if (looks.has(roof)) return;
    looks.set(roof, "busy");
    v.note("Calcul de la lumière…");
    try {
      const power = roof ? SUN.foot : SUN.over;
      const lamps = roof ? d.items.filter((i) => i.kind === "light").flatMap((i) => { const r = d.rooms.find((x) => x.id === i.roomId)!; return [r.x + i.x, d.height - 0.09, r.y + i.y, i.w / 2, 1.85, 1.7, 1.5]; }) : [];
      const [look] = await Promise.all([light.bake({ key: JSON.stringify([d, roof, phone, matters.models.size]), roof, sun: toSun, light: [...power], sky: SKY, lamps }), matters.ready()]);
      if (v.closed()) return;
      looks.set(roof, look);
      if (roof) {
        // Reflets : la pièce éclairée est photographiée depuis son centre.
        relight();
        for (const r of d.rooms) {
          const cube = new THREE.WebGLCubeRenderTarget(phone ? 128 : 256, { type: THREE.HalfFloatType }), eye = new THREE.CubeCamera(0.05, 200, cube);
          eye.position.set(r.x + r.w / 2, 1.5, r.y + r.d / 2);
          scene.add(eye);
          eye.update(renderer, scene);
          scene.remove(eye);
          const seen = pmrem.fromCubemap(cube.texture);
          cube.dispose();
          kept.push(seen);
          echoes.set(r.id, { texture: seen.texture, center: eye.position, min: new THREE.Vector3(r.x, 0, r.y), max: new THREE.Vector3(r.x + r.w, d.height, r.y + r.d) });
        }
      }
    } catch (e) {
      // Sans ce calcul, la vue simple reste utilisable.
      console.error("[3d] lumière", e);
      looks.set(roof, "failed");
    }
    if ([...looks.values()].every((x) => x !== "busy")) v.note(null);
    if (!v.closed()) relight();
  };
  v.ownLight((on) => {
    walking = on;
    relight();
    void bake(on);
  });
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
        where: (px, pz) => d.rooms.find((o) => px >= o.x && px <= o.x + o.w && pz >= o.y && pz <= o.y + o.d)?.name ?? null,
      };
    },
    leave: () => {
      out.visible = shadow.visible = true;
      foot.visible = false;
    },
  });
  return () => {
    light.dispose();
    matters.dispose();
    kept.forEach((x) => x.dispose());
  };
}

/** Blocs de mur alignés réunis en un seul : moins de raccords, moins de volumes. */
function joined(list: Box[]): Box[] {
  const out: Box[] = [];
  for (const w of list) {
    const up = out.find((o) => o.x0 === w.x0 && o.x1 === w.x1 && o.z0 === w.z0 && o.z1 === w.z1 && Math.abs(o.y1 - w.y0) < 1e-6);
    if (up) up.y1 = w.y1;
    else out.push({ x0: w.x0, x1: w.x1, y0: w.y0, y1: w.y1, z0: w.z0, z1: w.z1 });
  }
  return out;
}
/** Bloc de mur sans ses faces cachées contre un autre bloc : elles feraient un trait clair au raccord. */
function wallGeometry(three: typeof T, b: Box, others: Box[]) {
  const g = new three.BoxGeometry(b.x1 - b.x0, b.z1 - b.z0, b.y1 - b.y0).translate((b.x0 + b.x1) / 2, (b.z0 + b.z1) / 2, (b.y0 + b.y1) / 2);
  const e = 0.01, covers = (o: Box, x: number, y: number) => x > o.x0 && x < o.x1 && y > o.y0 && y < o.y1 && o.z0 <= b.z0 + 1e-6 && o.z1 >= b.z1 - 1e-6;
  const hidden = (x0: number, x1: number, y0: number, y1: number) => others.some((o) => covers(o, x0, y0) && covers(o, x1, y1));
  // Ordre des faces de BoxGeometry : +x, -x, dessus, dessous, +y du plan, -y du plan.
  const skip = [hidden(b.x1 + e, b.x1 + e, b.y0 + e, b.y1 - e), hidden(b.x0 - e, b.x0 - e, b.y0 + e, b.y1 - e), false, false, hidden(b.x0 + e, b.x1 - e, b.y1 + e, b.y1 + e), hidden(b.x0 + e, b.x1 - e, b.y0 - e, b.y0 - e)];
  const ix = Array.from(g.getIndex()!.array);
  g.setIndex(ix.filter((_, i) => !skip[Math.floor(i / 6)]));
  return g;
}

/** Départ de la visite : dans la pièce ou sur le pas d'une porte, là où l'on voit le plus de meubles d'un coup d'œil. */
function standing(d: DrawingData, r: Room) {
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
