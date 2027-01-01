import { COVERS, ROOFS, type DrawingData } from "./drawing";
import { storeys } from "./levels";

export interface PlanChange { roomId: string | null; text: string }
const m = (n: number) => `${n.toLocaleString("fr-FR", { maximumFractionDigits: 2 })} m`;

/** Ce qui a changé entre deux versions d'un plan : pièces, ouvertures, hauteur. Les meubles et les couleurs ne comptent pas. */
export function planChanges(before: DrawingData, after: DrawingData): PlanChange[] {
  const out: PlanChange[] = [], [was, now] = [storeys(before), storeys(after)], many = was.length > 1 || now.length > 1;
  // Un niveau se reconnaît à ses pièces : il a pu être renommé, ou un autre s'est glissé dessous.
  const pair = now.map((l) => was.find((o) => o.data.rooms.some((r) => l.data.rooms.some((x) => x.id === r.id))));
  now.forEach((l, k) => { if (!pair[k] && now.length > was.length) out.push({ roomId: null, text: `Niveau ajouté : ${l.name}` }); });
  for (const o of was) if (o.data.rooms.length && !pair.includes(o) && now.length < was.length) out.push({ roomId: null, text: `Niveau retiré : ${o.name}` });
  const roof = (d: DrawingData) => (d.roof ? `${ROOFS[d.roof.kind].toLowerCase()}, ${COVERS[d.roof.cover].toLowerCase()}, ${d.roof.pitch}°` : "plat");
  if (roof(before) !== roof(after)) out.push({ roomId: null, text: `Toit : ${roof(before)} devient ${roof(after)}` });
  const flat = (l: typeof was): DrawingData => ({ ...l[0].data, rooms: l.flatMap((x) => x.data.rooms), openings: l.flatMap((x) => x.data.openings) });
  out.push(...changes(flat(was), flat(now)));
  now.forEach((l, k) => {
    const o = pair[k];
    if (o && Math.abs(o.data.height - l.data.height) > 0.005) out.push({ roomId: null, text: `Hauteur${many ? ` (${l.name})` : ""} : ${m(o.data.height)} devient ${m(l.data.height)}` });
  });
  return out;
}

function changes(before: DrawingData, after: DrawingData): PlanChange[] {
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
  return out;
}
