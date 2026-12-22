import { incomingSms, readTwilio, xml } from "@/server/integrations/voice-agent";
import { clientIp, tooMany } from "@/server/lib/limits";

export const maxDuration = 60;

/** SMS reçu sur un numéro d'entreprise : déposé dans la boîte de réception, sans réponse automatique. */
export async function POST(req: Request) {
  const limited = await tooMany(`wh-twilio:${clientIp(req.headers)}`, 1200);
  if (limited) return limited;
  const p = await readTwilio(req);
  if (!p) return new Response("Forbidden", { status: 403 });
  try {
    await incomingSms(p);
  } catch (e) {
    console.error("[sms]", e);
    return new Response("Erreur", { status: 500 });
  }
  return xml('<?xml version="1.0" encoding="UTF-8"?><Response></Response>');
}
