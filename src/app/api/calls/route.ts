import { after, NextResponse, type NextRequest } from "next/server";
import { getCtx } from "@/server/auth/session";
import { AppError } from "@/server/lib/errors";
import { callKey } from "@/server/lib/call-key";
import { iceServers } from "@/server/lib/ice";
import { tooMany } from "@/server/lib/limits";
import { sameOrigin } from "@/server/lib/same-origin";
import { incomingCall, startCall } from "@/server/services/calls";
import { deliverPendingPush, pushRing } from "@/server/services/push";
import { RING_SECONDS } from "@/lib/calls";

export const maxDuration = 60;

/** Appel qui sonne pour la personne connectée, ou null. */
export async function GET() {
  const ctx = await getCtx();
  if (!ctx) return NextResponse.json({ error: "Non connecté" }, { status: 401 });
  return NextResponse.json({ call: await incomingCall(ctx) }, { headers: { "Cache-Control": "no-store" } });
}

/** Appelle un collègue : ses appareils sonnent aussitôt. */
export async function POST(req: NextRequest) {
  if (!sameOrigin(req)) return NextResponse.json({ error: "Origine refusée" }, { status: 403 });
  const ctx = await getCtx();
  if (!ctx) return NextResponse.json({ error: "Session expirée : reconnectez-vous" }, { status: 401 });
  const limited = await tooMany(`call:${ctx.userId}`, 10);
  if (limited) return limited;
  try {
    const { userId, ...call } = await startCall(ctx, await req.json().catch(() => null));
    if (call.busy) {
      after(() => deliverPendingPush(20));
      return NextResponse.json({ ...call, iceServers: [] });
    }
    after(() => pushRing(ctx.companyId, userId, { title: `${ctx.userName} vous appelle`, body: "Touchez pour répondre", link: "/messages/appels", tag: "call", ringSeconds: RING_SECONDS, call: { id: call.id, name: ctx.userName, video: call.video, key: callKey(call.id, userId, ctx.companyId) } }));
    return NextResponse.json({ ...call, iceServers: await iceServers() });
  } catch (e) {
    if (e instanceof AppError) return NextResponse.json({ error: e.message }, { status: e.code === "forbidden" ? 403 : e.code === "conflict" ? 409 : 400 });
    console.error("[appels]", e);
    return NextResponse.json({ error: "Erreur technique" }, { status: 500 });
  }
}
