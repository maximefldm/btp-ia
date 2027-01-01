import "server-only";

export interface GeoResult {
  label: string;
  latitude: number;
  longitude: number;
  city?: string;
  postalCode?: string;
  inseeCode?: string;
  score: number;
}

/**
 * Géocodage via le service public Géoplateforme (Base Adresse Nationale), sans clé.
 * Retourne plusieurs candidats pour détecter les adresses ambiguës. Échec réseau = [] (non bloquant).
 */
export async function geocode(address: string, limit = 3): Promise<GeoResult[]> {
  if (!address.trim()) return [];
  try {
    const url = `https://data.geopf.fr/geocodage/search?q=${encodeURIComponent(address)}&limit=${limit}`;
    const res = await fetch(url, { signal: AbortSignal.timeout(4000) });
    if (!res.ok) return [];
    const json = (await res.json()) as {
      features: { geometry: { coordinates: [number, number] }; properties: { label: string; city?: string; postcode?: string; citycode?: string; score: number } }[];
    };
    return json.features.map((f) => ({
      label: f.properties.label,
      longitude: f.geometry.coordinates[0],
      latitude: f.geometry.coordinates[1],
      city: f.properties.city,
      postalCode: f.properties.postcode,
      inseeCode: f.properties.citycode,
      score: f.properties.score,
    }));
  } catch {
    return [];
  }
}

/** Adresse fiable si un seul candidat net (score élevé et écart suffisant avec le second). */
export function unambiguous(results: GeoResult[]): GeoResult | null {
  const [a, b] = results;
  if (!a || a.score < 0.6) return null;
  if (b && b.score > a.score - 0.1 && b.label !== a.label) return null;
  return a;
}
