import { addDays, nextWorkday } from "./workdays";

/** Comparateur de fournisseurs : règles écrites, mêmes données, même résultat. */
export interface SourcingNeed { priceItemId: string | null; label: string; unit: string; quantity: number }
export interface SourcingWeights { price: number; delay: number; reliability: number; quality: number }
export const DEFAULT_WEIGHTS: SourcingWeights = { price: 40, delay: 25, reliability: 20, quality: 15 };
export const WEIGHT_PRESETS = {
  balanced: { label: "Équilibré", weights: DEFAULT_WEIGHTS },
  urgent: { label: "C'est urgent", weights: { price: 15, delay: 50, reliability: 25, quality: 10 } },
  price: { label: "Le prix d'abord", weights: { price: 65, delay: 15, reliability: 10, quality: 10 } },
  quality: { label: "La qualité d'abord", weights: { price: 25, delay: 15, reliability: 20, quality: 40 } },
} satisfies Record<string, { label: string; weights: SourcingWeights }>;
export type WeightPreset = keyof typeof WEIGHT_PRESETS;

export type Availability = "in_stock" | "on_order" | "unavailable";
export const AVAILABILITY: Record<Availability, { label: string; tone: "green" | "amber" | "red" }> = {
  in_stock: { label: "En stock", tone: "green" },
  on_order: { label: "Sur commande", tone: "amber" },
  unavailable: { label: "Indisponible", tone: "red" },
};
export interface SourcingOffer { priceItemId: string; unitCents: number; validFrom: string; availability: Availability | null; availableQuantity: number | null; leadDays: number | null }
export interface SourcingSupplier {
  id: string; name: string; preferred: boolean;
  transportCents: number | null; freeShippingCents: number | null; minOrderCents: number | null; deliveryDays: number | null; paymentDays: number | null; terms: string | null;
  record: { orders: number; dated: number; onTimeRate: number | null; lateDays: number | null; incomplete: number } | null;
  review: { n: number; quality: number } | null;
  offers: SourcingOffer[];
}
export interface SourcingRow {
  id: string; name: string;
  lines: { label: string; unit: string; quantity: number; unitCents: number | null; cents: number | null; problem: string | null }[];
  covered: number;
  goodsCents: number;
  transportCents: number | null; // null : inconnu
  totalCents: number;
  arrival: string | null;
  lateDays: number | null; // jours après la date voulue
  usualLateDays: number | null;
  scores: { price: number; delay: number; reliability: number; quality: number };
  score: number;
  usable: boolean;
  reasons: string[];
  warnings: string[];
  unknown: string[];
  terms: string[];
}
export interface SourcingResult {
  computedOn: string;
  rows: SourcingRow[];
  recommended: { id: string; why: string[] } | null;
  cheapest: string | null;
  split: { a: string; b: string; aName: string; bName: string; totalCents: number; savingCents: number; aLines: string[]; bLines: string[] } | null;
}

const round = (n: number) => Math.round(n);
const clamp = (n: number) => Math.min(Math.max(n, 0), 100);
const days = (a: string, b: string) => Math.round((Date.parse(b) - Date.parse(a)) / 86_400_000);
const euros = (c: number) => `${(c / 100).toLocaleString("fr-FR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} €`;
const jours = (n: number) => `${n} jour${n > 1 ? "s" : ""}`;
const STALE_DAYS = 180;

function shipping(s: SourcingSupplier, goods: number) {
  if (s.freeShippingCents != null && goods >= s.freeShippingCents) return 0;
  return s.transportCents;
}
const offerFor = (s: SourcingSupplier, n: SourcingNeed) => s.offers.find((o) => o.priceItemId === n.priceItemId);
const blocked = (o: SourcingOffer | undefined, n: SourcingNeed) =>
  !o ? "Pas de tarif connu" : o.availability === "unavailable" ? "Indisponible" : o.availability === "in_stock" && o.availableQuantity != null && o.availableQuantity < n.quantity ? `${o.availableQuantity.toLocaleString("fr-FR")} ${n.unit} en stock seulement` : null;

/**
 * Compare le coût rendu chantier, la date d'arrivée, la ponctualité constatée et la qualité notée par l'équipe.
 * Une donnée absente vaut une note neutre (50) et elle est signalée : elle n'avantage personne.
 */
export function compareSuppliers(needs: SourcingNeed[], list: SourcingSupplier[], weights: SourcingWeights, neededOn: string | null, now: string): SourcingResult {
  const rows = list.map((s): SourcingRow => {
    const lines = needs.map((n) => {
      const o = offerFor(s, n);
      const problem = blocked(o, n);
      return { label: n.label, unit: n.unit, quantity: n.quantity, unitCents: o?.unitCents ?? null, cents: o && o.availability !== "unavailable" ? round(o.unitCents * n.quantity) : null, problem };
    });
    const ok = lines.filter((l) => !l.problem);
    const goods = lines.reduce((t, l) => t + (l.problem ? 0 : l.cents ?? 0), 0);
    const transport = shipping(s, goods);
    const used = needs.filter((n, i) => !lines[i].problem).map((n) => offerFor(s, n)!);
    const delays = used.map((o) => o.leadDays ?? (o.availability === "in_stock" && s.deliveryDays == null ? null : s.deliveryDays));
    const lead = delays.length && delays.every((d) => d != null) ? Math.max(...delays.map((d) => d!)) : null;
    const usual = s.record && s.record.dated >= 2 ? s.record.lateDays ?? 0 : null;
    // Date annoncée, plus le retard habituel constaté chez ce fournisseur.
    const arrival = lead == null ? null : nextWorkday(addDays(now, lead + Math.round(usual ?? 0)));
    const late = arrival && neededOn ? Math.max(days(neededOn, arrival), 0) : null;
    const warnings: string[] = [], unknown: string[] = [], reasons: string[] = [], terms: string[] = [];
    for (const l of lines) if (l.problem) warnings.push(`${l.label} : ${l.problem.toLowerCase()}`);
    if (s.minOrderCents != null && goods < s.minOrderCents) warnings.push(`Minimum de commande : ${euros(s.minOrderCents)}, il manque ${euros(s.minOrderCents - goods)}`);
    if (late) warnings.push(`Arriverait ${jours(late)} après la date voulue`);
    if (s.record?.incomplete) warnings.push(`${s.record.incomplete} commande${s.record.incomplete > 1 ? "s" : ""} jamais livrée${s.record.incomplete > 1 ? "s" : ""} en entier`);
    const old = used.filter((o) => days(o.validFrom, now) > STALE_DAYS).length;
    if (old) warnings.push(`${old} tarif${old > 1 ? "s" : ""} de plus de six mois : à faire confirmer`);
    if (transport == null) unknown.push("frais de transport");
    if (lead == null) unknown.push("délai de livraison");
    if (used.some((o) => !o.availability)) unknown.push("disponibilité");
    if (!s.record || s.record.dated < 2) unknown.push("ponctualité (moins de 2 livraisons datées)");
    if (!s.review) unknown.push("qualité (aucun avis de l'équipe)");
    if (transport === 0 && s.transportCents) reasons.push("Livraison offerte à partir de ce montant");
    if (s.record?.onTimeRate != null && s.record.dated >= 2) reasons.push(`${Math.round(s.record.onTimeRate * 100)} % de livraisons à l'heure sur ${s.record.dated}`);
    if (s.review) reasons.push(`Qualité notée ${s.review.quality.toLocaleString("fr-FR", { maximumFractionDigits: 1 })}/5 sur ${s.review.n} avis`);
    if (s.paymentDays != null) terms.push(s.paymentDays ? `Paiement à ${s.paymentDays} jours` : "Paiement comptant");
    if (s.freeShippingCents != null) terms.push(`Livraison offerte dès ${euros(s.freeShippingCents)}`);
    if (s.terms) terms.push(s.terms);
    return {
      id: s.id, name: s.name, lines, covered: ok.length, goodsCents: goods, transportCents: transport, totalCents: goods + (transport ?? 0), arrival, lateDays: late, usualLateDays: usual, terms, reasons, warnings, unknown,
      scores: { price: 0, delay: 50, reliability: 50, quality: 50 }, score: 0,
      usable: ok.length === needs.length && !(s.minOrderCents != null && goods < s.minOrderCents),
    };
  });

  const full = rows.filter((r) => r.usable);
  const base = full.length ? full : rows.filter((r) => r.covered > 0);
  const low = Math.min(...base.map((r) => r.totalCents));
  const first = base.map((r) => r.arrival).filter((d): d is string => !!d).sort()[0];
  for (const r of rows) {
    const s = list.find((x) => x.id === r.id)!;
    // 100 pour le moins cher ; 0 dès qu'il coûte moitié plus.
    r.scores.price = r.covered === needs.length && low > 0 ? clamp(100 - ((r.totalCents - low) / low) * 200) : 0;
    if (r.arrival) r.scores.delay = neededOn ? clamp(100 - (r.lateDays ?? 0) * 20) : clamp(100 - days(first!, r.arrival) * 10);
    if (s.record && s.record.dated >= 2 && s.record.onTimeRate != null) r.scores.reliability = clamp(s.record.onTimeRate * 100 - Math.min(s.record.lateDays ?? 0, 10) * 3 - s.record.incomplete * 10);
    if (s.review) r.scores.quality = clamp((s.review.quality - 1) * 25);
    const w = weights.price + weights.delay + weights.reliability + weights.quality || 1;
    r.score = round((r.scores.price * weights.price + r.scores.delay * weights.delay + r.scores.reliability * weights.reliability + r.scores.quality * weights.quality) / w);
  }
  rows.sort((a, b) => Number(b.usable) - Number(a.usable) || b.score - a.score || a.totalCents - b.totalCents || a.name.localeCompare(b.name, "fr"));
  const cheapest = [...full].sort((a, b) => a.totalCents - b.totalCents)[0] ?? null;
  // Celui qui livre à temps passe devant : une bonne note ne rattrape pas un chantier arrêté.
  const best = rows.find((r) => r.usable && !r.lateDays) ?? rows.find((r) => r.usable) ?? null;
  const why: string[] = [];
  if (best) {
    if (best.id === cheapest?.id) why.push(full.length > 1 ? `Le moins cher rendu chantier : ${euros(best.totalCents)}` : `Le seul qui peut tout fournir : ${euros(best.totalCents)}`);
    else if (cheapest) {
      why.push(`${euros(best.totalCents - cheapest.totalCents)} de plus que ${cheapest.name}, le moins cher`);
      if (cheapest.lateDays && !best.lateDays) why.push(`${cheapest.name} arriverait ${jours(cheapest.lateDays)} trop tard`);
      else if (best.arrival && cheapest.arrival && best.arrival < cheapest.arrival) why.push(`Livré ${jours(days(best.arrival, cheapest.arrival))} plus tôt`);
      if (best.scores.reliability - cheapest.scores.reliability >= 10) why.push("Plus ponctuel sur vos commandes passées");
      if (best.scores.quality - cheapest.scores.quality >= 10) why.push("Mieux noté par votre équipe");
    }
    if (best.arrival && neededOn && !best.lateDays) why.push("Livré à temps pour le besoin");
    if (best.lateDays) why.push(`Attention : même lui arriverait ${jours(best.lateDays)} après la date voulue`);
  }

  // Deux fournisseurs : utile si aucun n'a tout, ou si le total baisse malgré deux transports.
  let split: SourcingResult["split"] = null;
  const pool = list.slice(0, 15);
  if (needs.length > 1) for (let i = 0; i < pool.length; i++) for (let j = i + 1; j < pool.length; j++) {
    const [a, b] = [pool[i], pool[j]];
    const pick = needs.map((n) => {
      const [oa, ob] = [offerFor(a, n), offerFor(b, n)];
      const [xa, xb] = [blocked(oa, n) ? null : oa!.unitCents, blocked(ob, n) ? null : ob!.unitCents];
      return xa == null && xb == null ? null : xb == null || (xa != null && xa <= xb) ? { who: "a" as const, cents: round(xa! * n.quantity) } : { who: "b" as const, cents: round(xb * n.quantity) };
    });
    if (pick.some((p) => !p)) continue;
    const sum = (w: "a" | "b") => pick.reduce((t, p) => t + (p!.who === w ? p!.cents : 0), 0);
    const [ga, gb] = [sum("a"), sum("b")];
    if (!ga || !gb || (a.minOrderCents ?? 0) > ga || (b.minOrderCents ?? 0) > gb) continue;
    const [ta, tb] = [shipping(a, ga), shipping(b, gb)];
    if (ta == null || tb == null) continue; // transport inconnu : l'économie ne serait pas sûre
    const total = ga + gb + ta + tb;
    const saving = best ? best.totalCents - total : 0;
    if (best && (saving < Math.max(best.totalCents * 0.02, 1000) || best.transportCents == null)) continue;
    if (!split || total < split.totalCents) split = { a: a.id, b: b.id, aName: a.name, bName: b.name, totalCents: total, savingCents: saving, aLines: needs.filter((_, k) => pick[k]!.who === "a").map((n) => n.label), bLines: needs.filter((_, k) => pick[k]!.who === "b").map((n) => n.label) };
  }
  return { computedOn: now, rows, recommended: best ? { id: best.id, why } : null, cheapest: cheapest?.id ?? null, split };
}
