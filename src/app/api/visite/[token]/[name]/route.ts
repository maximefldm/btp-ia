import type { NextRequest } from "next/server";
import { clientIp, tooMany } from "@/server/lib/limits";
import { mediaReply } from "@/server/lib/media";
import { sharedRenderFile } from "@/server/services/renders";

export const maxDuration = 60;

/** Fichier d'une visite envoyée au client : le lien personnel sert d'accès. */
export async function GET(req: NextRequest, { params }: { params: Promise<{ token: string; name: string }> }) {
  const { token, name } = await params;
  const limited = await tooMany(`visite:${clientIp(req.headers)}`, 200);
  if (limited) return limited;
  return mediaReply(await sharedRenderFile(token, name, req.headers.get("range")));
}
