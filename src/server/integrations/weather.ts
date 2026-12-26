import "server-only";
import type { DayWeather } from "@/lib/weather";

/**
 * Prévisions de MET Norway (institut météorologique norvégien), monde entier, environ neuf jours.
 * Gratuit, sans clé, usage commercial permis (CC BY 4.0) : citer la source. Conditions : s'identifier, garder les réponses en mémoire,
 * coordonnées à quatre décimales au plus. Deux décimales suffisent (1 km) et ne donnent pas l'adresse exacte du chantier.
 */
const URL_ = () => process.env.WEATHER_URL ?? "https://api.met.no/weatherapi/locationforecast/2.0/compact";
const KEEP = 3 * 3600;
const memory = new Map<string, { at: number; days: DayWeather[] }>();

interface Step { time: string; data: { instant: { details: { air_temperature?: number; wind_speed?: number } }; next_1_hours?: { details?: { precipitation_amount?: number } }; next_6_hours?: { details?: { precipitation_amount?: number } } } }

const paris = new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Paris", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", hourCycle: "h23" });

export function toDays(steps: Step[]): DayWeather[] {
  const by = new Map<string, DayWeather & { n: number }>();
  for (const s of steps) {
    const [day, h] = paris.format(new Date(s.time)).split(" ");
    const hour = Number(h.slice(0, 2));
    const d = s.data.instant.details;
    // D'abord heure par heure, puis par tranches de six heures : on ne garde que ce qui touche la journée de travail.
    const hourly = s.data.next_1_hours?.details?.precipitation_amount;
    const block = hourly == null ? s.data.next_6_hours?.details?.precipitation_amount : undefined;
    const end = hour + (hourly == null ? 6 : 1);
    if (end <= 7 || hour >= 18) continue;
    const w = by.get(day) ?? { day, rainMm: 0, windKmh: 0, minC: 99, maxC: -99, n: 0 };
    w.rainMm += hourly ?? (block ?? 0) * (Math.min(end, 18) - Math.max(hour, 7)) / 6;
    if (d.wind_speed != null) w.windKmh = Math.max(w.windKmh, d.wind_speed * 3.6);
    if (d.air_temperature != null) { w.minC = Math.min(w.minC, d.air_temperature); w.maxC = Math.max(w.maxC, d.air_temperature); }
    w.n++;
    by.set(day, w);
  }
  return [...by.values()].filter((w) => w.maxC > -99).map((w) => ({ day: w.day, rainMm: Math.round(w.rainMm * 10) / 10, windKmh: Math.round(w.windKmh), minC: Math.round(w.minC), maxC: Math.round(w.maxC) }));
}

/** Prévisions jour par jour. null = service injoignable : le planning marche sans. */
export async function forecastAt(latitude: number, longitude: number): Promise<DayWeather[] | null> {
  const lat = latitude.toFixed(2), lon = longitude.toFixed(2);
  const key = `${lat},${lon}`;
  const known = memory.get(key);
  if (known && Date.now() - known.at < KEEP * 1000) return known.days;
  try {
    const res = await fetch(`${URL_()}?lat=${lat}&lon=${lon}`, {
      headers: { "User-Agent": `BTP-IA/1.0 ${process.env.APP_URL ?? ""}`.trim(), Accept: "application/json" },
      signal: AbortSignal.timeout(6000),
      next: { revalidate: KEEP },
    });
    if (!res.ok) throw new Error(`réponse ${res.status}`);
    const json = (await res.json()) as { properties: { timeseries: Step[] } };
    const days = toDays(json.properties.timeseries);
    if (memory.size > 500) memory.clear();
    memory.set(key, { at: Date.now(), days });
    return days;
  } catch (e) {
    console.error("[weather]", (e as Error).message);
    return known?.days ?? null;
  }
}
