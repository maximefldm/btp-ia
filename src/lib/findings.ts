/** Points relevés sur un chantier : types et vocabulaire partagés entre le serveur et l'écran. */
export interface FindingEvidence {
  /** Le document ou l'élément : « Devis D-2026-0012 », « Plan RDC.pdf, page 2 ». */
  label: string;
  /** Ce qu'il dit : une valeur ou le passage cité. */
  value?: string;
  href?: string;
}
export interface EstimateLine {
  label: string;
  unit: string;
  quantity: number;
  unitPriceCents: number;
  unitCostCents: number | null;
  priceItemId: string | null;
  minutes: number | null;
}
export interface ExtraEstimate {
  lines: EstimateLine[];
  hours: number | null;
  /** D'où viennent la quantité et le prix, écrit pour être relu. */
  basis: string;
}
export interface FindingDraft {
  kind: "incoherence" | "extra_work";
  rule: string;
  key: string;
  certainty: "certain" | "suspicion";
  severity: 1 | 2 | 3;
  title: string;
  explanation: string;
  proposal: string;
  evidence: FindingEvidence[];
  estimate?: ExtraEstimate | null;
}

export const CERTAINTY = {
  certain: { label: "Certain", tone: "red" as const, hint: "Deux informations enregistrées se contredisent." },
  suspicion: { label: "À vérifier", tone: "amber" as const, hint: "Un indice, pas une erreur prouvée." },
};
export const SEVERITY: Record<number, string> = { 1: "Grave", 2: "À régler", 3: "Mineur" };
export const FINDING_STATUS = {
  open: { label: "À traiter", tone: "amber" as const },
  confirmed: { label: "Confirmé", tone: "blue" as const },
  resolved: { label: "Réglé", tone: "green" as const },
  dismissed: { label: "Écarté", tone: "gray" as const },
};

export const estimateTotals = (e: ExtraEstimate) => ({
  saleCents: e.lines.reduce((s, l) => s + Math.round(l.quantity * l.unitPriceCents), 0),
  costCents: e.lines.every((l) => l.unitCostCents != null) ? e.lines.reduce((s, l) => s + Math.round(l.quantity * l.unitCostCents!), 0) : null,
});

// ---------- Rapprochement de textes ----------

const STOP = new Set("avec dans des les une pour sur par aux est sont sous que qui non plus chez entre fourniture fournitures pose poser fourni travaux ouvrage complet compris selon devis lot divers mise place type".split(" "));
/** Mots utiles d'un intitulé, sans accents ni pluriels : « Pose des carrelages 60x60 » → carrelage, 60x60. */
export const words = (s: string) => [
  ...new Set(
    s.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").split(/[^a-z0-9]+/)
      .filter((w) => w.length > 2 && !STOP.has(w))
      .map((w) => (w.length > 4 ? w.replace(/(es|s|x)$/, "") : w)),
  ),
];
/** Part des mots de l'intitulé le plus court retrouvés dans l'autre, de 0 à 1. */
export function alike(a: string, b: string) {
  const x = words(a), y = words(b);
  if (!x.length || !y.length) return 0;
  const common = x.filter((w) => y.includes(w)).length;
  return common / Math.min(x.length, y.length);
}
/** Le meilleur rapprochement, seulement s'il est net : au moins 60 % des mots, et devant le suivant. */
export function bestMatch<T>(text: string, list: T[], label: (x: T) => string, min = 0.6): T | null {
  const scored = list.map((x) => ({ x, s: alike(text, label(x)) })).filter((r) => r.s >= min).sort((a, b) => b.s - a.s || words(label(a.x)).length - words(label(b.x)).length);
  return scored[0]?.x ?? null;
}

const UNITS: Record<string, string> = { "m²": "m²", m2: "m²", "m³": "m³", m3: "m³", ml: "ml", "mètres": "ml", metres: "ml", "mètre": "ml", m: "ml", h: "h", heures: "h", heure: "h" };
/** Quantités écrites dans un message : « 12 m2 », « 3 prises ». */
export function quantitiesIn(text: string) {
  const out: { quantity: number; unit: string; what: string }[] = [];
  for (const m of text.matchAll(/(\d+(?:[.,]\d+)?)\s*(m²|m2|m³|m3|ml|mètres?|metres?|heures?|m\b|h\b|[a-zàâçéèêëîïôûù]{4,})/gi)) {
    const w = m[2].toLowerCase();
    out.push({ quantity: Number(m[1].replace(",", ".")), unit: UNITS[w] ?? "u", what: UNITS[w] ? "" : w });
  }
  const spelled: Record<string, number> = { deux: 2, trois: 3, quatre: 4, cinq: 5, six: 6 };
  for (const m of text.matchAll(/\b(deux|trois|quatre|cinq|six)\s+([a-zàâçéèêëîïôûù]{4,})/gi)) out.push({ quantity: spelled[m[1].toLowerCase()], unit: "u", what: m[2].toLowerCase() });
  return out.filter((q) => q.quantity > 0 && q.quantity < 100_000);
}
