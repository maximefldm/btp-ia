import { photoData } from "@/server/services/connect-admin";
import { PRODUCT_MAP } from "@/lib/connect-catalog";

/** Photo d'un produit. L'adresse change à chaque nouvelle photo (?v=), donc le navigateur peut la garder. */
export async function GET(_: Request, { params }: { params: Promise<{ key: string }> }) {
  const { key } = await params;
  const data = PRODUCT_MAP.has(key) ? await photoData(key) : null;
  if (!data) return new Response(null, { status: 404 });
  return new Response(new Uint8Array(data), { headers: { "Content-Type": "image/webp", "Cache-Control": "public, max-age=31536000, immutable" } });
}
