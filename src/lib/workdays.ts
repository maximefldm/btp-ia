/** Jours ouvrés français (lundi à vendredi, hors jours fériés légaux). Dates au format AAAA-MM-JJ. */
const DAY = 86_400_000;
const ms = (d: string) => Date.parse(`${d}T12:00:00Z`);
const iso = (t: number) => new Date(t).toISOString().slice(0, 10);

const cache = new Map<number, Set<string>>();
function holidays(year: number) {
  const known = cache.get(year);
  if (known) return known;
  // Dimanche de Pâques (algorithme de Meeus).
  const a = year % 19, b = Math.floor(year / 100), c = year % 100;
  const h = (19 * a + b - Math.floor(b / 4) - Math.floor((b - Math.floor((b + 8) / 25) + 1) / 3) + 15) % 30;
  const l = (32 + 2 * (b % 4) + 2 * Math.floor(c / 4) - h - (c % 4)) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const n = h + l - 7 * m + 114;
  const easter = Date.UTC(year, Math.floor(n / 31) - 1, (n % 31) + 1, 12);
  const set = new Set([...["01-01", "05-01", "05-08", "07-14", "08-15", "11-01", "11-11", "12-25"].map((d) => `${year}-${d}`), iso(easter + DAY), iso(easter + 39 * DAY), iso(easter + 50 * DAY)]);
  cache.set(year, set);
  return set;
}

export const addDays = (d: string, n: number) => iso(ms(d) + n * DAY);
export const isWorkday = (d: string) => ![0, 6].includes(new Date(ms(d)).getUTCDay()) && !holidays(Number(d.slice(0, 4))).has(d);
/** Premier jour ouvré à partir de cette date (elle comprise). */
export function nextWorkday(d: string) {
  while (!isWorkday(d)) d = addDays(d, 1);
  return d;
}
/** Dernier jour d'un travail de n jours ouvrés qui commence le jour ouvré `start`. */
export function endAfter(start: string, n: number) {
  let d = start;
  for (let i = 1; i < n; i++) d = nextWorkday(addDays(d, 1));
  return d;
}
/** Jours ouvrés entre deux dates incluses (0 si l'intervalle est vide). */
export function workdays(from: string, to: string) {
  const out: string[] = [];
  for (let d = from; d <= to && out.length < 1500; d = addDays(d, 1)) if (isWorkday(d)) out.push(d);
  return out;
}
