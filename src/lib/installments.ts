import { addDays } from "./workdays";

/**
 * Paiement étalé par l'entreprise elle-même. Au-delà de 50 jours après les travaux, ou avec des frais, ce serait un crédit
 * à la consommation (C. conso. L312-4, 4°) : on s'arrête à 47 jours, ce qui laisse un second essai de débit dans le délai.
 */
export const LAST_DAY = 47;
export const RETRY_DAYS = 3;
export const MIN_SPLIT_CENTS = 10_000;
const MAX_SPAN: Record<number, number> = { 2: 30, 3: 45 };

export type Part = { on: string; cents: number };

/** Échéances : la première aujourd'hui, les autres à intervalles égaux. Null quand il ne reste plus assez de jours. */
export function splitPayment(cents: number, times: number, today: string, worksOn: string): Part[] | null {
  if (!(times in MAX_SPAN) || cents < MIN_SPLIT_CENTS) return null;
  const left = Math.round((Date.parse(addDays(worksOn, LAST_DAY)) - Date.parse(today)) / 86_400_000);
  const span = Math.min(MAX_SPAN[times], left);
  if (span < 10 * (times - 1)) return null;
  const each = Math.floor(cents / times);
  return Array.from({ length: times }, (_, k) => ({ on: addDays(today, Math.round((span * k) / (times - 1))), cents: k ? each : cents - each * (times - 1) }));
}
