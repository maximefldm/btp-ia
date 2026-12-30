import type { NextRequest } from "next/server";
import { clientIp, tooMany } from "@/server/lib/limits";
import { openVoiceTicket } from "@/server/services/inbox-voice";

/** Message vocal envoyé à un client, par lien signé de deux heures : WhatsApp vient le chercher. */
export async function GET(req: NextRequest, { params }: { params: Promise<{ token: string }> }) {
  const limited = await tooMany(`inbox-voice:${clientIp(req.headers)}`, 300);
  if (limited) return limited;
  const v = await openVoiceTicket((await params).token).catch(() => null);
  if (!v) return new Response("Introuvable", { status: 404 });
  return new Response(new Uint8Array(v.bytes), { headers: { "Content-Type": v.mime === "audio/ogg" ? "audio/ogg; codecs=opus" : v.mime, "Content-Length": String(v.bytes.length), "Cache-Control": "private, max-age=3600", "X-Robots-Tag": "noindex", "X-Content-Type-Options": "nosniff" } });
}
