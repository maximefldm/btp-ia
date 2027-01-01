import { BrickWall, Cable, Drill, Droplets, Hammer, Layers, Nut, Package, PaintRoller, ShieldCheck, Trees, Truck, type LucideIcon } from "lucide-react";

const LOOK: [RegExp, LucideIcon][] = [
  [/vis|boulon|cheville|clou|écrou|équerre/i, Nut], [/câble|fil |gaine|prise|disjonct|interrupt|électri(?!que \d)/i, Cable], [/tube|raccord|cuivre|robinet|siphon|per\b|pvc|mitigeur|eau/i, Droplets],
  [/peint|enduit|rouleau|vernis/i, PaintRoller], [/placo|plaque|isol|laine|carrel|dalle|parquet|membrane/i, Layers], [/brique|parpaing|ciment|béton|sable|mortier|colle/i, BrickWall], [/bois|chevron|tasseau|osb|planche/i, Trees],
  [/casque|gant|masque|chaussure|harnais|gilet/i, ShieldCheck], [/camion|remorque|véhicule|fourgon|pelle/i, Truck],
];
/** Un dessin par famille de matériel, d'après le nom de l'article. */
export function StockIcon({ name, tool, size = 27 }: { name: string; tool?: boolean; size?: number }) {
  const Icon = tool ? (/camion|remorque|véhicule|fourgon|pelle/i.test(name) ? Truck : /marteau|masse|burin|échafaud|échelle/i.test(name) ? Hammer : Drill) : (LOOK.find(([r]) => r.test(name))?.[1] ?? Package);
  return <Icon size={size} strokeWidth={1.7} aria-hidden />;
}
