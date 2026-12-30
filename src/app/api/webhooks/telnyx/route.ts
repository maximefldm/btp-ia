import { NextResponse, type NextRequest } from "next/server";
import { parseTelnyxEvent, verifyTelnyxSignature } from "@/server/integrations/whatsapp";
import { clientIp, tooMany } from "@/server/lib/limits";
import { handleWhatsappEvent } from "@/server/services/whatsapp";

export const maxDuration = 60;

/** Messages WhatsApp de toutes les entreprises : routage par numéro. Authenticité : signature Ed25519 de Telnyx. */
export async function POST(req: NextRequest) {
  const limited = await tooMany(`wh-telnyx:${clientIp(req.headers)}`, 1200);
  if (limited) return limited;
  const raw = await req.text();
  if (raw.length > 1_000_000) return NextResponse.json({ error: "Trop volumineux" }, { status: 413 });
  if (!verifyTelnyxSignature(raw, req.headers.get("telnyx-signature-ed25519"), req.headers.get("telnyx-timestamp"))) return NextResponse.json({ error: "Signature invalide" }, { status: 401 });
  let json: unknown;
  try {
    json = JSON.parse(raw);
  } catch {
    return NextResponse.json({ error: "JSON invalide" }, { status: 400 });
  }
  try {
    const e = parseTelnyxEvent(json);
    if (e) await handleWhatsappEvent(e);
  } catch (e) {
    console.error("[telnyx-webhook]", e);
    return NextResponse.json({ error: "Erreur technique" }, { status: 500 });
  }
  return NextResponse.json({ received: true });
}
