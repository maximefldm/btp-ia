import { isIosApp, isNative } from "@/lib/native";
import type * as T from "three";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import { mergeVertices } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { FLOOR, PAINT } from "./finishes-3d";
import { Matters, Pile, furnish3d } from "./furniture-3d";
import { bounds, openingRect, wallBoxes, type DrawingData } from "@/lib/drawing";
import { def, finishes, footprint, isStairs } from "@/lib/furniture";
import { SLAB, allItems, allRooms, storeys } from "@/lib/levels";
import { cells } from "@/lib/roof";
import { roof3d } from "./roof-3d";
import { stairs3d } from "./stairs-3d";

type Three = typeof T;
/** Maquette posée sur une table : 1/50. */
const TABLE = 1 / 50;
const ROOF = "toit";

/**
 * Modèle pour la réalité augmentée, posé au sol et centré : les meubles d'une pièce à taille réelle,
 * ou toute la maison en maquette (`what` null, ou « toit » pour la fermer). Matières simples : le téléphone éclaire lui-même la scène.
 */
export async function arModel(three: Three, house: DrawingData, what: string | null) {
  const roomId = what === ROOF ? null : what, floors = storeys(house), low = Math.min(...floors.map((l) => l.z));
  const matters = new Matters(three, 4, undefined, house.style), pile = new Pile(three, matters.models), group = new three.Group();
  await matters.load(allItems(house).filter((i) => roomId == null || i.roomId === roomId).map((i) => i.kind));
  const paint = (hex: string) => new three.MeshStandardMaterial({ color: hex, roughness: 0.92 }), painted = new Map<string, Pile>();
  const solid = (p: Pile, m: Parameters<Pile["box"]>[0], x0: number, x1: number, y0: number, y1: number, z0: number, z1: number) => {
    if (x1 - x0 < 0.001 || y1 - y0 < 0.001 || z1 - z0 < 0.001) return;
    p.at(0, 0, 0, 0);
    p.box(m, (x0 + x1) / 2, (y0 + y1) / 2, z0, x1 - x0, y1 - y0, z1 - z0);
  };
  for (const { data: d, z, index } of floors) {
    // Le niveau le plus bas, ou celui de la pièce choisie, touche le sol.
    const lift = roomId == null ? z - low : 0, rooms = d.rooms.filter((r) => roomId == null || r.id === roomId), under = index ? -SLAB : -0.05;
    pile.lift = lift;
    for (const p of painted.values()) p.lift = lift;
    for (const r of rooms) for (const i of d.items) {
      if (i.roomId !== r.id || def(i.kind).layer === "ceiling" || (roomId != null && def(i.kind).group === "tech")) continue;
      if (isStairs(i.kind)) {
        pile.at(r.x + i.x, r.y + i.y, 0, i.angle);
        stairs3d(pile, i, d.height + SLAB, { back: false, right: false, front: false, left: false });
        continue;
      }
      const f = footprint(i);
      // Rien de suspendu : il n'y a pas de plafond.
      furnish3d(pile, new Pile(three), r, i, { left: f.x0 < 0.05, right: r.w - f.x1 < 0.05, window: roomId != null, ceiling: d.height });
    }
    if (roomId != null) continue;
    const walls = wallBoxes(d);
    for (const r of rooms) {
      const { floor, wall } = finishes(r);
      for (const q of cells([{ x0: r.x, x1: r.x + r.w, y0: r.y, y1: r.y + r.d }], d.wells ?? [])) solid(pile, FLOOR[floor], q.x0, q.x1, q.y0, q.y1, under, 0);
      // Peinture intérieure : une fine plaque sur chaque mur, coupée aux ouvertures par les blocs de mur eux-mêmes.
      const hex = wall === "tile" ? "#e8ebea" : PAINT[wall], p = painted.get(hex) ?? new Pile(three), e = 0.01;
      p.lift = lift;
      painted.set(hex, p);
      for (const w of walls) for (const [x0, x1, y0, y1] of [[r.x, r.x + e, r.y, r.y + r.d], [r.x + r.w - e, r.x + r.w, r.y, r.y + r.d], [r.x, r.x + r.w, r.y, r.y + e], [r.x, r.x + r.w, r.y + r.d - e, r.y + r.d]]) {
        const near = 0.02, wide = x1 - x0 > y1 - y0;
        if (wide ? w.y1 < y0 - near || w.y0 > y1 + near : w.x1 < x0 - near || w.x0 > x1 + near) continue;
        solid(p, "render", wide ? Math.max(x0, w.x0) : x0, wide ? Math.min(x1, w.x1) : x1, wide ? y0 : Math.max(y0, w.y0), wide ? y1 : Math.min(y1, w.y1), w.z0, w.z1);
      }
    }
    for (const w of walls) solid(pile, "render", w.x0, w.x1, w.y0, w.y1, index && w.z0 < 0.01 ? under : w.z0, w.z1);
    for (const o of d.openings) {
      const r = openingRect(d, o);
      if (!r) continue;
      const flat = r.x1 - r.x0 > r.y1 - r.y0, [cx, cy] = [(r.x0 + r.x1) / 2, (r.y0 + r.y1) / 2], t = 0.03, top = Math.min(d.height, o.sill + o.height);
      if (o.kind === "window") solid(pile, "glass", flat ? r.x0 : cx - 0.01, flat ? r.x1 : cx + 0.01, flat ? cy - 0.01 : r.y0, flat ? cy + 0.01 : r.y1, o.sill, top);
      else solid(pile, "worktop", r.x0, r.x1, r.y0, r.y1, under, 0);
      const jamb = (a0: number, a1: number, z0: number, z1: number) => solid(pile, "white", flat ? r.x0 + a0 : cx - t, flat ? r.x0 + a1 : cx + t, flat ? cy - t : r.y0 + a0, flat ? cy + t : r.y0 + a1, z0, z1), len = flat ? r.x1 - r.x0 : r.y1 - r.y0;
      jamb(0, 0.05, o.sill, top);
      jamb(len - 0.05, len, o.sill, top);
      jamb(0.05, len - 0.05, top - 0.05, top);
      if (o.kind === "window") jamb(0.05, len - 0.05, o.sill, o.sill + 0.05);
    }
  }
  const add = (p: Pile, m?: T.Material) => {
    for (const mesh of p.meshes(matters)) {
      const old = mesh.geometry;
      mesh.geometry = mergeVertices(old, 1e-3);
      old.dispose();
      if (m) mesh.material = m;
      // Quick Look refuse les matières à deux faces.
      (mesh.material as T.Material).side = three.FrontSide;
      group.add(mesh);
    }
  };
  add(pile);
  const crown = what === ROOF ? roof3d(three, house) : null;
  if (crown) {
    crown.lift -= low;
    add(crown);
  }
  for (const [hex, p] of painted) add(p, paint(hex));
  await matters.ready();
  const one = allRooms(house).find((r) => r.id === roomId), area = one ? { x0: one.x, x1: one.x + one.w, y0: one.y, y1: one.y + one.d } : bounds(floors[0].data.rooms.length ? floors[0].data : house);
  const inner = new three.Group();
  inner.add(...group.children);
  inner.position.set(-(area.x0 + area.x1) / 2, roomId == null ? 0.05 : 0, -(area.y0 + area.y1) / 2);
  group.add(inner);
  if (roomId == null) group.scale.setScalar(TABLE);
  return {
    group,
    dispose: () => {
      group.traverse((o) => { const m = o as T.Mesh; m.geometry?.dispose(); if (m.material) (m.material as T.Material).dispose(); });
      matters.dispose();
    },
  };
}

/** Fichier pour Quick Look, la réalité augmentée intégrée à l'iPhone et à l'iPad. */
export async function arFile(d: DrawingData, what: string | null): Promise<Blob> {
  const roomId = what === ROOF ? null : what;
  const three = await import("three"), { USDZExporter } = await import("three/examples/jsm/exporters/USDZExporter.js");
  const { group, dispose } = await arModel(three, d, what);
  group.updateMatrixWorld(true);
  const bytes = await new USDZExporter().parseAsync(group, { quickLookCompatible: true, maxTextureSize: roomId ? 1024 : 512 });
  dispose();
  return new Blob([bytes as BlobPart], { type: "model/vnd.usdz+zip" });
}

type Xr = { isSessionSupported: (m: string) => Promise<boolean>; requestSession: (m: string, o: object) => Promise<XRSession> };
const xr = () => (navigator as unknown as { xr?: Xr }).xr;
export async function arSupport(): Promise<"file" | "live" | null> {
  // Application iPhone : Quick Look ouvert par native-shell. Application Android : pas de réalité augmentée dans une page.
  if (isNative()) return isIosApp() ? "file" : null;
  if (document.createElement("a").relList.supports("ar")) return "file";
  return (await xr()?.isSessionSupported("immersive-ar").catch(() => false)) ? "live" : null;
}

/** Réalité augmentée dans la page (Chrome sur Android) : un cercle suit le sol, on touche l'écran pour poser. */
export async function arLive(d: DrawingData, what: string | null, onEnd: () => void) {
  const roomId = what === ROOF ? null : what;
  const bar = document.createElement("div");
  bar.className = "fixed inset-0 z-50 flex flex-col justify-end gap-2 p-4 pb-8";
  const hint = Object.assign(document.createElement("p"), { className: "mx-auto rounded-md bg-paper px-3 py-1.5 text-sm", textContent: roomId ? "Visez le sol et bougez doucement le téléphone." : "Visez une table et bougez doucement le téléphone." });
  const row = Object.assign(document.createElement("div"), { className: "mx-auto flex gap-2" });
  const make = (text: string, act: () => void) => {
    const b = Object.assign(document.createElement("button"), { type: "button", className: "rounded-md border border-line bg-paper px-4 py-2 text-sm", textContent: text });
    b.addEventListener("click", act);
    // Toucher un bouton ne doit pas aussi déplacer le modèle.
    b.addEventListener("beforexrselect", (e) => e.preventDefault());
    row.append(b);
  };
  bar.append(hint, row);
  document.body.append(bar);
  let session: XRSession;
  try {
    // Demandée tout de suite : le navigateur l'exige dans la foulée du geste de la personne.
    session = await xr()!.requestSession("immersive-ar", { requiredFeatures: ["hit-test"], optionalFeatures: ["dom-overlay"], domOverlay: { root: bar } });
  } catch (e) {
    bar.remove();
    throw e;
  }
  const three = await import("three"), { group, dispose } = await arModel(three, d, what);
  const renderer = new three.WebGLRenderer({ antialias: true, alpha: true }), scene = new three.Scene(), camera = new three.PerspectiveCamera();
  renderer.xr.enabled = true;
  renderer.xr.setReferenceSpaceType("local");
  renderer.toneMapping = three.NeutralToneMapping;
  renderer.shadowMap.enabled = true;
  const pmrem = new three.PMREMGenerator(renderer), env = pmrem.fromScene(new RoomEnvironment(), 0.04), size = roomId ? 6 : 0.6;
  scene.environment = env.texture;
  scene.environmentIntensity = 0.8;
  const sun = new three.DirectionalLight("#ffffff", 1.6);
  sun.position.set(size * 0.4, size, size * 0.3);
  sun.castShadow = true;
  sun.shadow.mapSize.set(1024, 1024);
  Object.assign(sun.shadow.camera, { left: -size, right: size, top: size, bottom: -size, near: 0.01, far: size * 3 });
  const floor = new three.Mesh(new three.PlaneGeometry(size * 2, size * 2).rotateX(-Math.PI / 2), new three.ShadowMaterial({ opacity: 0.3 }));
  floor.receiveShadow = true;
  const placed = new three.Group(), ring = new three.Mesh(new three.RingGeometry(size * 0.02, size * 0.028, 32).rotateX(-Math.PI / 2), new three.MeshBasicMaterial({ color: "#ffffff" }));
  placed.add(group, floor, sun, sun.target);
  placed.visible = ring.visible = false;
  scene.add(placed, ring);
  make("Tourner", () => { placed.rotation.y += Math.PI / 12; });
  make("Quitter", () => void session.end());
  let hits: XRHitTestSource | undefined = undefined;
  session.addEventListener("select", () => {
    if (!ring.visible) return;
    if (!placed.visible) {
      // Au premier essai, le modèle fait face à la personne.
      const eye = new three.Vector3().setFromMatrixPosition(renderer.xr.getCamera().matrixWorld);
      placed.rotation.y = Math.atan2(eye.x - ring.position.x, eye.z - ring.position.z);
      hint.textContent = "Touchez ailleurs pour déplacer.";
    }
    placed.position.copy(ring.position);
    placed.visible = true;
  });
  session.addEventListener("end", () => {
    renderer.setAnimationLoop(null);
    hits?.cancel();
    dispose();
    env.dispose();
    pmrem.dispose();
    renderer.dispose();
    bar.remove();
    onEnd();
  });
  await renderer.xr.setSession(session);
  hits = await session.requestHitTestSource?.({ space: await session.requestReferenceSpace("viewer") });
  renderer.setAnimationLoop((_, frame) => {
    const space = renderer.xr.getReferenceSpace(), pose = frame && hits && space ? frame.getHitTestResults(hits)[0]?.getPose(space) : undefined;
    ring.visible = !!pose;
    if (pose) {
      const p = pose.transform.position;
      ring.position.set(p.x, p.y, p.z);
      if (!placed.visible) hint.textContent = "Touchez l'écran pour poser ici.";
    }
    renderer.render(scene, camera);
  });
}
