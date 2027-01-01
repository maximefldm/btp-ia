import type { NextRequest } from "next/server";

const IGN = "https://data.geopf.fr";
const FONTS = ["Source Sans Pro Regular", "Source Sans Pro Semibold"];
const int = (s: string | undefined, max: number) => (s != null && /^\d{1,7}$/.test(s) && Number(s) <= max ? Number(s) : null);

/** Adresse IGN d'un morceau de carte : plan vectoriel, photo aérienne ou lettres des noms. Null si la demande n'est pas l'un des trois. */
function source([kind, a, b, c, ...rest]: string[]) {
  if (rest.length) return null;
  if (kind === "police") return c == null && FONTS.includes(a) && /^\d{1,5}-\d{1,5}$/.test(b ?? "") ? `${process.env.MAP_VECTOR_URL ?? IGN}/annexes/ressources/vectorTiles/fonts/${encodeURIComponent(a)}/${b}.pbf` : null;
  const z = int(a, kind === "photo" ? 19 : 18);
  if (z == null) return null;
  const x = int(b, 2 ** z - 1), y = int(c, 2 ** z - 1);
  if (x == null || y == null) return null;
  if (kind === "plan") return `${process.env.MAP_VECTOR_URL ?? IGN}/tms/1.0.0/PLAN.IGN/${z}/${x}/${y}.pbf`;
  if (kind !== "photo") return null;
  return `${process.env.MAP_TILES_URL ?? `${IGN}/wmts`}?${new URLSearchParams({ SERVICE: "WMTS", REQUEST: "GetTile", VERSION: "1.0.0", LAYER: "ORTHOIMAGERY.ORTHOPHOTOS", STYLE: "normal", FORMAT: "image/jpeg", TILEMATRIXSET: "PM", TILEMATRIX: String(z), TILECOL: String(x), TILEROW: String(y) })}`;
}

/**
 * Fond de carte de l'IGN (données publiques, sans clé). Passe par l'app : le navigateur ne contacte aucun autre site.
 * Sans compte ni base de données, pour que l'hébergeur garde chaque morceau et le rende tout de suite à tout le monde.
 */
export async function GET(req: NextRequest, { params }: { params: Promise<{ path: string[] }> }) {
  // Notre carte seulement, pas celle d'un autre site.
  if (!["same-origin", null].includes(req.headers.get("sec-fetch-site"))) return new Response(null, { status: 403 });
  const { path } = await params, url = source(path);
  if (!url) return new Response(null, { status: 400 });
  const res = await fetch(url, { signal: AbortSignal.timeout(10_000), cache: "no-store" }).catch(() => null);
  const keep = (days: number) => ({ "Cache-Control": `public, max-age=${days * 86400}, s-maxage=${days * 86400}, stale-while-revalidate=604800` });
  // Hors de France, il n'y a rien : c'est une réponse, pas une panne.
  if (res && [204, 400, 404].includes(res.status)) return new Response(null, { status: 204, headers: keep(1) });
  if (!res?.ok) return new Response(null, { status: 502, headers: { "Cache-Control": "no-store" } });
  const type = res.headers.get("content-type") ?? "", body = await res.arrayBuffer(), photo = path[0] === "photo";
  if (photo ? !type.startsWith("image/") : !/protobuf|octet-stream/.test(type)) return new Response(null, { status: 502, headers: { "Cache-Control": "no-store" } });
  // Annoncé comme du texte pour que l'hébergeur le compresse (deux fois plus léger) : il ne le fait pas pour « protobuf ».
  return new Response(body, { headers: { "Content-Type": photo ? type : "text/plain", "X-Content-Type-Options": "nosniff", ...keep(30) } });
}
