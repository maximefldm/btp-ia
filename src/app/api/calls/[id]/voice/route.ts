import { NextResponse, type NextRequest } from "next/server";
import { getCtx } from "@/server/auth/session";
import { SpeechDown } from "@/server/ai/speech";
import { AppError } from "@/server/lib/errors";
import { tooMany } from "@/server/lib/limits";
import { sameOrigin } from "@/server/lib/same-origin";
import { hearPhrase } from "@/server/services/call-notes";

export const maxDuration = 60;

/** Une phrase dite pendant un appel que les deux personnes ont accepté d'écrire. Le son est transcrit, jamais gardé. */
export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  if (!sameOrigin(req)) return NextResponse.json({ error: "Origine refusée" }, { status: 403 });
  const ctx = await getCtx();
  if (!ctx) return NextResponse.json({ error: "Session expirée : reconnectez-vous" }, { status: 401 });
  const limited = await tooMany(`call-voice:${ctx.userId}`, 40);
  if (limited) return limited;
  const form = await req.formData().catch(() => null), audio = form?.get("audio");
  if (!(audio instanceof File)) return NextResponse.json({ error: "Son manquant" }, { status: 400 });
  try {
    await hearPhrase(ctx, (await params).id, String(form!.get("device") ?? ""), audio, Number(form!.get("ago")));
    return NextResponse.json({ ok: true });
  } catch (e) {
    // 503 : panne passagère, l'appareil réessaie. Le reste ne passera jamais.
    if (e instanceof AppError) return NextResponse.json({ error: e.message }, { status: e instanceof SpeechDown ? 503 : e.code === "conflict" ? 409 : 400 });
    console.error("[appel écrit]", e);
    return NextResponse.json({ error: "Erreur technique" }, { status: 500 });
  }
}
