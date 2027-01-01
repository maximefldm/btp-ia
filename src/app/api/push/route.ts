import { NextResponse, type NextRequest } from "next/server";
import { getCtx } from "@/server/auth/session";
import { AppError } from "@/server/lib/errors";
import { rateLimit } from "@/server/lib/rate-limit";
import { sameOrigin } from "@/server/lib/same-origin";
import { removePushSubscription, savePushSubscription } from "@/server/services/push";

export const maxDuration = 60;

/** Abonnement (POST) ou désabonnement (DELETE) de l'appareil aux notifications push. */
export async function POST(req: NextRequest) {
  if (!sameOrigin(req)) return NextResponse.json({ error: "Origine refusée" }, { status: 403 });
  const ctx = await getCtx();
  if (!ctx) return NextResponse.json({ error: "Non connecté" }, { status: 401 });
  if (!(await rateLimit(`push:${ctx.userId}`, 10, 60_000))) return NextResponse.json({ error: "Trop de demandes" }, { status: 429 });
  try {
    await savePushSubscription(ctx, await req.json().catch(() => null), req.headers.get("user-agent"));
    return NextResponse.json({ ok: true });
  } catch (e) {
    if (e instanceof AppError) return NextResponse.json({ error: e.message }, { status: 400 });
    console.error("[push]", e);
    return NextResponse.json({ error: "Erreur technique" }, { status: 500 });
  }
}

export async function DELETE(req: NextRequest) {
  if (!sameOrigin(req)) return NextResponse.json({ error: "Origine refusée" }, { status: 403 });
  const ctx = await getCtx();
  if (!ctx) return NextResponse.json({ error: "Non connecté" }, { status: 401 });
  const body = (await req.json().catch(() => null)) as { endpoint?: unknown } | null;
  if (typeof body?.endpoint !== "string" || body.endpoint.length > 1000) return NextResponse.json({ error: "Requête invalide" }, { status: 400 });
  await removePushSubscription(ctx, body.endpoint);
  return NextResponse.json({ ok: true });
}
