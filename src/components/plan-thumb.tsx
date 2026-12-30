import { bounds, openingRect, wallBoxes, type DrawingData } from "@/lib/drawing";
import { FLOOR_TINT, finishes, itemPath } from "@/lib/furniture";
import { levelData, storeys } from "@/lib/levels";

/** Vignette d'un plan : murs, meubles et ouvertures, sans texte. */
export function PlanThumb({ data: house }: { data: DrawingData }) {
  const data = [levelData(house, house.buried ?? 0), ...storeys(house).map((l) => l.data)].find((d) => d.rooms.length) ?? house;
  if (!data.rooms.length) return <div className="h-32" />;
  const b = bounds(data);
  return (
    <svg viewBox={`${b.x0} ${b.y0} ${b.x1 - b.x0} ${b.y1 - b.y0}`} className="mx-auto h-32 w-full" aria-hidden>
      {data.rooms.map((r) => <rect key={r.id} x={r.x} y={r.y} width={r.w} height={r.d} fill={FLOOR_TINT[finishes(r).floor]} />)}
      {data.rooms.map((r) => <path key={r.id} d={data.items.filter((i) => i.roomId === r.id && i.kind !== "light").map((i) => itemPath(i, r)).join("")} fill="none" stroke="#8b93a1" strokeWidth={0.02} />)}
      {wallBoxes(data).map((w, i) => <rect key={i} x={w.x0} y={w.y0} width={w.x1 - w.x0} height={w.y1 - w.y0} fill="#4a5a70" />)}
      {data.openings.map((o) => {
        const r = openingRect(data, o);
        return r && <rect key={o.id} x={r.x0} y={r.y0} width={r.x1 - r.x0} height={r.y1 - r.y0} fill={o.kind === "door" ? "#e2cdb8" : "#bcd3e8"} />;
      })}
    </svg>
  );
}
