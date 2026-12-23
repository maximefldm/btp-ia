import { bounds, openingRect, wallBoxes, type DrawingData } from "@/lib/drawing";

/** Vignette d'un plan : murs, pièces et ouvertures, sans texte. */
export function PlanThumb({ data }: { data: DrawingData }) {
  if (!data.rooms.length) return <div className="h-32" />;
  const b = bounds(data);
  return (
    <svg viewBox={`${b.x0} ${b.y0} ${b.x1 - b.x0} ${b.y1 - b.y0}`} className="mx-auto h-32 w-full" aria-hidden>
      {data.rooms.map((r) => <rect key={r.id} x={r.x} y={r.y} width={r.w} height={r.d} fill="#fff" />)}
      {wallBoxes(data).map((w, i) => <rect key={i} x={w.x0} y={w.y0} width={w.x1 - w.x0} height={w.y1 - w.y0} fill="#4a5a70" />)}
      {data.openings.map((o) => {
        const r = openingRect(data, o);
        return r && <rect key={o.id} x={r.x0} y={r.y0} width={r.x1 - r.x0} height={r.y1 - r.y0} fill={o.kind === "door" ? "#e2cdb8" : "#bcd3e8"} />;
      })}
    </svg>
  );
}
