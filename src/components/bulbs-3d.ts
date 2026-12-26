import type * as T from "three";
import type { Bulb } from "./styles-3d";

/** Volume lumineux d'un luminaire allumé, à sa place dans la maison. */
export function bulbShape(three: typeof T, b: Bulb): T.BufferGeometry {
  const g = b.shape === "globe" ? new three.SphereGeometry(b.r, 24, 16)
    : b.shape === "drum" ? new three.CylinderGeometry(b.r, b.r, b.h, 32).translate(0, b.h / 2, 0)
      : b.shape === "dome" ? new three.SphereGeometry(1, 28, 12, 0, Math.PI * 2, 0, Math.PI / 2).scale(b.r, b.h, b.r)
        : new three.CircleGeometry(b.r, 28).rotateX(Math.PI / 2);
  return g.translate(b.x, b.y, b.z);
}
