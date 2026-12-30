import { median } from "./cash";

/**
 * Ce que l'application comprend seule des sorties d'argent : salaires, charges de chaque mois, rythme de la TVA.
 * Règles écrites, sans IA. Rien n'est retenu sur une seule opération : il faut la revoir un autre mois.
 */
export interface MoneyOut { on: string; label: string; cents: number } // cents > 0 : montant sorti
export interface CashGuess {
  payroll: { cents: number; months: number } | null;
  fixed: { label: string; cents: number; day: number }[];
  vat: "monthly" | "quarterly" | null;
}

const PAY = /\b(salaires?|paies?|payes?|remuneration|urssaf|pro ?btp|cibtp|conges payes|agirc|arrco|retraite|prevoyance|france travail)\b/;
const VAT = /\btva\b/;
/** Impôts et mouvements entre comptes : ni un salaire, ni une charge à reconduire chaque mois. */
const SKIP = /\b(impots?|dgfip|virement interne|vir interne|epargne|livret|retrait|dab|remise)\b/;
export const CHARGE_KINDS: [string, RegExp][] = [
  ["Loyer", /\b(loyers?|bail|fermages?)\b/],
  ["Assurances", /\b(assurances?|maaf|axa|allianz|maif|macif|matmut|groupama|smabtp|generali|decennale|mma)\b/],
  ["Véhicules et crédits", /\b(leasing|credit bail|lld|loa|arval|diac|ayvens|leaseplan|location longue duree)\b/],
  ["Téléphone et logiciels", /\b(orange|sfr|bouygues telecom|free mobile|free pro|ovh|adobe|microsoft|google|apple|abonnement logiciel|telephone|internet)\b/],
  ["Expert-comptable", /\b(comptables?|expertise comptable|cabinet comptable|fiduciaire)\b/],
  ["Emprunt", /\b(emprunts?|prets?|echeance pret|remboursement pret)\b/],
  ["Électricité et eau", /\b(edf|engie|electricite|veolia|suez|eau)\b/],
];

const NOISE = /\b(prlv|prelevement|sepa|virement|vir|vers|cb|carte|facture|fact|ref|echeance|mandat|inst|emis|paiement|achat|du|de|des|la|le|les|en|faveur|mois|janvier|fevrier|mars|avril|mai|juin|juillet|aout|septembre|octobre|novembre|decembre)\b/g;
const plain = (s: string) => s.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, " ").trim();
const key = (s: string) => s.replace(/\S*\d\S*/g, " ").replace(NOISE, " ").replace(/\s+/g, " ").trim().split(" ").slice(0, 3).join(" ");

export function guessCash(lines: MoneyOut[]): CashGuess {
  const pay = new Map<string, number>(), vat = new Set<string>(), groups = new Map<string, MoneyOut[]>();
  for (const l of lines) {
    if (l.cents <= 0) continue;
    const t = plain(l.label), m = l.on.slice(0, 7);
    if (VAT.test(t)) vat.add(m);
    else if (PAY.test(t)) pay.set(m, (pay.get(m) ?? 0) + l.cents);
    else if (!SKIP.test(t)) {
      const k = key(t);
      if (k) groups.set(k, [...(groups.get(k) ?? []), l]);
    }
  }
  // Mois entamé : le relevé s'arrête parfois avant la paie.
  const last = lines.reduce((a, l) => (l.on > a ? l.on : a), "").slice(0, 7);
  const months = [...pay.entries()].filter(([m]) => pay.size < 2 || m !== last || (pay.get(m)! > 0.7 * median([...pay.values()]))).map(([, v]) => v);

  const byKind = new Map<string, { cents: number; day: number; top: number }>();
  for (const [k, list] of groups) {
    const seen = new Set(list.map((l) => l.on.slice(0, 7)));
    // Une fois par mois, jamais plus : un fournisseur ou une station-service revient plusieurs fois.
    if (seen.size < 2 || list.length > seen.size) continue;
    const cents = median(list.map((l) => l.cents));
    const kind = CHARGE_KINDS.find(([, r]) => r.test(k) || list.every((l) => r.test(plain(l.label))))?.[0];
    const steady = list.every((l) => Math.abs(l.cents - cents) <= cents * (kind ? 0.35 : 0.02));
    // Rien n'indique ce que c'est : il faut trois mois au même montant.
    if (!steady || (!kind && seen.size < 3)) continue;
    const name = kind ?? k.replace(/^./, (c) => c.toUpperCase());
    const day = median(list.map((l) => Number(l.on.slice(8, 10)))), had = byKind.get(name);
    byKind.set(name, had ? { cents: had.cents + cents, day: cents > had.top ? day : had.day, top: Math.max(cents, had.top) } : { cents, day, top: cents });
  }
  const paidVat = [...vat].sort().map((m) => Number(m.slice(0, 4)) * 12 + Number(m.slice(5, 7)));
  const gaps = paidVat.slice(1).map((m, i) => m - paidVat[i]);
  return {
    payroll: months.length ? { cents: median(months), months: months.length } : null,
    fixed: [...byKind].map(([label, v]) => ({ label: label.slice(0, 80), cents: v.cents, day: Math.max(v.day, 1) })).sort((a, b) => b.cents - a.cents).slice(0, 12),
    vat: gaps.length ? (median(gaps) >= 3 ? "quarterly" : "monthly") : null,
  };
}
