import "server-only";
import { SUP_TYPES, innerPoint, type LandResult } from "@/lib/land";
import { AppError } from "../lib/errors";

/**
 * Données publiques sur un terrain, sans clé et en lecture seule :
 * IGN API Carto (cadastre, Géoportail de l'urbanisme), Géorisques (risques), Géoplateforme (altitude).
 * Une source en panne n'arrête pas les autres : elle est listée dans `missing`.
 */
const CARTO = () => process.env.APICARTO_URL ?? "https://apicarto.ign.fr/api";
// Le domaine sans www coupe la connexion.
const RISKS = () => process.env.GEORISQUES_URL ?? "https://www.georisques.gouv.fr/api/v1";
const NEAREST = () => process.env.PARCEL_SEARCH_URL ?? "https://data.geopf.fr/geocodage/reverse";
const NEAR_METERS = 40;
const ALTI = () => process.env.ALTIMETRY_URL ?? "https://data.geopf.fr/altimetrie/1.0/calcul/alti/rest/elevation.json";

async function json<T>(url: string): Promise<T | null> {
  // Géorisques répond parfois par une page de maintenance pendant quelques secondes.
  for (let attempt = 0; attempt < 3; attempt++) {
    if (attempt) await new Promise((r) => setTimeout(r, 1000 * attempt));
    try {
      const res = await fetch(url, { headers: { Accept: "application/json" }, signal: AbortSignal.timeout(15_000) });
      if (res.ok) return (await res.json()) as T;
      if (res.status < 500 && res.status !== 429) break;
    } catch {
      // nouvel essai, puis source déclarée manquante
    }
  }
  console.error("[land] source injoignable", new URL(url).pathname);
  return null;
}

type Props = Record<string, string | number | boolean | null | undefined>;
type Feature = { properties?: Props; geometry?: { type: string; coordinates: unknown } };
interface Collection { features?: Feature[] }
const text = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim().slice(0, 500) : typeof v === "number" ? String(v) : null);
const https = (v: unknown) => (typeof v === "string" && /^https?:\/\/[^\s"<>]+$/.test(v) ? v.replace(/^http:/, "https:") : null);
const at = (lon: number, lat: number) => encodeURIComponent(JSON.stringify({ type: "Point", coordinates: [Number(lon.toFixed(6)), Number(lat.toFixed(6))] }));

/** Paris, Lyon et Marseille : le cadastre attend le code de la ville et celui de l'arrondissement. */
function communeOf(insee: string): { code_insee: string } & Record<string, string> {
  const city = insee.startsWith("751") ? "75056" : insee.startsWith("132") ? "13055" : /^6938\d$/.test(insee) ? "69123" : null;
  return city ? { code_insee: city, code_arr: insee.slice(2) } : { code_insee: insee };
}
const far = (f: Feature, lon: number, lat: number) => {
  const ring = parcelOf(f)?.ring;
  if (!ring) return Infinity;
  const [x, y] = innerPoint(ring);
  return Math.hypot((x - lon) * Math.cos((lat * Math.PI) / 180), y - lat);
};

function parcelOf(f: Feature | undefined): LandResult["parcel"] {
  if (!f?.properties || !f.geometry) return null;
  const polygons = (f.geometry.type === "MultiPolygon" ? f.geometry.coordinates : [f.geometry.coordinates]) as [number, number][][][];
  const ring = polygons.map((p) => p[0]).sort((a, b) => b.length - a.length)[0];
  if (!ring || ring.length < 4) return null;
  const p = f.properties;
  return { id: text(p.idu) ?? "", section: text(p.section) ?? "", number: text(p.numero) ?? "", areaM2: Number(p.contenance) || null, ring: ring.slice(0, 2000).map(([lon, lat]) => [lon, lat]) };
}

type Risk = { present?: boolean; libelle?: string; libelleStatutCommune?: string | null; libelleStatutAdresse?: string | null };
/** « present » vaut pour la commune entière : seul le statut de l'adresse dit si le terrain est concerné. */
function risksOf(group: Record<string, Risk> | undefined): NonNullable<LandResult["risks"]> {
  return Object.values(group ?? {}).filter((r) => r?.libelle).map((r) => {
    const here = text(r.libelleStatutAdresse);
    const level = !r.present || (here && /non concern|non exist/i.test(here)) ? "none" : !here || /inconnu|non connu/i.test(here) ? "area" : "here";
    return { label: r.libelle!, level, detail: (level === "here" ? here : text(r.libelleStatutCommune))?.split(" - ")[1] ?? null };
  });
}

export async function studyLand(o: { latitude: number; longitude: number; inseeCode: string; section?: string | null; number?: string | null }): Promise<{ latitude: number; longitude: number; result: LandResult }> {
  const missing: string[] = [];
  const exact = o.section && o.number;
  const byRef = (insee: string, section: string, number: string) => json<Collection>(`${CARTO()}/cadastre/parcelle?${new URLSearchParams({ ...communeOf(insee), section: section.toUpperCase().padStart(2, "0"), numero: number.padStart(4, "0") })}`);
  const cadastre = exact ? await byRef(o.inseeCode, o.section!, o.number!) : await json<Collection>(`${CARTO()}/cadastre/parcelle?geom=${at(o.longitude, o.latitude)}`);
  if (!cadastre) missing.push("cadastre");
  // Communes fusionnées : la même section et le même numéro peuvent exister plusieurs fois. On garde la plus proche de l'adresse.
  const matches = [...(cadastre?.features ?? [])].sort((a, b) => far(a, o.longitude, o.latitude) - far(b, o.longitude, o.latitude));
  let parcel = parcelOf(matches[0]);
  if (parcel && exact && matches.length > 1) parcel.doubt = "several";
  if (cadastre && !parcel && !exact) {
    // Beaucoup d'adresses sont placées sur la rue : on prend la parcelle la plus proche, signalée comme à confirmer.
    const near = await json<Collection>(`${NEAREST()}?index=parcel&limit=1&lon=${o.longitude.toFixed(6)}&lat=${o.latitude.toFixed(6)}`);
    const p = near?.features?.[0]?.properties;
    const found = p && Number(p.distance) <= NEAR_METERS ? await byRef(`${p.departmentcode}${p.municipalitycode}`, String(p.section), String(p.number)) : null;
    parcel = parcelOf(found?.features?.find((f) => f.properties?.idu === p?.id));
    if (parcel) parcel.doubt = "nearest";
  }
  // Référence donnée par la personne mais introuvable : étudier un autre terrain serait trompeur.
  if (exact && !parcel) throw new AppError(cadastre ? `Parcelle ${o.section} ${o.number} introuvable dans cette commune` : "Le cadastre ne répond pas : réessayez dans quelques minutes", "invalid");

  const [longitude, latitude] = parcel ? innerPoint(parcel.ring) : [o.longitude, o.latitude];
  const geom = at(longitude, latitude);
  const gpu = (layer: string) => json<Collection>(`${CARTO()}/gpu/${layer}?geom=${geom}`);
  // Altitude sur le contour de la parcelle : 40 points suffisent pour le dénivelé.
  const step = parcel ? Math.ceil(parcel.ring.length / 40) : 1;
  const points = [[longitude, latitude], ...(parcel?.ring.filter((_, i) => i % step === 0) ?? [])];
  const alti = new URLSearchParams({ lon: points.map((p) => p[0].toFixed(6)).join("|"), lat: points.map((p) => p[1].toFixed(6)).join("|"), resource: "ign_rge_alti_wld", delimiter: "|", zonly: "false" });

  const [commune, zones, sup, prescriptions, infos, risks, elevation] = await Promise.all([
    json<Collection>(`${CARTO()}/gpu/municipality?insee=${encodeURIComponent(communeOf(o.inseeCode).code_insee)}`),
    gpu("zone-urba"),
    gpu("assiette-sup-s"),
    gpu("prescription-surf"),
    gpu("info-surf"),
    json<{ risquesNaturels?: Record<string, Risk>; risquesTechnologiques?: Record<string, Risk> }>(`${RISKS()}/resultats_rapport_risque?latlon=${longitude.toFixed(6)},${latitude.toFixed(6)}`),
    json<{ elevations?: { z?: number }[] }>(`${ALTI()}?${alti}`),
  ]);
  if (!zones) missing.push("zonage d'urbanisme");
  if (!sup || !prescriptions || !infos) missing.push("servitudes et prescriptions");
  const riskList = risks && [...risksOf(risks.risquesNaturels), ...risksOf(risks.risquesTechnologiques)];
  if (!riskList?.length) missing.push("risques");
  const z = (elevation?.elevations ?? []).map((e) => e.z).filter((v): v is number => typeof v === "number" && v > -1000);
  if (!z.length) missing.push("altitude");
  const isRnu = commune?.features?.[0]?.properties?.is_rnu;

  const list = (c: Collection | null, kind: "sup" | "prescription" | "info") =>
    (c?.features ?? []).flatMap(({ properties: p }) => {
      const code = text(p?.suptype)?.toUpperCase() ?? null;
      const raw = p && (text(p.nomsuplitt) ?? text(p.libelle) ?? text(p.nomass) ?? text(p.txt) ?? text(p.suptype));
      // Certains noms sont des codes internes (« I4_444619258_ass ») : la nature de la servitude suffit alors.
      const plain = code && SUP_TYPES[code];
      const label = plain ? (!raw || raw.includes("_") ? plain : raw.toLowerCase().startsWith(plain.toLowerCase()) ? raw : `${plain} : ${raw}`) : raw;
      return label ? [{ kind, label, code }] : [];
    });
  const constraints = [...list(sup, "sup"), ...list(prescriptions, "prescription"), ...list(infos, "info")];
  return {
    latitude,
    longitude,
    result: {
      parcel,
      zones: zones && (zones.features ?? []).flatMap(({ properties: p }) => (p ? [{ label: text(p.libelle) ?? "Zone", type: text(p.typezone), description: text(p.libelong), url: https(p.urlfic) }] : [])),
      rnu: isRnu == null ? null : isRnu === true || isRnu === "true",
      constraints: sup || prescriptions || infos ? constraints.filter((c, i) => constraints.findIndex((x) => x.label === c.label && x.kind === c.kind) === i) : null,
      risks: riskList?.length ? riskList : null,
      relief: z.length ? { min: Math.min(...z), max: Math.max(...z), points: z.length } : null,
      missing,
    },
  };
}
