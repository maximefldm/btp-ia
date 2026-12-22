"use client";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type * as THREE from "three";
import { ThreeView, UserError, type View3D } from "./three-view";
import { ToTakeoff, fileBytes, paint } from "./to-takeoff";
import { WalkWorld } from "@/lib/walk";
import { ifcTotals, ifcTypeLabel, readIfc, type IfcModel } from "@/lib/ifc";

const n2 = (n: number) => n.toLocaleString("fr-FR", { maximumFractionDigits: 2 });

/** Maquette BIM : navigation, étages, identification d'un élément et quantités fournies par la maquette. */
export function IfcViewer({ documentId, name, canTakeoff }: { documentId: string; name: string; canTakeoff: boolean }) {
  const [model, setModel] = useState<IfcModel | null>(null);
  const [storey, setStorey] = useState("");
  const [hidden, setHidden] = useState<Set<string>>(new Set());
  const [picked, setPicked] = useState<number | null>(null);
  const [chosen, setChosen] = useState<Set<string>>(new Set());
  const show = useRef<((m: IfcModel, visible: Set<number>, picked: number | null) => void) | null>(null);
  const [ready, setReady] = useState(false);
  const from = useRef<{ storey: string; again: () => void }>({ storey: "", again: () => {} });
  const walking = useRef(false);

  const build = useCallback(async (v: View3D) => {
    const { THREE: T, scene, camera, canvas } = v;
    await paint();
    const [C, bytes] = await Promise.all([import("web-ifc"), fileBytes(documentId)]);
    let m: IfcModel;
    try {
      const api = new C.IfcAPI();
      const wasm = new URL("web-ifc/web-ifc.wasm", import.meta.url).toString();
      await api.Init(() => wasm, true);
      m = readIfc(api, C, new Uint8Array(bytes));
    } catch (e) {
      console.error("[ifc]", e);
      throw new UserError("Cette maquette ne s'ouvre pas. Demandez un export IFC2x3 ou IFC4 à l'architecte.");
    }
    if (!m.parts.length) throw new UserError("Cette maquette ne contient aucune forme à afficher.");
    let group = new T.Group();
    let meshes: { mesh: THREE.Mesh; owner: Uint32Array }[] = [];
    const drop = () => {
      group.traverse((o) => {
        const x = o as THREE.Mesh;
        x.geometry?.dispose();
        (x.material as THREE.Material | undefined)?.dispose();
      });
      scene.remove(group);
    };
    show.current = (model, visible, pick) => {
      drop();
      group = new T.Group();
      meshes = [];
      // Un seul objet par couleur : une maquette de plusieurs milliers d'éléments reste fluide.
      const by = new Map<string, IfcModel["parts"]>();
      for (const p of model.parts) if (visible.has(p.element)) {
        const k = p.element === pick ? "pick" : `${p.color}-${p.opacity}`;
        const list = by.get(k);
        if (list) list.push(p);
        else by.set(k, [p]);
      }
      for (const [k, list] of by) {
        const vertices = list.reduce((s, p) => s + p.position.length, 0), faces = list.reduce((s, p) => s + p.index.length, 0);
        const position = new Float32Array(vertices), normal = new Float32Array(vertices), index = new Uint32Array(faces), owner = new Uint32Array(faces / 3);
        let a = 0, b = 0;
        for (const p of list) {
          position.set(p.position, a);
          normal.set(p.normal, a);
          for (let i = 0; i < p.index.length; i++) index[b + i] = p.index[i] + a / 3;
          owner.fill(p.element, b / 3, (b + p.index.length) / 3);
          a += p.position.length;
          b += p.index.length;
        }
        const g = new T.BufferGeometry();
        g.setAttribute("position", new T.BufferAttribute(position, 3));
        g.setAttribute("normal", new T.BufferAttribute(normal, 3));
        g.setIndex(new T.BufferAttribute(index, 1));
        const { color, opacity } = list[0];
        const mesh = new T.Mesh(g, new T.MeshStandardMaterial({ color: k === "pick" ? "#2563eb" : color, transparent: k !== "pick" && opacity < 1, opacity: k === "pick" ? 1 : opacity, side: T.DoubleSide, roughness: 0.9 }));
        meshes.push({ mesh, owner });
        group.add(mesh);
      }
      scene.add(group);
      v.draw();
    };
    show.current(m, new Set(m.elements.map((e) => e.id)), null);
    v.fit(new T.Box3().setFromObject(group));

    walking.current = false;
    let soil: THREE.Mesh | null = null;
    v.offerWalk({
      enter: () => {
        // Portes ouvertes : elles n'arrêtent pas et ne sont pas dessinées. Le reste du bâtiment est entier, quel que soit le filtre.
        const kept = new Set(m.elements.filter((e) => !e.type.startsWith("IFCDOOR")).map((e) => e.id));
        const pack = (parts: IfcModel["parts"]) => {
          const out = new Float32Array(parts.reduce((s, p) => s + p.index.length * 3, 0));
          let n = 0;
          for (const p of parts) for (const i of p.index) for (let k = 0; k < 3; k++) out[n++] = p.position[i * 3 + k];
          return out;
        };
        const triangles = pack(m.parts.filter((p) => kept.has(p.element)));
        const span = (parts: IfcModel["parts"]) => {
          const s = { x0: Infinity, x1: -Infinity, y0: Infinity, y1: -Infinity, z0: Infinity, z1: -Infinity };
          for (const { position: p } of parts) for (let i = 0; i < p.length; i += 3) {
            s.x0 = Math.min(s.x0, p[i]); s.x1 = Math.max(s.x1, p[i]);
            s.y0 = Math.min(s.y0, p[i + 1]); s.y1 = Math.max(s.y1, p[i + 1]);
            s.z0 = Math.min(s.z0, p[i + 2]); s.z1 = Math.max(s.z1, p[i + 2]);
          }
          return s;
        };
        // Niveau de départ : l'étage affiché, sinon le rez-de-chaussée (altitude la plus proche de zéro).
        const levels = m.storeys.filter((s) => m.elements.some((e) => e.storey === s.id));
        const street = [...levels].sort((a, b) => Math.abs(a.elevation) - Math.abs(b.elevation))[0]?.id;
        const at = levels.find((s) => String(s.id) === from.current.storey)?.id ?? street;
        const of = (keep: (type: string) => boolean) => {
          const ids = new Set(m.elements.filter((e) => (at == null || e.storey === at) && keep(ifcTypeLabel(e.type))).map((e) => e.id));
          return m.parts.filter((p) => ids.has(p.element));
        };
        const walls = of((t) => t.startsWith("Murs") || t === "Poteaux");
        const area = span(walls.length ? walls : of(() => true));
        const level = { y0: area.y0 - 0.5, y1: area.y0 + 0.6 };
        // Une maquette sans dalle se visite quand même, sur un sol au pied des murs.
        const solid = new WalkWorld(triangles, null).findStart(area, level);
        const ground = !solid || at === street ? area.y0 : null;
        const start = solid ?? new WalkWorld(triangles, ground).findStart(area, level);
        if (!start) return null;
        walking.current = true;
        if (!solid) {
          soil = new T.Mesh(new T.BoxGeometry(area.x1 - area.x0 + 20, 0.02, area.z1 - area.z0 + 20), new T.MeshStandardMaterial({ color: "#d8cbb8", roughness: 1 }));
          soil.position.set((area.x0 + area.x1) / 2, area.y0 - 0.02, (area.z0 + area.z1) / 2);
          scene.add(soil);
        }
        show.current?.(m, kept, null);
        return { triangles, ground, start, yaw: Math.atan2(start.x - (area.x0 + area.x1) / 2, start.z - (area.z0 + area.z1) / 2) };
      },
      leave: () => {
        walking.current = false;
        if (soil) {
          scene.remove(soil);
          soil.geometry.dispose();
          (soil.material as THREE.Material).dispose();
          soil = null;
        }
        from.current.again();
      },
    });

    const ray = new T.Raycaster();
    let down = { x: 0, y: 0 };
    const press = (e: PointerEvent) => { down = { x: e.clientX, y: e.clientY }; };
    const click = (e: PointerEvent) => {
      if (walking.current) return;
      if (Math.hypot(e.clientX - down.x, e.clientY - down.y) > 5) return; // c'était une rotation
      const r = canvas.getBoundingClientRect();
      ray.setFromCamera(new T.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, 1 - ((e.clientY - r.top) / r.height) * 2), camera);
      const hit = ray.intersectObjects(meshes.map((x) => x.mesh))[0];
      setPicked(hit?.faceIndex != null ? meshes.find((x) => x.mesh === hit.object)!.owner[hit.faceIndex] : null);
    };
    canvas.addEventListener("pointerdown", press);
    canvas.addEventListener("pointerup", click);
    setModel(m);
    setReady(true);
    return () => {
      canvas.removeEventListener("pointerdown", press);
      canvas.removeEventListener("pointerup", click);
      show.current = null;
      setReady(false);
    };
  }, [documentId]);

  const inStorey = useMemo(() => model?.elements.filter((e) => !storey || String(e.storey ?? "none") === storey) ?? [], [model, storey]);
  const totals = useMemo(() => ifcTotals(inStorey), [inStorey]);
  useEffect(() => {
    const again = () => {
      if (ready && model) show.current?.(model, new Set(inStorey.filter((e) => !hidden.has(ifcTypeLabel(e.type))).map((e) => e.id)), picked);
    };
    from.current = { storey, again };
    if (!walking.current) again();
  }, [ready, model, storey, inStorey, hidden, picked]);

  const flip = (set: Set<string>, k: string) => {
    const next = new Set(set);
    if (!next.delete(k)) next.add(k);
    return next;
  };
  const el = model?.elements.find((e) => e.id === picked);
  const level = model?.storeys.find((s) => String(s.id) === storey)?.name;
  const rows = totals.flatMap((t) => (t.measures.length ? t.measures.map((q) => ({ key: `${t.label}-${q.key}`, label: `${t.label} : ${q.label}`, unit: q.unit, quantity: q.value, source: `Somme de ${t.count - q.missing} élément(s) de la maquette${q.missing ? `, ${q.missing} sans cette quantité` : ""}` })) : [{ key: `${t.label}-u`, label: t.label, unit: "u", quantity: t.count, source: "Éléments comptés dans la maquette" }]));
  return (
    <div className="space-y-3">
      <div className="relative">
        <ThreeView build={build} label={`Maquette ${name}`} />
        {!model && <p role="status" className="pointer-events-none absolute left-3 top-3 rounded-md bg-paper px-2 py-1 text-sm text-muted">Ouverture de la maquette…</p>}
      </div>
      {model && (
        <>
          <div className="flex flex-wrap items-center gap-2 text-sm">
            {model.storeys.length > 0 && (
              <select aria-label="Étage affiché" value={storey} onChange={(e) => { setStorey(e.target.value); setPicked(null); }} className="rounded-md border border-line px-2 py-1.5">
                <option value="">Tout le bâtiment</option>
                {model.storeys.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                {model.elements.some((e) => e.storey == null) && <option value="none">Sans étage</option>}
              </select>
            )}
            <span className="text-muted">{inStorey.length} élément(s). Touchez un élément pour le reconnaître.</span>
          </div>
          {el && <p role="status" className="rounded-lg bg-accent-soft px-3 py-2 text-sm"><span className="font-medium">{ifcTypeLabel(el.type)}</span> {el.name} {[el.area != null && `${n2(el.area)} m²`, el.volume != null && `${n2(el.volume)} m³`, el.length != null && `${n2(el.length)} m`].filter(Boolean).join(" · ")}</p>}
          <div className="overflow-x-auto">
            <table className="w-full min-w-[460px] text-sm">
              <thead><tr className="text-left text-xs text-muted">{canTakeoff && <th className="w-16 font-medium">Métré</th>}<th className="font-medium">Élément</th><th className="text-right font-medium">Quantité</th><th className="pl-4 font-medium">Origine</th></tr></thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.key} className="border-t border-line align-top">
                    {canTakeoff && <td className="py-1.5"><input type="checkbox" aria-label={`Reprendre ${r.label}`} checked={chosen.has(r.key)} onChange={() => setChosen((s) => flip(s, r.key))} /></td>}
                    <td className="py-1.5">{r.label}</td>
                    <td className="py-1.5 text-right tabular-nums">{n2(r.quantity)} {r.unit}</td>
                    <td className="py-1.5 pl-4 text-xs text-muted">{r.source}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {canTakeoff && <ToTakeoff documentId={documentId} items={rows.filter((r) => chosen.has(r.key)).map(({ label, unit, quantity, source }) => ({ label: level ? `${label} (${level})` : label, unit, quantity, source }))} />}
          <details className="text-sm">
            <summary className="cursor-pointer text-accent">Masquer des éléments</summary>
            <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1">{totals.map((t) => <label key={t.label} className="flex items-center gap-1.5"><input type="checkbox" checked={!hidden.has(t.label)} onChange={() => setHidden((s) => flip(s, t.label))} />{t.label} ({t.count})</label>)}</div>
          </details>
          <p className="text-xs text-muted">Les quantités viennent de la maquette : elles valent ce que son auteur y a mis. Comparez-les au plan avant de chiffrer.</p>
        </>
      )}
    </div>
  );
}
