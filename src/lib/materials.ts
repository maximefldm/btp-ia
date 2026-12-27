/** Matériaux et déchets : vocabulaire et calculs partagés. */
export const CONDITIONS = { new: "Neuf, emballé", opened: "Entamé", used: "Déjà posé, réutilisable" } as const;
export type Condition = keyof typeof CONDITIONS;
export const MOVE_KINDS = {
  transfer: "Vers un autre chantier",
  depot: "Retour au dépôt",
  returned: "Repris par le fournisseur",
  given: "Donné",
  waste: "Jeté",
} as const;
export type MoveKind = keyof typeof MOVE_KINDS;

/** Flux de déchets de chantier. Les sept premiers sont à trier séparément dans les cas prévus par l'article D543-281 du Code de l'environnement. */
export const WASTE_CATEGORIES = {
  mineral: "Gravats, béton, tuiles",
  metal: "Métal",
  wood: "Bois",
  plaster: "Plâtre",
  plastic: "Plastique",
  glass: "Verre",
  paper: "Papier, carton",
  soil: "Terre",
  green: "Végétaux",
  mixed: "Mélangés",
  hazardous: "Dangereux",
} as const;
export type WasteCategory = keyof typeof WASTE_CATEGORIES;
export const WASTE_KEYS = Object.keys(WASTE_CATEGORIES) as [WasteCategory, ...WasteCategory[]];
export const OUTCOMES = {
  reused: { label: "Réemployé", good: true },
  recycled: { label: "Recyclé", good: true },
  recovered: { label: "Valorisé (énergie, remblai)", good: true },
  landfill: { label: "Enfoui", good: false },
  unknown: { label: "Pas connu", good: false },
} as const;
export type Outcome = keyof typeof OUTCOMES;
export const WASTE_UNITS = { kg: "kg", t: "t", m3: "m³" } as const;
export type WasteUnit = keyof typeof WASTE_UNITS;

/** Poids en kg. Un volume n'est jamais converti : la densité d'une benne varie trop. */
export const wasteKg = (quantity: number, unit: string) => (unit === "kg" ? quantity : unit === "t" ? quantity * 1000 : null);

export interface WasteStats {
  kg: number; m3: number; costCents: number; records: number;
  /** Part du poids réemployé, recyclé ou valorisé. null : destination ou poids inconnus. */
  goodRate: number | null;
  /** Part du poids dont la destination est connue. */
  knownRate: number | null;
  byCategory: { category: WasteCategory; kg: number; m3: number }[];
  withoutProof: number;
  hazardousWithoutProof: number;
}
export function wasteStats(list: { category: string; quantity: number; unit: string; outcome: string; costCents: number | null; documentId: string | null }[]): WasteStats {
  let kg = 0, m3 = 0, good = 0, known = 0;
  const by = new Map<string, { kg: number; m3: number }>();
  for (const w of list) {
    const weight = wasteKg(w.quantity, w.unit);
    const c = by.get(w.category) ?? { kg: 0, m3: 0 };
    if (weight == null) { m3 += w.quantity; c.m3 += w.quantity; }
    else {
      kg += weight; c.kg += weight;
      if (w.outcome !== "unknown") known += weight;
      if (OUTCOMES[w.outcome as Outcome]?.good) good += weight;
    }
    by.set(w.category, c);
  }
  const noProof = list.filter((w) => !w.documentId);
  return {
    kg, m3, costCents: list.reduce((s, w) => s + (w.costCents ?? 0), 0), records: list.length,
    goodRate: known ? good / known : null, knownRate: kg ? known / kg : null,
    byCategory: [...by].map(([category, v]) => ({ category: category as WasteCategory, ...v })).sort((a, b) => b.kg - a.kg || b.m3 - a.m3),
    withoutProof: noProof.length, hazardousWithoutProof: noProof.filter((w) => w.category === "hazardous").length,
  };
}
export const weight = (kg: number) => (kg >= 1000 ? `${(kg / 1000).toLocaleString("fr-FR", { maximumFractionDigits: 1 })} t` : `${Math.round(kg).toLocaleString("fr-FR")} kg`);
