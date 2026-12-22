"use client";
import { useCallback, useState } from "react";
import { ThreeView, UserError, type View3D } from "./three-view";
import { fileBytes, paint } from "./to-takeoff";
import { lasHeader, readLas } from "@/lib/survey";

const n2 = (n: number) => n.toLocaleString("fr-FR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** Nuage de points LAS ou LAZ : navigation et mesure entre deux points. */
export function CloudViewer({ documentId, name }: { documentId: string; name: string }) {
  const [info, setInfo] = useState<{ count: number; kept: number; colored: boolean; size: number[] } | null>(null);
  const [marks, setMarks] = useState<{ x: number; y: number; z: number }[]>([]);
  const build = useCallback(async (v: View3D) => {
    const { THREE: T, scene, camera, canvas } = v;
    await paint();
    const buf = await fileBytes(documentId);
    let h: ReturnType<typeof lasHeader>, cloud: ReturnType<typeof readLas>;
    try {
      h = lasHeader(buf);
      if (!h.count) throw new Error("vide");
      if (h.compressed) {
        const { createLazPerf } = await import("laz-perf");
        const wasm = new URL("laz-perf/lib/web/laz-perf.wasm", import.meta.url).toString();
        const L = await createLazPerf({ locateFile: () => wasm });
        const file = L._malloc(buf.byteLength), point = L._malloc(h.recordLength);
        const zip = new L.LASZip();
        try {
          L.HEAPU8.set(new Uint8Array(buf), file);
          zip.open(file, buf.byteLength);
          let view = new DataView(L.HEAPU8.buffer);
          cloud = readLas(h, () => {
            zip.getPoint(point);
            // La mémoire du décodeur peut être agrandie, donc déplacée, en cours de route.
            if (view.buffer !== L.HEAPU8.buffer) view = new DataView(L.HEAPU8.buffer);
            return { view, at: point };
          });
        } finally {
          zip.delete();
          L._free(file);
          L._free(point);
        }
      } else {
        const view = new DataView(buf);
        cloud = readLas(h, (i) => ({ view, at: h.dataOffset + i * h.recordLength }));
      }
    } catch (e) {
      console.error("[las]", e);
      throw new UserError("Ce nuage de points ne s'ouvre pas. Le fichier est peut-être incomplet.");
    }
    const g = new T.BufferGeometry();
    g.setAttribute("position", new T.BufferAttribute(cloud.position, 3));
    g.setAttribute("color", new T.BufferAttribute(cloud.color, 3));
    scene.add(new T.Points(g, new T.PointsMaterial({ size: 2, sizeAttenuation: false, vertexColors: true })));
    g.computeBoundingBox();
    v.fit(g.boundingBox!);
    const size = h.max.map((x, i) => x - h.min[i]);
    setInfo({ count: h.count, kept: cloud.kept, colored: cloud.colored, size });

    const line = new T.Line(new T.BufferGeometry(), new T.LineBasicMaterial({ color: "#b91c1c", depthTest: false }));
    const dots = new T.Points(new T.BufferGeometry(), new T.PointsMaterial({ size: 9, sizeAttenuation: false, color: "#b91c1c", depthTest: false }));
    line.renderOrder = dots.renderOrder = 1;
    line.frustumCulled = dots.frustumCulled = false;
    scene.add(line, dots);
    let picked: InstanceType<typeof T.Vector3>[] = [];
    let down = { x: 0, y: 0 };
    const press = (e: PointerEvent) => { down = { x: e.clientX, y: e.clientY }; };
    const projected = new T.Vector3();
    const click = (e: PointerEvent) => {
      if (Math.hypot(e.clientX - down.x, e.clientY - down.y) > 5) return;
      const r = canvas.getBoundingClientRect();
      const [px, py] = [e.clientX - r.left, e.clientY - r.top];
      // Le point le plus proche de l'œil parmi ceux situés à moins de 8 pixels du clic.
      let best = -1, depth = Infinity;
      for (let i = 0; i < cloud.position.length; i += 3) {
        projected.fromArray(cloud.position, i).project(camera);
        if (projected.z > 1 || projected.z >= depth) continue;
        const dx = ((projected.x + 1) / 2) * r.width - px, dy = ((1 - projected.y) / 2) * r.height - py;
        if (dx * dx + dy * dy < 64) { best = i; depth = projected.z; }
      }
      if (best < 0) return;
      picked = [...(picked.length === 2 ? [] : picked), new T.Vector3().fromArray(cloud.position, best)];
      line.geometry.dispose();
      line.geometry = new T.BufferGeometry().setFromPoints(picked);
      dots.geometry.dispose();
      dots.geometry = new T.BufferGeometry().setFromPoints(picked);
      setMarks(picked.map((p) => ({ x: p.x, y: p.y, z: p.z })));
      v.draw();
    };
    canvas.addEventListener("pointerdown", press);
    canvas.addEventListener("pointerup", click);
    return () => {
      canvas.removeEventListener("pointerdown", press);
      canvas.removeEventListener("pointerup", click);
    };
  }, [documentId]);
  const [a, b] = marks;
  return (
    <div className="space-y-2">
      <div className="relative">
        <ThreeView build={build} label={`Nuage de points ${name}`} />
        {!info && <p role="status" className="pointer-events-none absolute left-3 top-3 rounded-md bg-paper px-2 py-1 text-sm text-muted">Ouverture du nuage de points…</p>}
      </div>
      {info && (
        <>
          <p role="status" className="text-sm">{b ? <>Distance : <strong className="tabular-nums">{n2(Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z))} m</strong> · à plat {n2(Math.hypot(b.x - a.x, b.z - a.z))} m · dénivelé {n2(Math.abs(b.y - a.y))} m</> : a ? "Touchez un deuxième point." : "Touchez deux points pour mesurer la distance."}</p>
          <p className="text-xs text-muted">{info.count.toLocaleString("fr-FR")} points{info.kept < info.count ? `, ${info.kept.toLocaleString("fr-FR")} affichés` : ""}. Emprise {n2(info.size[0])} × {n2(info.size[1])} m, hauteur {n2(info.size[2])} m. {info.colored ? "" : "Couleurs selon l'altitude. "}Le fichier est supposé en mètres.</p>
        </>
      )}
    </div>
  );
}
