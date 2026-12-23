import { memo } from "react";
import { doorSwings, symbol, type Item, type Room } from "@/lib/furniture";
import type { DrawingData } from "@/lib/drawing";

/** Symbole d'un meuble vu de dessus, à ses dimensions réelles. */
export const PlanItem = memo(function PlanItem({ item, room, active }: { item: Item; room: Room; active?: boolean }) {
  const light = item.kind === "light";
  return (
    <g transform={`translate(${room.x + item.x} ${room.y + item.y}) rotate(${item.angle})`} stroke={active ? "#2563eb" : light ? "#b9bdc6" : "#6b7280"} strokeWidth={active ? 0.03 : 0.014} fill={active ? "#eef3fe" : "#fff"} strokeLinecap="round">
      {/* Zone à toucher, plus large que les petits objets. */}
      <rect x={-Math.max(item.w, 0.3) / 2} y={-Math.max(item.d, 0.3) / 2} width={Math.max(item.w, 0.3)} height={Math.max(item.d, 0.3)} fill="transparent" stroke="none" />
      {symbol(item).map((s, i) =>
        s.t === "line" ? <line key={i} x1={s.x0} y1={s.y0} x2={s.x1} y2={s.y1} />
          : s.t === "rect" ? <rect key={i} x={s.x} y={s.y} width={s.w} height={s.h} rx={s.r} fill={s.soft ? "none" : undefined} />
            : <ellipse key={i} cx={s.x} cy={s.y} rx={s.rx} ry={s.ry} fill={s.soft ? "none" : undefined} />)}
    </g>
  );
});

/** Battants et arcs d'ouverture des portes. */
export function Swings({ data }: { data: DrawingData }) {
  return doorSwings(data).map((s, i) => {
    const [ax, ay] = [s.closed[0] - s.hinge[0], s.closed[1] - s.hinge[1]], [bx, by] = [s.open[0] - s.hinge[0], s.open[1] - s.hinge[1]];
    return (
      <g key={i} fill="none" stroke="#2a2a2e">
        <path d={`M${s.hinge}L${s.open}`} strokeWidth={0.035} />
        <path d={`M${s.open}A${s.leaf} ${s.leaf} 0 0 ${ax * by - ay * bx > 0 ? 0 : 1} ${s.closed}`} strokeWidth={0.012} stroke="#9ca3af" />
      </g>
    );
  });
}
