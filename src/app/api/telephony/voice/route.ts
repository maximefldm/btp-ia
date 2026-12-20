import { incomingCall, readTwilio, xml } from "@/server/integrations/voice-agent";

/** Appel entrant sur un numéro d'entreprise (Twilio). Authenticité : signature X-Twilio-Signature. */
export async function POST(req: Request) {
  const p = await readTwilio(req);
  if (!p) return new Response("Forbidden", { status: 403 });
  try {
    return xml(await incomingCall(p));
  } catch (e) {
    console.error("[voice]", e);
    return xml('<?xml version="1.0" encoding="UTF-8"?><Response><Say language="fr-FR">Désolé, une erreur est survenue. Merci de rappeler plus tard.</Say><Hangup/></Response>');
  }
}
