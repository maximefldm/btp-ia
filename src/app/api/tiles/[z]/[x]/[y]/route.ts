import { NextResponse, type NextRequest } from "next/server";
import { getCtx } from "@/server/auth/session";
import { tooMany } from "@/server/lib/limits";

const TILES = () => process.env.MAP_TILES_URL ?? "https://data.geopf.fr/wmts";

/** Fond de carte Plan IGN (données publiques, sans clé). Passe par l'app : le navigateur ne contacte aucun autre site. */
export async function GET(_: NextRequest, { params }: { params: Promise<{ z: string; x: string; y: string }> }) {
  const [z, x, y] = Object.values(await params).map(Number);
  if (![z, x, y].every(Number.isInteger) || z < 0 || z > 19 || x < 0 || y < 0 || x >= 2 ** z || y >= 2 ** z) return NextResponse.json({ error: "Tuile invalide" }, { status: 400 });
  const ctx = await getCtx();
  if (!ctx) return NextResponse.json({ error: "Non connecté" }, { status: 401 });
  const limited = await tooMany(`tiles:${ctx.userId}`, 1500);
  if (limited) return limited;
  const q = new URLSearchParams({ SERVICE: "WMTS", REQUEST: "GetTile", VERSION: "1.0.0", LAYER: "GEOGRAPHICALGRIDSYSTEMS.PLANIGNV2", STYLE: "normal", FORMAT: "image/png", TILEMATRIXSET: "PM", TILEMATRIX: String(z), TILECOL: String(x), TILEROW: String(y) });
  const res = await fetch(`${TILES()}?${q}`, { signal: AbortSignal.timeout(10_000), next: { revalidate: 604800 } }).catch(() => null);
  if (!res?.ok || !res.headers.get("content-type")?.startsWith("image/")) return new NextResponse(null, { status: 404 });
  return new NextResponse(await res.arrayBuffer(), { headers: { "Content-Type": "image/png", "Cache-Control": "private, max-age=604800", "X-Content-Type-Options": "nosniff" } });
}
