import type { NextRequest } from "next/server";
import { clientIp, tooMany } from "@/server/lib/limits";
import { openSocialPhoto } from "@/server/lib/social-photo";

export const maxDuration = 30;

/** Photo d'une publication, par lien signé et temporaire : pour Instagram, ou pour la partager depuis le téléphone. */
export async function GET(req: NextRequest, { params }: { params: Promise<{ token: string }> }) {
  const limited = await tooMany(`social-photo:${clientIp(req.headers)}`, 120);
  if (limited) return limited;
  const bytes = await openSocialPhoto((await params).token);
  if (!bytes) return new Response("Introuvable", { status: 404 });
  return new Response(new Uint8Array(bytes), { headers: { "Content-Type": "image/jpeg", "Cache-Control": "private, max-age=3600", "X-Robots-Tag": "noindex", "X-Content-Type-Options": "nosniff" } });
}
