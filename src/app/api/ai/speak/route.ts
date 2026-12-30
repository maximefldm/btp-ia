import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { getCtx } from "@/server/auth/session";
import { can } from "@/server/permissions";
import { AppError } from "@/server/lib/errors";
import { tooMany } from "@/server/lib/limits";
import { sameOrigin } from "@/server/lib/same-origin";
import { speak, SPEAK_MAX } from "@/server/ai/voice";

export const maxDuration = 60;

const body = z.object({ text: z.string().trim().min(1).max(SPEAK_MAX) });

/** Une phrase de l'assistant, lue par la voix naturelle. Tout refus fait passer l'appareil à sa propre voix. */
export async function POST(req: NextRequest) {
  if (!sameOrigin(req)) return NextResponse.json({ error: "Origine refusée" }, { status: 403 });
  const ctx = await getCtx();
  if (!ctx) return NextResponse.json({ error: "Non connecté" }, { status: 401 });
  if (!can(ctx, "ai.use")) return NextResponse.json({ error: "Assistant non autorisé pour votre rôle" }, { status: 403 });
  const limited = await tooMany(`ai-speak:${ctx.userId}`, 90);
  if (limited) return limited;
  const parsed = body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Texte invalide" }, { status: 400 });
  try {
    return new Response(await speak(ctx, parsed.data.text), { headers: { "Content-Type": "audio/mpeg", "Cache-Control": "private, no-store" } });
  } catch (e) {
    if (e instanceof AppError) return NextResponse.json({ error: e.message }, { status: e.code === "limit" ? 429 : 400 });
    console.error("[ai-speak]", e);
    return NextResponse.json({ error: "Erreur technique" }, { status: 500 });
  }
}
