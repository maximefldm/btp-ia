/** Étude préliminaire d'un terrain : données publiques, telles que lues ce jour-là. `null` = source muette ou injoignable, jamais « rien à signaler ». */
export interface LandResult {
  parcel: { id: string; section: string; number: string; areaM2: number | null; ring: [lon: number, lat: number][]; /** Parcelle à confirmer : adresse sur la rue (nearest), ou référence portée par plusieurs parcelles de la commune (several). */ doubt?: "nearest" | "several" } | null;
  zones: { label: string; type: string | null; description: string | null; url: string | null }[] | null;
  /** Commune soumise au règlement national d'urbanisme (pas de PLU ni de carte communale). */
  rnu: boolean | null;
  constraints: { kind: "sup" | "prescription" | "info"; label: string; code: string | null }[] | null;
  /** here : signalé à l'adresse ; area : signalé dans la commune, situation de l'adresse inconnue ; none : adresse non concernée. */
  risks: { label: string; level: "here" | "area" | "none"; detail: string | null }[] | null;
  relief: { min: number; max: number; points: number } | null;
  /** Sources qui n'ont pas répondu. */
  missing: string[];
}

/** Servitudes d'utilité publique les plus courantes, en clair. */
export const SUP_TYPES: Record<string, string> = {
  AC1: "Abords d'un monument historique",
  AC2: "Site classé ou inscrit",
  AC3: "Réserve naturelle",
  AC4: "Site patrimonial remarquable",
  AS1: "Protection d'un captage d'eau potable",
  A5: "Canalisation publique d'eau ou d'assainissement",
  EL7: "Alignement sur la voie publique",
  I1: "Canalisation de transport d'hydrocarbures",
  I3: "Canalisation de gaz",
  I4: "Ligne électrique",
  PM1: "Plan de prévention des risques naturels ou miniers",
  PM3: "Plan de prévention des risques technologiques",
  T1: "Voie ferrée",
};

export const ZONE_TYPES: Record<string, string> = {
  U: "Zone urbaine : en principe constructible, selon le règlement",
  AUc: "Zone à urbaniser, ouverte à la construction sous conditions",
  AUs: "Zone à urbaniser plus tard : bloquée pour l'instant",
  A: "Zone agricole : construction très limitée",
  Ah: "Secteur bâti en zone agricole : construction limitée",
  N: "Zone naturelle : construction très limitée",
  Nh: "Secteur bâti en zone naturelle : construction limitée",
  Nd: "Zone naturelle protégée : construction très limitée",
};

const R = 6371008.8;
const rad = (d: number) => (d * Math.PI) / 180;

/** Contour en mètres autour de son coin sud-ouest. Suffisant à l'échelle d'une parcelle. */
export function toMeters(ring: [number, number][]): [number, number][] {
  const lon0 = Math.min(...ring.map((p) => p[0]));
  const lat0 = Math.min(...ring.map((p) => p[1]));
  const k = Math.cos(rad(lat0));
  return ring.map(([lon, lat]) => [rad(lon - lon0) * R * k, rad(lat - lat0) * R]);
}

export function inside([x, y]: [number, number], ring: [number, number][]) {
  let hit = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i];
    const [xj, yj] = ring[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) hit = !hit;
  }
  return hit;
}

/** Un point situé dans la parcelle : le centre, ou à défaut le milieu de la plus large traversée horizontale. */
export function innerPoint(ring: [number, number][]): [number, number] {
  const n = ring.length;
  const c: [number, number] = [ring.reduce((s, p) => s + p[0], 0) / n, ring.reduce((s, p) => s + p[1], 0) / n];
  if (inside(c, ring)) return c;
  const xs: number[] = [];
  for (let i = 0, j = n - 1; i < n; j = i++) if (ring[i][1] > c[1] !== ring[j][1] > c[1]) xs.push(((ring[j][0] - ring[i][0]) * (c[1] - ring[i][1])) / (ring[j][1] - ring[i][1]) + ring[i][0]);
  xs.sort((a, b) => a - b);
  let best = c;
  let width = 0;
  for (let i = 0; i + 1 < xs.length; i += 2) if (xs[i + 1] - xs[i] > width) [width, best] = [xs[i + 1] - xs[i], [(xs[i] + xs[i + 1]) / 2, c[1]]];
  return best;
}
