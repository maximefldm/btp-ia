/** Dates et heures tapées à la main. Les dates circulent en « aaaa-mm-jj », comme dans les formulaires. */
const p2 = (n: number) => String(n).padStart(2, "0");
/** Jour d'une date dans le fuseau de l'appareil. */
export const dayOf = (d: Date) => `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}`;
export const frDate = (iso: string) => (iso ? iso.split("-").reverse().join("/") : "");

/** « 3112 », « 31/12 », « 31 12 26 », « 31122026 ». Sans année : l'année en cours. Null si la date n'existe pas. */
export function parseDate(raw: string, today: string): string | null {
  const parts = raw.trim().split(/\D+/).filter(Boolean);
  const [d, m, y] = parts.length > 1 ? parts : [raw.slice(0, 2), raw.slice(2, 4), raw.slice(4)];
  if (!/^\d{1,2}$/.test(d ?? "") || !/^\d{1,2}$/.test(m ?? "") || !/^(\d{2}|\d{4})?$/.test(y ?? "")) return null;
  const year = !y ? Number(today.slice(0, 4)) : y.length === 2 ? 2000 + Number(y) : Number(y);
  const date = new Date(Date.UTC(year, Number(m) - 1, Number(d)));
  return year >= 1900 && date.getUTCMonth() === Number(m) - 1 && date.getUTCDate() === Number(d) ? date.toISOString().slice(0, 10) : null;
}

/** Les barres se posent toutes seules pendant la frappe ; elles ne gênent pas l'effacement. */
export function maskDate(next: string, before: string): string {
  const clean = next.replace(/[^\d/ .-]/g, "").replace(/[ .-]/g, "/").slice(0, 10);
  if (clean.length <= before.length) return clean;
  return clean.replace(/^(\d{2})(\d)/, "$1/$2").replace(/^(\d{1,2}\/\d{2})(\d)/, "$1/$2").slice(0, 10);
}

/** « 7h30 », « 7:30 », « 730 », « 7 ». */
export function parseTime(raw: string): string | null {
  const m = raw.trim().match(/^(\d{1,2})(?:\s*[h:.\s]\s*(\d{1,2})?|(\d{2}))?$/i);
  if (!m) return null;
  const h = Number(m[1]), min = Number(m[2] ?? m[3] ?? 0);
  return h < 24 && min < 60 ? `${p2(h)}:${p2(min)}` : null;
}

/** Semaines complètes du mois, du lundi au dimanche. */
export function monthGrid(y: number, m: number): string[] {
  const first = new Date(Date.UTC(y, m, 1));
  const lead = (first.getUTCDay() + 6) % 7;
  const days = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
  return Array.from({ length: Math.ceil((lead + days) / 7) * 7 }, (_, i) => new Date(Date.UTC(y, m, 1 - lead + i)).toISOString().slice(0, 10));
}
