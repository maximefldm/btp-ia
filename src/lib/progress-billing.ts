/**
 * Situations de travaux et retenue de garantie : calculs purs, partagés entre l'écran et le serveur.
 * Tout est cumulé : chaque situation facture « fait à ce jour » moins « déjà facturé », donc la somme tombe juste au centime à 100 %.
 */
import { roundCents } from "./format";

export interface MarketLine { id: string; label: string; unit: string; quantity: number; unitPriceCents: number; vatRate: number; section?: string | null }
export interface BilledLine { quoteLineId: string; percent: number; amountCents: number }
/** Acomptes nets d'avoirs, par taux de TVA (HT). */
export type ByRate = Record<string, number>;

export const lineHt = (l: { quantity: number; unitPriceCents: number }) => roundCents(l.quantity * l.unitPriceCents);
export const MAX_RETENTION = 5;

export function computeSituation(o: { lines: MarketLine[]; billed: Record<string, number>; percents: Record<string, number>; deposits: ByRate; depositsUsed: ByRate; retentionRate: number }) {
  const rows = o.lines.map((l) => {
    const market = lineHt(l);
    const percent = o.percents[l.id] ?? 0;
    const already = o.billed[l.id] ?? 0;
    return { line: l, market, percent, already, done: roundCents((market * percent) / 100), amount: roundCents((market * percent) / 100) - already };
  });
  const marketHt = rows.reduce((s, r) => s + r.market, 0);
  const doneHt = rows.reduce((s, r) => s + r.done, 0);
  const rates = [...new Set(o.lines.map((l) => l.vatRate))];
  // Reprise d'acompte au rythme des travaux, taux par taux ; tout est repris à 100 %.
  const deposits = rates.flatMap((rate) => {
    const total = o.deposits[rate] ?? 0;
    if (!total) return [];
    const mine = rows.filter((r) => r.line.vatRate === rate);
    const market = mine.reduce((s, r) => s + r.market, 0);
    const done = mine.reduce((s, r) => s + r.done, 0);
    const target = market ? roundCents(total * Math.min(Math.max(done / market, 0), 1)) : 0;
    const amountCents = target - (o.depositsUsed[rate] ?? 0);
    return amountCents ? [{ rate, amountCents }] : [];
  });
  const base = rates.map((rate) => ({ rate, cents: rows.filter((r) => r.line.vatRate === rate).reduce((s, r) => s + r.amount, 0) - (deposits.find((d) => d.rate === rate)?.amountCents ?? 0) }));
  const ht = base.reduce((s, b) => s + b.cents, 0);
  const vat = base.reduce((s, b) => s + roundCents((b.cents * b.rate) / 100), 0);
  const worksTtc = rates.reduce((s, rate) => {
    const w = rows.filter((r) => r.line.vatRate === rate).reduce((n, r) => n + r.amount, 0);
    return s + w + roundCents((w * rate) / 100);
  }, 0);
  const ttc = ht + vat;
  // Retenue calculée sur les travaux de la période, avant reprise d'acompte, et jamais plus que ce qui est facturé.
  const retention = Math.max(0, Math.min(roundCents((worksTtc * o.retentionRate) / 100), ttc));
  return { rows, marketHt, doneHt, percent: marketHt ? (doneHt / marketHt) * 100 : 0, deposits, ht, vat, ttc, retention, payable: ttc - retention };
}

/** Ce qui est exigible aujourd'hui sur une facture, et depuis quand (même règle que invoiceDueNow en SQL). */
export function dueNow(i: { totalTtcCents: number; paidCents: number; creditedCents: number; retentionCents: number; retentionDueDate: string | null; dueDate: string | null }, today = new Date().toLocaleDateString("sv-SE", { timeZone: "Europe/Paris" })) {
  const due = i.totalTtcCents - i.paidCents - i.creditedCents;
  const held = !i.retentionDueDate || i.retentionDueDate > today ? i.retentionCents : 0;
  return { cents: Math.max(due - held, 0), held: Math.min(held, Math.max(due, 0)), since: i.retentionCents && due <= i.retentionCents ? (i.retentionDueDate ?? i.dueDate) : i.dueDate };
}
