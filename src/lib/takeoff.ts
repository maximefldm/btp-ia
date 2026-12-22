/**
 * Métrés : formules partagées par l'écran (résultat immédiat) et le serveur (valeur retenue).
 * Le calcul est toujours fait ici, jamais par le modèle IA. Longueurs en mètres, épaisseurs en cm, volumes en m³.
 */
export type TakeoffField = { key: string; label: string; unit: string; default?: number; optional?: boolean; signed?: boolean; max?: number };
export type TakeoffLine = { key: string; label: string; unit: string; quantity: number };
export interface TakeoffItem {
  id: string;
  kind: string;
  label: string;
  values: Record<string, number>;
  /** Unité libre, pour la saisie directe seulement. */
  unit?: string | null;
  /** Prix de la base choisi pour chaque quantité calculée. */
  prices?: Record<string, string>;
  /** Lu sur un plan par l'IA : d'où vient la cote. Bloque le devis tant qu'une personne n'a pas vérifié. */
  check?: string | null;
  /** Quantités calculées mais non reprises dans le devis. */
  skip?: string[];
}
interface Kind {
  label: string;
  hint: string;
  fields: TakeoffField[];
  compute: (v: Record<string, number>) => TakeoffLine[];
}

const L: TakeoffField = { key: "length", label: "Longueur", unit: "m" };
const W: TakeoffField = { key: "width", label: "Largeur", unit: "m" };
const DEDUCT: TakeoffField = { key: "deduct", label: "À déduire (ouvertures)", unit: "m²", optional: true };
const waste = (def: number): TakeoffField => ({ key: "waste", label: "Chutes, pertes", unit: "%", default: def, optional: true, max: 100 });
const bulking: TakeoffField = { key: "bulking", label: "Foisonnement", unit: "%", default: 25, optional: true, max: 100 };
const pct = (n: number) => 1 + n / 100;
const line = (key: string, label: string, unit: string, quantity: number): TakeoffLine => ({ key, label, unit, quantity });

export const TAKEOFF_KINDS: Record<string, Kind> = {
  wall: {
    label: "Mur, cloison, peinture",
    hint: "Surface d'un mur, ouvertures déduites",
    fields: [L, { key: "height", label: "Hauteur", unit: "m" }, DEDUCT, { key: "faces", label: "Faces à traiter", unit: "", default: 1, max: 2 }, waste(0)],
    compute: (v) => [line("area", "Surface", "m²", (v.length * v.height - v.deduct) * v.faces * pct(v.waste))],
  },
  floor: {
    label: "Sol, plafond, carrelage",
    hint: "Surface d'une pièce et linéaire de plinthes",
    fields: [L, W, DEDUCT, waste(10)],
    compute: (v) => [line("area", "Surface", "m²", (v.length * v.width - v.deduct) * pct(v.waste)), line("skirting", "Plinthes", "ml", 2 * (v.length + v.width))],
  },
  slab: {
    label: "Dalle, chape",
    hint: "Surface et volume de béton",
    fields: [L, W, { key: "thickness", label: "Épaisseur", unit: "cm" }, waste(5)],
    compute: (v) => [line("volume", "Béton", "m³", v.length * v.width * (v.thickness / 100) * pct(v.waste)), line("area", "Surface", "m²", v.length * v.width)],
  },
  footing: {
    label: "Fondation, semelle, longrine",
    hint: "Volume de béton au mètre linéaire",
    fields: [L, { key: "widthCm", label: "Largeur", unit: "cm" }, { key: "heightCm", label: "Hauteur", unit: "cm" }, waste(5)],
    compute: (v) => [line("volume", "Béton", "m³", v.length * (v.widthCm / 100) * (v.heightCm / 100) * pct(v.waste)), line("linear", "Linéaire", "ml", v.length)],
  },
  roof: {
    label: "Toiture",
    hint: "Surface réelle selon la pente",
    fields: [{ ...L, label: "Longueur au sol" }, { ...W, label: "Largeur au sol" }, { key: "slope", label: "Pente", unit: "%", max: 500, optional: true }, waste(10)],
    compute: (v) => [line("area", "Surface de couverture", "m²", v.length * v.width * Math.sqrt(1 + (v.slope / 100) ** 2) * pct(v.waste))],
  },
  excavation: {
    label: "Terrassement en pleine masse",
    hint: "Déblais en place et volume à évacuer",
    fields: [L, W, { key: "depth", label: "Profondeur", unit: "m" }, bulking],
    compute: (v) => {
      const cut = v.length * v.width * v.depth;
      return [line("cut", "Déblais (en place)", "m³", cut), line("haul", "Évacuation (foisonné)", "m³", cut * pct(v.bulking))];
    },
  },
  grading: {
    label: "Nivellement (déblai ou remblai)",
    hint: "D'après le niveau existant et le niveau voulu",
    fields: [
      { key: "area", label: "Surface", unit: "m²" },
      { key: "existing", label: "Niveau existant moyen", unit: "m", signed: true, optional: true },
      { key: "target", label: "Niveau voulu", unit: "m", signed: true, optional: true },
      bulking,
      { key: "compaction", label: "Tassement du remblai", unit: "%", default: 15, optional: true, max: 100 },
    ],
    compute: (v) => {
      const h = v.existing - v.target;
      if (h > 0) return [line("cut", "Déblais (en place)", "m³", v.area * h), line("haul", "Évacuation (foisonné)", "m³", v.area * h * pct(v.bulking))];
      return [line("fill", "Remblai à apporter", "m³", v.area * -h * pct(v.compaction))];
    },
  },
  trench: {
    label: "Tranchée, réseau enterré",
    hint: "Fouille, lit de pose, canalisation, remblai et évacuation",
    fields: [
      L,
      { key: "widthCm", label: "Largeur", unit: "cm" },
      { key: "depthCm", label: "Profondeur", unit: "cm" },
      { key: "pipeMm", label: "Diamètre de la canalisation", unit: "mm", optional: true },
      { key: "beddingCm", label: "Lit de pose", unit: "cm", default: 10, optional: true },
      bulking,
    ],
    compute: (v) => {
      const dig = v.length * (v.widthCm / 100) * (v.depthCm / 100);
      const bed = v.length * (v.widthCm / 100) * (v.beddingCm / 100);
      const pipe = v.length * Math.PI * (v.pipeMm / 2000) ** 2;
      return [
        line("dig", "Fouille en tranchée", "m³", dig),
        line("bedding", "Lit de pose", "m³", bed),
        ...(v.pipeMm > 0 ? [line("pipe", "Canalisation", "ml", v.length)] : []),
        line("backfill", "Remblai", "m³", dig - bed - pipe),
        line("haul", "Évacuation (foisonné)", "m³", (bed + pipe) * pct(v.bulking)),
      ];
    },
  },
  count: {
    label: "Quantité directe",
    hint: "Portes, prises, heures, forfait…",
    fields: [{ key: "quantity", label: "Quantité", unit: "" }],
    compute: (v) => [line("quantity", "", "u", v.quantity)],
  },
};

const round = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;

/** Quantités d'un ouvrage. `error` est rempli quand une dimension manque ou que le résultat n'a pas de sens. */
export function computeItem(item: Pick<TakeoffItem, "kind" | "values" | "unit">): { lines: TakeoffLine[]; error?: string } {
  const kind = Object.hasOwn(TAKEOFF_KINDS, item.kind) ? TAKEOFF_KINDS[item.kind] : undefined;
  if (!kind) return { lines: [], error: "Type d'ouvrage inconnu" };
  const v: Record<string, number> = {};
  for (const f of kind.fields) {
    const n = item.values[f.key] ?? f.default ?? 0;
    if (!Number.isFinite(n) || (!f.signed && n < 0)) return { lines: [], error: `${f.label} : valeur invalide` };
    if (!f.optional && n === 0) return { lines: [], error: `${f.label} à renseigner` };
    if (f.max != null && n > f.max) return { lines: [], error: `${f.label} : ${f.max} maximum` };
    v[f.key] = n;
  }
  const lines = kind.compute(v).map((l) => ({ ...l, unit: item.kind === "count" && item.unit ? item.unit : l.unit, quantity: round(l.quantity) }));
  if (lines.some((l) => !Number.isFinite(l.quantity) || l.quantity < 0 || l.quantity > 1_000_000)) return { lines: [], error: "Dimensions incohérentes : vérifiez les valeurs (déductions, lit de pose, unités)" };
  return { lines: lines.filter((l) => l.quantity > 0) };
}

/** « m2 », « M² » et « m² » désignent la même unité ; « ml » et « m » aussi. */
export const sameUnit = (a: string, b: string) => {
  const n = (s: string) => s.trim().toLowerCase().replace("2", "²").replace("3", "³").replace(/^(ml|mètre|metre)s?$/, "m");
  return n(a) === n(b);
};
