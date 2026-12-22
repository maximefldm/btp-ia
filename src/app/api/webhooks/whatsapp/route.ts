import { timingSafeEqual } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { findByExternalId } from "@/server/integrations/connections";
import { parseWhatsappWebhook, verifyMetaSignature } from "@/server/integrations/whatsapp";
import { clientIp, tooMany } from "@/server/lib/limits";
import { ingestInbound } from "@/server/services/inbox";

export const maxDuration = 60;

/** Vérification de l'abonnement par Meta (jeton défini dans l'application Meta et META_WEBHOOK_VERIFY_TOKEN). */
export async function GET(req: NextRequest) {
  const sp = req.nextUrl.searchParams;
  const expected = Buffer.from(process.env.META_WEBHOOK_VERIFY_TOKEN ?? "");
  const got = Buffer.from(sp.get("hub.verify_token") ?? "");
  if (sp.get("hub.mode") === "subscribe" && expected.length > 0 && expected.length === got.length && timingSafeEqual(expected, got)) {
    return new NextResponse(sp.get("hub.challenge") ?? "", { status: 200, headers: { "Content-Type": "text/plain" } });
  }
  return new NextResponse("Forbidden", { status: 403 });
}

/** Messages WhatsApp reçus, toutes entreprises confondues : routage par phone_number_id. */
export async function POST(req: NextRequest) {
  const limited = await tooMany(`wh-meta:${clientIp(req.headers)}`, 1200);
  if (limited) return limited;
  const raw = await req.text();
  if (raw.length > 1_000_000) return NextResponse.json({ error: "Trop volumineux" }, { status: 413 });
  if (!verifyMetaSignature(raw, req.headers.get("x-hub-signature-256"))) return NextResponse.json({ error: "Signature invalide" }, { status: 401 });
  let payload: unknown;
  try {
    payload = JSON.parse(raw);
  } catch {
    return NextResponse.json({ error: "JSON invalide" }, { status: 400 });
  }
  try {
    for (const m of parseWhatsappWebhook(payload)) {
      const conn = await findByExternalId("whatsapp", m.phoneNumberId);
      if (!conn) continue;
      await ingestInbound(conn, { channel: "whatsapp", externalId: m.id, threadKey: `wa:${m.from}`, fromAddr: `+${m.from}`, fromName: m.name, toAddr: conn.label, subject: null, body: m.text, receivedAt: m.at, meta: { type: m.type } });
    }
  } catch (e) {
    console.error("[whatsapp-webhook]", e);
    return NextResponse.json({ error: "Erreur technique" }, { status: 500 });
  }
  return NextResponse.json({ received: true });
}
