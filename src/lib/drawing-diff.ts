import type { DrawingData } from "./drawing";

export interface PlanChange { roomId: string | null; text: string }
const m = (n: number) => `${n.toLocaleString("fr-FR", { maximumFractionDigits: 2 })} m`;

/** Ce qui a changé entre deux versions d'un plan : pièces, ouvertures, hauteur. Les meubles et les couleurs ne comptent pas. */
export function planChanges(before: DrawingData, after: DrawingData): PlanChange[] {
  const out: PlanChange[] = [];
  for (const r of after.rooms) {
    const old = before.rooms.find((x) => x.id === r.id);
    if (!old) { out.push({ roomId: r.id, text: `Pièce ajoutée : ${r.name}, ${m(r.w)} × ${m(r.d)}` }); continue; }
    if (old.name !== r.name) out.push({ roomId: r.id, text: `« ${old.name} » s'appelle maintenant « ${r.name} »` });
    if (Math.abs(old.w - r.w) > 0.005 || Math.abs(old.d - r.d) > 0.005) out.push({ roomId: r.id, text: `${r.name} : ${m(old.w)} × ${m(old.d)} devient ${m(r.w)} × ${m(r.d)}` });
    for (const kind of ["door", "window"] as const) {
      const shape = (d: DrawingData) => d.openings.filter((o) => o.roomId === r.id && o.kind === kind).map((o) => `${o.side}${o.offset}/${o.width}/${o.height}/${o.sill}`).sort();
      const a = shape(before), b = shape(after);
      if (a.length !== b.length) out.push({ roomId: r.id, text: `${r.name} : ${a.length} ${kind === "door" ? "porte(s)" : "fenêtre(s)"} avant, ${b.length} maintenant` });
      else if (a.join() !== b.join()) out.push({ roomId: r.id, text: `${r.name} : ${kind === "door" ? "porte" : "fenêtre"} déplacée ou redimensionnée` });
    }
  }
  for (const r of before.rooms) if (!after.rooms.some((x) => x.id === r.id)) out.push({ roomId: null, text: `Pièce retirée : ${r.name}` });
  if (Math.abs(before.height - after.height) > 0.005) out.push({ roomId: null, text: `Hauteur : ${m(before.height)} devient ${m(after.height)}` });
  return out;
}
