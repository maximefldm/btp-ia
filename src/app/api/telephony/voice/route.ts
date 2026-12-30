import { sayAndHangup, toAssistant } from "@/server/integrations/phone";
import { readTelnyx } from "@/server/integrations/telnyx";
import { clientIp, tooMany } from "@/server/lib/limits";
import { incomingCall } from "@/server/services/phone";

export const maxDuration = 60;

/** Appel entrant sur un numéro d'entreprise. Authenticité : signature Ed25519 de Telnyx. */
export async function POST(req: Request) {
  const limited = await tooMany(`wh-tel:${clientIp(req.headers)}`, 1200);
  if (limited) return limited;
  const raw = await readTelnyx(req);
  if (raw === null) return new Response("Forbidden", { status: 403 });
  try {
    const r = await incomingCall(Object.fromEntries(new URLSearchParams(raw)));
    return "say" in r ? sayAndHangup(r.say) : toAssistant(r.assistantId);
  } catch (e) {
    console.error("[voice]", e);
    return sayAndHangup("Désolé, une erreur est survenue. Merci de rappeler plus tard.");
  }
}
