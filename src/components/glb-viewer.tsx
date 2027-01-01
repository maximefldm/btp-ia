"use client";
import { useCallback, useState } from "react";
import type * as THREE from "three";
import { ThreeView, UserError, type View3D } from "./three-view";
import { fileBytes, paint } from "./to-takeoff";
import { WalkWorld } from "@/lib/walk";

const n2 = (n: number) => n.toLocaleString("fr-FR", { maximumFractionDigits: 2 });

/** Maquette GLB (SketchUp, Blender, Revit, scan 3D) avec ses matières : navigation et visite à pied. */
export function GlbViewer({ documentId, name }: { documentId: string; name: string }) {
  const [size, setSize] = useState<number[] | null>(null);
  const build = useCallback(async (v: View3D) => {
    const { THREE: T, scene, renderer } = v;
    await paint();
    const [{ GLTFLoader }, { MeshoptDecoder }, { RoomEnvironment }, bytes] = await Promise.all([
      import("three/examples/jsm/loaders/GLTFLoader.js"),
      import("three/examples/jsm/libs/meshopt_decoder.module.js"),
      import("three/examples/jsm/environments/RoomEnvironment.js"),
      fileBytes(documentId),
    ]);
    let model: THREE.Object3D;
    try {
      // Un fichier déposé ne doit rien aller chercher ailleurs : seules ses propres images sont lues.
      const manager = new T.LoadingManager();
      manager.setURLModifier((url) => (/^(blob|data):/.test(url) ? url : "data:,"));
      model = (await new GLTFLoader(manager).setMeshoptDecoder(MeshoptDecoder).parseAsync(bytes, "")).scene;
    } catch (e) {
      console.error("[glb]", e);
      throw new UserError(/draco/i.test(String(e)) ? "Cette maquette est compressée (Draco). Exportez-la en GLB sans compression." : "Cette maquette ne s'ouvre pas. Exportez-la à nouveau en GLB.");
    }
    if (v.closed()) return;
    const air = new T.PMREMGenerator(renderer), room = new RoomEnvironment();
    const env = air.fromScene(room, 0.04);
    air.dispose();
    room.dispose();
    scene.environment = env.texture;
    scene.environmentIntensity = 0.5;
    renderer.toneMapping = T.ACESFilmicToneMapping;
    scene.add(model);
    model.updateMatrixWorld(true);
    const box = new T.Box3().setFromObject(model);
    if (box.isEmpty()) throw new UserError("Cette maquette ne contient aucune forme à afficher.");
    v.fit(box);
    setSize(box.getSize(new T.Vector3()).toArray());

    v.offerWalk({
      enter: () => {
        const out: number[] = [], p = new T.Vector3();
        model.traverse((o) => {
          const m = o as THREE.Mesh, pos = m.geometry?.attributes.position;
          if (!m.isMesh || !pos || out.length > 27_000_000) return;
          const index = m.geometry.index, n = index ? index.count : pos.count;
          for (let i = 0; i < n - (n % 3); i++) {
            p.fromBufferAttribute(pos, index ? index.getX(i) : i).applyMatrix4(m.matrixWorld);
            out.push(p.x, p.y, p.z);
          }
        });
        const triangles = new Float32Array(out), area = { x0: box.min.x, x1: box.max.x, z0: box.min.z, z1: box.max.z }, level = { y0: box.min.y - 0.5, y1: box.min.y + 1.2 };
        const solid = new WalkWorld(triangles, null).findStart(area, level), ground = solid ? null : box.min.y;
        const start = solid ?? new WalkWorld(triangles, ground).findStart(area, level);
        return start && { triangles, ground, start, yaw: Math.atan2(start.x - (area.x0 + area.x1) / 2, start.z - (area.z0 + area.z1) / 2) };
      },
      leave: () => {},
    });
    return () => env.dispose();
  }, [documentId]);
  return (
    <div className="space-y-2">
      <ThreeView build={build} label={`Maquette 3D ${name}`} className="h-[70vh]" />
      {size && <p className="text-xs text-muted">Taille : {n2(size[0])} m × {n2(size[2])} m, hauteur {n2(size[1])} m.{Math.max(...size) > 2000 || Math.max(...size) < 0.5 ? " Ces dimensions paraissent anormales : vérifiez l'unité choisie à l'export." : ""}</p>}
    </div>
  );
}
