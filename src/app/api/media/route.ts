import { NextResponse, type NextRequest } from "next/server";
import { getCtx } from "@/server/auth/session";
import { finishOriginal, originalParts, startOriginal } from "@/server/services/media";
import { AppError } from "@/server/lib/errors";
import { tooMany } from "@/server/lib/limits";
import { sameOrigin } from "@/server/lib/same-origin";

export const maxDuration = 60;

/** Envoi d'un original en morceaux : { op: "start" | "parts" | "finish", … }. Les octets vont droit au stockage. */
export async function POST(req: NextRequest) {
  if (!sameOrigin(req)) return NextResponse.json({ error: "Origine refusée" }, { status: 403 });
  const ctx = await getCtx();
  if (!ctx) return NextResponse.json({ error: "Non connecté" }, { status: 401 });
  if (ctx.role === "client") return NextResponse.json({ error: "Non disponible" }, { status: 403 });
  const limited = await tooMany(`media:${ctx.userId}`, 600);
  if (limited) return limited;
  const b = (await req.json().catch(() => null)) as { op?: string; upload?: unknown } | null;
  try {
    if (b?.op === "start") return NextResponse.json(await startOriginal(ctx, b));
    if (b?.op === "parts") return NextResponse.json(await originalParts(ctx, b));
    if (b?.op === "finish") return NextResponse.json(await finishOriginal(ctx, b.upload));
    return NextResponse.json({ error: "Requête invalide" }, { status: 400 });
  } catch (e) {
    // 422 : refus définitif, l'original reste sur le téléphone avec le motif.
    if (e instanceof AppError) return NextResponse.json({ error: e.message }, { status: 422 });
    console.error("[media]", e);
    return NextResponse.json({ error: "Erreur technique" }, { status: 500 });
  }
}
