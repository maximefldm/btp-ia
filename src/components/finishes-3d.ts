import type { FloorKind, WallKind } from "@/lib/furniture";
import type { Matter } from "./furniture-3d";

export const PAINT: Record<Exclude<WallKind, "tile">, string> = { white: "#f6f5f1", warm: "#ebe3d5", sage: "#ccd5c5", blue: "#ccd7df", terracotta: "#d9ab90" };
export const FLOOR: Record<FloorKind, Matter> = { parquet: "parquet", tile: "tile", stone: "stone", concrete: "concrete", deck: "deck" };
