import type * as THREE from "three";
import { bounds, wallBoxes, type DrawingData } from "@/lib/drawing";
import { ITEMS } from "@/lib/furniture";
import type { TwinTone } from "@/lib/twin";
import { UserError, type View3D } from "./three-view";

/** État d'une pièce tel que l'écran le montre : couleur, nom, chiffre, repères. */
export interface RoomLook { tone: TwinTone; name: string; figure: string; issues: number; devices: number; selected: boolean }
export type Looks = (drawingId: string, roomId: string) => RoomLook;

/** Couleur de chaque état : la même sur la maquette, le plan et la légende. */
export const TONE_VAR: Record<TwinTone, string> = { none: "--color-track", low: "--color-serie-2", mid: "--color-serie-1", high: "--color-serie-3", ok: "--color-serie-3", warn: "--color-serie-2", bad: "--color-danger-fill" };
const css = (name: string) => getComputedStyle(document.documentElement).getPropertyValue(name).trim();

/** Murs coupés à hauteur de poitrine : on voit l'intérieur de chaque pièce. */
const CUT = 1.15;
const GAP = 1.6;

function label(v: View3D) {
  const c = document.createElement("canvas");
  c.width = 512;
  c.height = 200;
  const map = new v.THREE.CanvasTexture(c);
  map.colorSpace = v.THREE.SRGBColorSpace;
  const sprite = new v.THREE.Sprite(new v.THREE.SpriteMaterial({ map, depthTest: false, sizeAttenuation: false }));
  sprite.renderOrder = 2;
  const write = (l: RoomLook) => {
    const g = c.getContext("2d")!;
    g.clearRect(0, 0, 512, 200);
    g.font = "600 52px system-ui, sans-serif";
    let name = l.name;
    while (name.length > 4 && g.measureText(name).width > 440) name = `${name.slice(0, -2).trimEnd()}…`;
    // L'étiquette n'est pas plus large que son texte : les petites pièces voisines restent lisibles.
    const wide = Math.max(g.measureText(name).width, l.figure.length * 44) + 56;
    g.fillStyle = l.selected ? css("--color-brand") : css("--color-paper");
    g.beginPath();
    g.roundRect(256 - wide / 2, 6, wide, 188, 40);
    g.fill();
    g.lineWidth = 6;
    g.strokeStyle = l.selected ? "#ffffff" : css(TONE_VAR[l.tone]);
    g.stroke();
    g.textAlign = "center";
    g.fillStyle = l.selected ? "#ffffff" : css("--color-ink");
    g.font = "600 52px system-ui, sans-serif";
    g.fillText(name, 256, 78, 470);
    g.font = "700 74px system-ui, sans-serif";
    g.fillText(l.figure, 256, 160, 470);
    map.needsUpdate = true;
  };
  return { sprite, write, free: () => map.dispose() };
}

/** Maquette du chantier. Rend `paint`, qui recolore sans reconstruire quand la date, la vue ou le choix changent. */
export function buildTwin(v: View3D, levels: { id: string; data: DrawingData }[], onPick: (drawingId: string, roomId: string) => void) {
  const { THREE: T, scene } = v;
  if (!levels.length) throw new UserError("Aucun plan à montrer.");
  const box = new T.Box3();
  const rooms: { drawingId: string; roomId: string; floor: THREE.Mesh<THREE.BoxGeometry, THREE.MeshStandardMaterial>; edge: THREE.LineSegments; tag: ReturnType<typeof label>; bad: THREE.Mesh; live: THREE.Mesh }[] = [];
  const wall = new T.MeshStandardMaterial({ color: "#8f9bb8", roughness: 0.9 });
  const thing = new T.MeshStandardMaterial({ color: "#b9c1d6", roughness: 0.95 });
  const brick = new T.BoxGeometry(1, 1, 1);
  const pin = new T.SphereGeometry(0.17, 20, 14);
  const badPin = new T.MeshStandardMaterial({ color: css("--color-danger"), emissive: css("--color-danger"), emissiveIntensity: 0.4 });
  const livePin = new T.MeshStandardMaterial({ color: css("--color-accent"), emissive: css("--color-accent"), emissiveIntensity: 0.4 });
  let y = 0;
  for (const level of levels) {
    const d = level.data, b = bounds(d), mates = levels.filter((l) => l.id === level.id).map((l) => bounds(l.data));
    // Deux plans séparés ne disent pas comment ils se superposent : chacun est centré. Les niveaux d'un même plan gardent leur place.
    b.x0 = Math.min(...mates.map((m) => m.x0)); b.x1 = Math.max(...mates.map((m) => m.x1)); b.y0 = Math.min(...mates.map((m) => m.y0)); b.y1 = Math.max(...mates.map((m) => m.y1));
    const ox = -(b.x0 + b.x1) / 2, oz = -(b.y0 + b.y1) / 2;
    const top = Math.min(CUT, d.height);
    const walls = wallBoxes(d).filter((w) => w.z0 < top);
    const solid = new T.InstancedMesh(brick, wall, walls.length);
    const m = new T.Matrix4();
    walls.forEach((w, i) => {
      const h = Math.min(w.z1, top) - w.z0;
      solid.setMatrixAt(i, m.makeScale(w.x1 - w.x0, h, w.y1 - w.y0).setPosition((w.x0 + w.x1) / 2 + ox, y + w.z0 + h / 2, (w.y0 + w.y1) / 2 + oz));
    });
    scene.add(solid);
    const kit = d.items.flatMap((i) => {
      const r = d.rooms.find((x) => x.id === i.roomId), def = ITEMS[i.kind];
      return r && !def.layer && (def.z ?? 0) < top ? [{ i, r, def }] : [];
    });
    const blocks = new T.InstancedMesh(brick, thing, kit.length);
    kit.forEach(({ i, r, def }, n) => {
      const z = def.z ?? 0, h = Math.min(def.h, top - z), turned = i.angle === 90 || i.angle === 270;
      blocks.setMatrixAt(n, m.makeScale((turned ? i.d : i.w) * 0.96, h, (turned ? i.w : i.d) * 0.96).setPosition(r.x + i.x + ox, y + z + h / 2 + 0.02, r.y + i.y + oz));
    });
    scene.add(blocks);
    for (const r of d.rooms) {
      const cx = r.x + r.w / 2 + ox, cz = r.y + r.d / 2 + oz;
      const floor = new T.Mesh(new T.BoxGeometry(r.w, 0.06, r.d), new T.MeshStandardMaterial({ roughness: 0.85 }));
      floor.position.set(cx, y - 0.02, cz);
      floor.userData = { drawingId: level.id, roomId: r.id };
      const edge = new T.LineSegments(new T.EdgesGeometry(new T.BoxGeometry(r.w, top, r.d)), new T.LineBasicMaterial({ color: "#ffffff", depthTest: false }));
      edge.position.set(cx, y + top / 2, cz);
      edge.renderOrder = 1;
      const tag = label(v);
      tag.sprite.position.set(cx, y + top + 0.45, cz);
      tag.sprite.userData = floor.userData;
      const bad = new T.Mesh(pin, badPin), live = new T.Mesh(pin, livePin);
      bad.position.set(cx + r.w / 2 - 0.35, y + top + 0.1, cz - r.d / 2 + 0.35);
      live.position.set(cx - r.w / 2 + 0.35, y + top + 0.1, cz - r.d / 2 + 0.35);
      scene.add(floor, edge, tag.sprite, bad, live);
      rooms.push({ drawingId: level.id, roomId: r.id, floor, edge, tag, bad, live });
    }
    box.union(new T.Box3(new T.Vector3(b.x0 + ox, y, b.y0 + oz), new T.Vector3(b.x1 + ox, y + top + 0.6, b.y1 + oz)));
    y += d.height + GAP;
  }
  v.fit(box, [0.4, 1, 0.62]);
  // La perspective grossit l'avant : la maquette est recentrée, puis rapprochée.
  const slide = box.getSize(new T.Vector3()).length() * 0.045;
  v.controls.target.z += slide;
  v.camera.position.z += slide;
  v.camera.position.lerp(v.controls.target, 0.1);
  v.controls.update();

  const ray = new T.Raycaster(), at = new T.Vector2();
  let down: { x: number; y: number } | null = null;
  const press = (e: PointerEvent) => { down = { x: e.clientX, y: e.clientY }; };
  const release = (e: PointerEvent) => {
    // Un glissement tourne la maquette, un toucher choisit une pièce.
    if (!down || Math.hypot(e.clientX - down.x, e.clientY - down.y) > 7) return;
    const r = v.canvas.getBoundingClientRect();
    at.set(((e.clientX - r.left) / r.width) * 2 - 1, 1 - ((e.clientY - r.top) / r.height) * 2);
    ray.setFromCamera(at, v.camera);
    const tag = ray.intersectObjects(rooms.map((x) => x.tag.sprite))[0];
    const hit = tag ?? ray.intersectObjects(rooms.map((x) => x.floor))[0];
    if (hit) onPick(hit.object.userData.drawingId, hit.object.userData.roomId);
  };
  v.canvas.addEventListener("pointerdown", press);
  v.canvas.addEventListener("pointerup", release);
  return {
    paint(looks: Looks) {
      // Étiquettes de taille fixe à l'écran : lisibles sur un téléphone comme sur un grand écran.
      const w = ((v.canvas.clientWidth < 500 ? 88 : 112) / (v.canvas.clientHeight || 500)) * 2 * Math.tan((v.camera.fov * Math.PI) / 360);
      for (const r of rooms) {
        const l = looks(r.drawingId, r.roomId);
        r.floor.material.color.set(css(TONE_VAR[l.tone]));
        r.edge.visible = l.selected;
        r.bad.visible = l.issues > 0;
        r.live.visible = l.devices > 0;
        r.tag.sprite.scale.set(w, w * 0.39, 1);
        r.tag.write(l);
      }
      v.draw();
    },
    free() {
      v.canvas.removeEventListener("pointerdown", press);
      v.canvas.removeEventListener("pointerup", release);
      rooms.forEach((r) => r.tag.free());
    },
  };
}
