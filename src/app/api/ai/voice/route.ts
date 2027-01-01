import { NextResponse, type NextRequest } from "next/server";
import { getCtx } from "@/server/auth/session";
import { can } from "@/server/permissions";
import { AppError } from "@/server/lib/errors";
import { tooMany } from "@/server/lib/limits";
import { sameOrigin } from "@/server/lib/same-origin";
import { SpeechSilent, transcribe } from "@/server/ai/speech";

export const maxDuration = 60;

/** Phrase dite à l'assistant : transcrite puis oubliée. Le texte est renvoyé, l'assistant est appelé ensuite. */
export async function POST(req: NextRequest) {
  if (!sameOrigin(req)) return NextResponse.json({ error: "Origine refusée" }, { status: 403 });
  const ctx = await getCtx();
  if (!ctx) return NextResponse.json({ error: "Non connecté" }, { status: 401 });
  if (!can(ctx, "ai.use")) return NextResponse.json({ error: "Assistant non autorisé pour votre rôle" }, { status: 403 });
  const limited = await tooMany(`ai-voice:${ctx.userId}`, 20);
  if (limited) return limited;
  const audio = (await req.formData().catch(() => null))?.get("audio");
  if (!(audio instanceof File)) return NextResponse.json({ error: "Enregistrement manquant" }, { status: 400 });
  try {
    return NextResponse.json({ text: await transcribe(ctx, audio) });
  } catch (e) {
    if (e instanceof AppError) return NextResponse.json({ error: e.message, silent: e instanceof SpeechSilent }, { status: e.code === "limit" ? 429 : 400 });
    console.error("[ai-voice]", e);
    return NextResponse.json({ error: "La transcription a rencontré une erreur technique" }, { status: 500 });
  }
}
