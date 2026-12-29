import { roundCents } from "./format";
import { addDays } from "./workdays";

/**
 * Retards de paiement : montants réclamables. Calculs purs.
 * Client professionnel : pénalités de plein droit dès le lendemain de l'échéance + 40 € par facture (C. com. L441-10 et D441-5).
 * Client particulier : pas de forfait, intérêts au taux légal à partir de la mise en demeure seulement (C. civ. 1231-6).
 */

/** Taux de l'intérêt légal, créancier professionnel, par semestre (arrêtés du ministre de l'Économie). À compléter en janvier et en juillet. */
export const LEGAL_RATES: Record<string, number> = { "2026-1": 2.62, "2026-2": 2.75, "2027-1": 3.33 };
const semester = (day: string) => `${day.slice(0, 4)}-${Number(day.slice(5, 7)) <= 6 ? 1 : 2}`;
export function legalRate(day: string) {
  const known = Object.keys(LEGAL_RATES).sort();
  const s = semester(day);
  const key = LEGAL_RATES[s] !== undefined ? s : (known.filter((k) => k < s).at(-1) ?? known[0]);
  return { rate: LEGAL_RATES[key], key, exact: key === s };
}
export const semesterFr = (key: string) => `${key.endsWith("1") ? "1er" : "2e"} semestre ${key.slice(0, 4)}`;

/** Taux annuel écrit par l'entreprise (« 10 % ») ; sinon null = trois fois le taux légal, imprimé par défaut sur les factures. */
export function ownRate(text: string | null | undefined) {
  const m = text?.match(/(\d{1,2}(?:[.,]\d{1,2})?)\s*%/);
  return m ? Number(m[1].replace(",", ".")) : null;
}

export const FIXED_FEE = 4000;
const DAY = 86_400_000;
const ms = (d: string) => Date.parse(`${d}T12:00:00Z`);

export interface Claim { remainingCents: number; penaltyCents: number; feeCents: number; totalCents: number; lateDays: number; rate: number | null; rateNote: string }

export function claimOf(o: { remainingCents: number; since: string; on: string; pro: boolean; rateText?: string | null }): Claim {
  const lateDays = Math.max(Math.round((ms(o.on) - ms(o.since)) / DAY), 0);
  if (!o.pro || !lateDays) return { remainingCents: o.remainingCents, penaltyCents: 0, feeCents: 0, totalCents: o.remainingCents, lateDays, rate: null, rateNote: "" };
  const own = ownRate(o.rateText);
  // Semestre par semestre, le taux légal change. Jamais sous le minimum légal, même si l'entreprise a écrit moins.
  let sum = 0, last = 0, guessed = "";
  for (let from = addDays(o.since, 1); from <= o.on; ) {
    const half = from.slice(5, 7) <= "06" ? `${from.slice(0, 4)}-06-30` : `${from.slice(0, 4)}-12-31`;
    const to = half < o.on ? half : o.on;
    const l = legalRate(from);
    const min = Math.round(l.rate * 300) / 100;
    last = Math.max(own ?? min, min);
    if (last === min && !l.exact) guessed = l.key;
    sum += (o.remainingCents * last * (Math.round((ms(to) - ms(from)) / DAY) + 1)) / 36_500;
    from = addDays(to, 1);
  }
  const penaltyCents = roundCents(sum);
  const rateNote = [own && own === last ? "taux de vos factures" : "trois fois le taux de l'intérêt légal", guessed ? `dernier taux connu : ${semesterFr(guessed)}` : ""].filter(Boolean).join(", ");
  return { remainingCents: o.remainingCents, penaltyCents, feeCents: FIXED_FEE, totalCents: o.remainingCents + penaltyCents + FIXED_FEE, lateDays, rate: last, rateNote };
}

/** Étapes des relances, en jours après l'échéance. */
export const REMINDER_DEFAULTS = { first: 7, second: 14, notice: 30, deadline: 15 };
export type ReminderDelays = typeof REMINDER_DEFAULTS;
/** Fin du délai pour agir en justice : deux ans contre un particulier (C. conso. L218-2), cinq contre un professionnel (C. com. L110-4). */
export const timeLimit = (since: string, pro: boolean) => `${Number(since.slice(0, 4)) + (pro ? 5 : 2)}${since.slice(4) === "-02-29" ? "-02-28" : since.slice(4)}`;
