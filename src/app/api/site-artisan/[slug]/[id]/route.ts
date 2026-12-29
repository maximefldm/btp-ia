import { NextResponse, type NextRequest } from "next/server";
import { clientIp, tooMany } from "@/server/lib/limits";
import { websitePhoto } from "@/server/services/websites";

export const maxDuration = 60;

/** Photo choisie par l'artisan pour son site en ligne. Aucune autre photo n'est lisible ici. */
export async function GET(req: NextRequest, { params }: { params: Promise<{ slug: string; id: string }> }) {
  const { slug, id } = await params;
  const limited = await tooMany(`site-photo:${clientIp(req.headers)}`, 200);
  if (limited) return limited;
  const bytes = await websitePhoto(slug, id);
  if (!bytes) return new NextResponse("Photo introuvable", { status: 404 });
  return new NextResponse(new Uint8Array(bytes), { headers: { "Content-Type": "image/webp", "Content-Length": String(bytes.length), "X-Content-Type-Options": "nosniff", "Cache-Control": "public, max-age=3600, s-maxage=3600" } });
}
