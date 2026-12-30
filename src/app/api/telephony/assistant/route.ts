import { NextResponse } from "next/server";
import { readTelnyx } from "@/server/integrations/telnyx";
import { clientIp, tooMany } from "@/server/lib/limits";
import { assistantVariables } from "@/server/services/phone";

/** Début d'un appel : Telnyx demande le nom et l'accueil de l'entreprise appelée. */
export async function POST(req: Request) {
  const limited = await tooMany(`wh-tel:${clientIp(req.headers)}`, 1200);
  if (limited) return limited;
  const raw = await readTelnyx(req);
  if (raw === null) return NextResponse.json({ error: "Signature invalide" }, { status: 401 });
  try {
    const p = (JSON.parse(raw) as { data?: { payload?: { telnyx_agent_target?: string } } }).data?.payload;
    return NextResponse.json({ dynamic_variables: await assistantVariables(p?.telnyx_agent_target ?? "") });
  } catch (e) {
    console.error("[voice-assistant]", e);
    // Sans réponse, l'assistant garde son accueil général.
    return NextResponse.json({ dynamic_variables: {} });
  }
}
