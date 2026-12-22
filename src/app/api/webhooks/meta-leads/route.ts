import { NextResponse, type NextRequest } from "next/server";
import { parseLeadgenWebhook } from "@/server/integrations/meta-ads";
import { verifyMetaSignature } from "@/server/integrations/whatsapp";
import { clientIp, tooMany } from "@/server/lib/limits";
import { ingestMetaLead } from "@/server/services/leads";

export { GET } from "../whatsapp/route";
export const maxDuration = 60;

/** Demandes déposées sur les formulaires Facebook et Instagram, toutes entreprises confondues : routage par page. */
export async function POST(req: NextRequest) {
  const limited = await tooMany(`wh-meta-leads:${clientIp(req.headers)}`, 1200);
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
    for (const l of parseLeadgenWebhook(payload)) await ingestMetaLead(l.pageId, l.leadId);
  } catch (e) {
    // 500 : Meta renvoie la notification plus tard, les demandes déjà enregistrées sont ignorées.
    console.error("[meta-leads]", e);
    return NextResponse.json({ error: "Erreur technique" }, { status: 500 });
  }
  return NextResponse.json({ received: true });
}
