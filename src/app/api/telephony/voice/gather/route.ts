import { callTurn, readTwilio, xml } from "@/server/integrations/voice-agent";

/** Réponse parlée de l'appelant (reconnaissance vocale Twilio), puis réplique de l'agent vocal. */
export async function POST(req: Request) {
  const p = await readTwilio(req);
  if (!p) return new Response("Forbidden", { status: 403 });
  try {
    return xml(await callTurn(p));
  } catch (e) {
    console.error("[voice-gather]", e);
    return xml('<?xml version="1.0" encoding="UTF-8"?><Response><Say language="fr-FR">Merci, votre message est enregistré. Au revoir.</Say><Hangup/></Response>');
  }
}
