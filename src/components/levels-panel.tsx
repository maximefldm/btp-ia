"use client";
import { useMemo, useState } from "react";
import clsx from "clsx";
import { drawingDataAction } from "@/app/_actions/trades";
import { COVERS, LIMITS, ROOFS, type CoverKind, type DrawingData, type RoofKind } from "@/lib/drawing";
import { addBasement, addFloor, houseNotes, levelCount, mergeDrawing, moveLevel, removeLevel, renameLevel, storeys, withoutItems } from "@/lib/levels";
import { roofQuantities } from "@/lib/roof";

const box = "w-full rounded-md border border-line bg-paper px-2 py-1.5 text-sm";
const button = "press rounded-md border border-line bg-paper px-2.5 py-1.5 text-sm disabled:opacity-40";
const f = (n: number) => n.toLocaleString("fr-FR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const mark = () => `n${crypto.randomUUID().slice(0, 8)}`;

/** Étages et toit de la maison : ajouter, renommer, aligner, réunir avec un autre plan. */
export function LevelsPanel({ id, house, level, plans, name, change, goTo, onAdded }: { id: string; house: DrawingData; level: number; plans: { id: string; name: string }[]; name: string; change: (fn: (d: DrawingData) => DrawingData) => void; goTo: (k: number) => void; onAdded: (k: number) => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [said, setSaid] = useState<string | null>(null);
  const floors = useMemo(() => storeys(house), [house]), notes = floors.flatMap((l) => houseNotes(withoutItems(house), l.index)), full = floors.length >= LIMITS.levels, here = floors[level];
  const drawn = here.data.rooms.length > 0, corner = drawn ? [Math.min(...here.data.rooms.map((r) => r.x)), Math.min(...here.data.rooms.map((r) => r.y))] : [0, 0];
  const surface = useMemo(() => roofQuantities(house), [house]);
  const merge = async (other: string) => {
    setBusy(true);
    setError(null);
    setSaid(null);
    const r = await drawingDataAction(other).catch(() => ({ error: "Ce plan ne s'ouvre pas : réessayez." }) as Awaited<ReturnType<typeof drawingDataAction>>);
    setBusy(false);
    if (!r.data || !r.name) return setError(r.error ?? "Ce plan ne s'ouvre pas : réessayez.");
    if (!r.data.rooms.length) return setError("Ce plan est vide.");
    if (levelCount(house) + levelCount(r.data) > LIMITS.levels) return setError(`${LIMITS.levels} niveaux au maximum.`);
    const { data, name: title } = r, prefix = mark();
    change((d) => mergeDrawing(d, name, data, title, prefix));
    setSaid(`« ${title} » est copié dans ce plan. L'original reste dans la liste : supprimez-le s'il ne sert plus.`);
    onAdded(level);
  };
  return (
    <div className="space-y-3">
      <ul className="space-y-1.5">
        {[...floors].reverse().map((l) => (
          <li key={l.index} className={clsx("flex items-center gap-2 rounded-lg border p-1.5", l.index === level ? "border-brand" : "border-line")}>
            <input aria-label={`Nom du niveau ${l.index + 1}`} className="min-w-0 flex-1 rounded-md bg-transparent px-1.5 py-1 text-sm font-medium" maxLength={80} value={l.name} onFocus={() => { if (l.index !== level) goTo(l.index); }} onChange={(e) => change((d) => renameLevel(d, l.index, e.target.value))} />
            <span className="shrink-0 text-xs tabular-nums text-muted">{f(l.data.rooms.reduce((s, r) => s + r.w * r.d, 0))} m²</span>
            {floors.length > 1 && <button type="button" aria-label={`Supprimer ${l.name}`} className="press px-2 text-muted hover:text-danger" onClick={() => { change((d) => removeLevel(d, l.index)); goTo(0); }}>×</button>}
          </li>
        ))}
      </ul>
      <div className="flex flex-wrap gap-2">
        <button type="button" className={button} disabled={full || !floors.at(-1)!.data.rooms.length} onClick={() => { const p = mark(); change((d) => addFloor(d, p)); onAdded(floors.length); }}>+ Étage</button>
        <button type="button" className={button} disabled={full || !floors[0].data.rooms.length} onClick={() => { const p = mark(); change((d) => addBasement(d, p)); onAdded(0); }}>+ Sous-sol</button>
      </div>
      <p className="text-xs text-muted">Le nouvel étage reprend les murs extérieurs, avec un escalier, un palier et des chambres proposés. Tout se modifie ensuite.</p>
      {plans.length > 0 && (
        <label className="block"><span className="mb-1 block text-xs text-muted">Réunir avec un autre plan</span>
          <select className={box} value="" disabled={busy || full} onChange={(e) => void merge(e.target.value)}><option value="">{busy ? "Ouverture…" : "Choisir l'autre niveau…"}</option>{plans.filter((p) => p.id !== id).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select>
        </label>
      )}
      {said && <p role="status" className="text-xs text-ink-2">{said}</p>}
      {error && <p role="alert" className="text-xs text-danger">{error}</p>}
      {floors.length > 1 && drawn && (
        <fieldset className="space-y-1">
          <legend className="text-xs text-muted">Aligner {here.name} sur les autres niveaux</legend>
          <div className="grid grid-cols-4 gap-1.5">
            {([["←", "gauche", -0.05, 0], ["→", "droite", 0.05, 0], ["↑", "haut", 0, -0.05], ["↓", "bas", 0, 0.05]] as const).map(([sign, to, dx, dy]) => <button key={to} type="button" aria-label={`Décaler de 5 cm vers ${to === "gauche" || to === "droite" ? "la" : "le"} ${to}`} className={button} onClick={() => change((d) => moveLevel(d, level, dx, dy))}>{sign}</button>)}
          </div>
          <p className="text-xs text-muted">5 cm par appui. Coin du niveau : {f(corner[0])} et {f(corner[1])} m. En pointillé sur le plan : les pièces du dessous.</p>
        </fieldset>
      )}
      {notes.length > 0 && <ul className="space-y-0.5 text-xs text-warn">{notes.map((n) => <li key={n}>{n}</li>)}</ul>}
      <div className="space-y-2 border-t border-line pt-3">
        <label className="block"><span className="mb-1 block text-xs text-muted">Toit</span>
          <select className={box} value={house.roof?.kind ?? "flat"} onChange={(e) => { const kind = e.target.value; change((d) => ({ ...d, roof: kind === "flat" ? undefined : { pitch: 35, cover: "clay" as CoverKind, ...d.roof, kind: kind as RoofKind } })); onAdded(level); }}>
            <option value="flat">Toit plat</option>{Object.entries(ROOFS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
          </select>
        </label>
        {house.roof && (
          <>
            <label className="block"><span className="mb-1 block text-xs text-muted">Couverture</span>
              <select className={box} value={house.roof.cover} onChange={(e) => change((d) => ({ ...d, roof: { ...d.roof!, cover: e.target.value as CoverKind } }))}>{Object.entries(COVERS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
            </label>
            <div className="grid grid-cols-2 gap-2">
              <label className="block"><span className="mb-1 block text-xs text-muted">Pente</span>
                <select className={box} value={house.roof.pitch} onChange={(e) => change((d) => ({ ...d, roof: { ...d.roof!, pitch: Number(e.target.value) } }))}>{[...new Set([15, 20, 25, 30, 35, 40, 45, 50, 55, 60, house.roof.pitch])].sort((a, b) => a - b).map((p) => <option key={p} value={p}>{p}° ({Math.round(Math.tan((p * Math.PI) / 180) * 100)} %)</option>)}</select>
              </label>
              <label className="block"><span className="mb-1 block text-xs text-muted">Faîtage</span>
                <select className={box} value={house.roof.along ?? ""} onChange={(e) => change((d) => ({ ...d, roof: { ...d.roof!, along: (e.target.value || undefined) as "x" | "y" | undefined } }))}><option value="">Automatique</option><option value="x">Gauche à droite</option><option value="y">Haut en bas</option></select>
              </label>
            </div>
            {surface && <p className="text-xs text-muted">{f(surface.area)} m² de couverture, débords compris.</p>}
          </>
        )}
      </div>
    </div>
  );
}
