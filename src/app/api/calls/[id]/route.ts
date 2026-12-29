import { after, NextResponse, type NextRequest } from "next/server";
import { getCtx } from "@/server/auth/session";
import { AppError } from "@/server/lib/errors";
import { iceServers } from "@/server/lib/ice";
import { tooMany } from "@/server/lib/limits";
import { sameOrigin } from "@/server/lib/same-origin";
import { callState, updateCall } from "@/server/services/calls";
import { deliverPendingPush } from "@/server/services/push";

export const maxDuration = 60;
type Params = { params: Promise<{ id: string }> };

function failed(e: unknown) {
  if (e instanceof AppError) return NextResponse.json({ error: e.message }, { status: e.code === "not_found" ? 404 : e.code === "forbidden" ? 403 : e.code === "conflict" ? 409 : 400 });
  console.error("[appels]", e);
  return NextResponse.json({ error: "Erreur technique" }, { status: 500 });
}

/** État de l'appel, relu par chaque appareil pendant la conversation. */
export async function GET(req: NextRequest, { params }: Params) {
  const ctx = await getCtx();
  if (!ctx) return NextResponse.json({ error: "Non connecté" }, { status: 401 });
  try {
    return NextResponse.json(await callState(ctx, (await params).id, req.nextUrl.searchParams.get("device") ?? ""), { headers: { "Cache-Control": "no-store" } });
  } catch (e) {
    return failed(e);
  }
}

/** Décrocher, échanger une description de connexion, raccrocher ou refuser. */
export async function POST(req: NextRequest, { params }: Params) {
  if (!sameOrigin(req)) return NextResponse.json({ error: "Origine refusée" }, { status: 403 });
  const ctx = await getCtx();
  if (!ctx) return NextResponse.json({ error: "Session expirée : reconnectez-vous" }, { status: 401 });
  const limited = await tooMany(`call-action:${ctx.userId}`, 60);
  if (limited) return limited;
  try {
    const body = (await req.json().catch(() => null)) as { action?: string } | null;
    const r = await updateCall(ctx, (await params).id, body);
    if (r.missed) after(() => deliverPendingPush(20));
    return NextResponse.json(body?.action === "accept" ? { ok: true, iceServers: await iceServers() } : { ok: true });
  } catch (e) {
    return failed(e);
  }
}
