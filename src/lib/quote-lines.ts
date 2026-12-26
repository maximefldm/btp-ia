import { roundCents } from "./format";

/** Nature d'une ligne de devis. Sans nature : ouvrage complet (fourniture et pose). */
export const LINE_KINDS = { labor: "Main-d'œuvre", material: "Fournitures", equipment: "Matériel et location", subcontracting: "Sous-traitance" } as const;
export type LineKind = keyof typeof LINE_KINDS;
export const LINE_KIND_KEYS = Object.keys(LINE_KINDS) as [LineKind, ...LineKind[]];
export const kindLabel = (k: string | null | undefined) => LINE_KINDS[k as LineKind] ?? "Ouvrages complets";

type Line = { kind?: string | null; quantity: number; unitPriceCents: number; unitCostCents?: number | null };
/** Vente, coût et marge par nature. Un coût non renseigné est compté à part : la marge serait sinon surestimée. */
export function marginByKind(lines: Line[]) {
  const out = new Map<string, { kind: string | null; saleCents: number; costCents: number; missing: number }>();
  for (const l of lines) {
    const k = l.kind ?? "";
    const r = out.get(k) ?? { kind: l.kind ?? null, saleCents: 0, costCents: 0, missing: 0 };
    r.saleCents += roundCents(l.quantity * l.unitPriceCents);
    r.costCents += roundCents(l.quantity * (l.unitCostCents ?? 0));
    if (l.unitCostCents == null && l.unitPriceCents) r.missing++;
    out.set(k, r);
  }
  return [...out.values()].sort((a, b) => b.saleCents - a.saleCents);
}
