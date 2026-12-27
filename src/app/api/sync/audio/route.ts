import { NextResponse, type NextRequest } from "next/server";
import { getCtx } from "@/server/auth/session";
import { applyAudio } from "@/server/services/sync";
import { AppError } from "@/server/lib/errors";
import { rateLimit } from "@/server/lib/rate-limit";
import { sameOrigin } from "@/server/lib/same-origin";

export const maxDuration = 60;

/** Morceau d'enregistrement d'un « Montrer et dire » ou d'une réunion (multipart : id, captureId, file). */
export async function POST(req: NextRequest) {
  if (!sameOrigin(req)) return NextResponse.json({ error: "Origine refusée" }, { status: 403 });
  const ctx = await getCtx();
  if (!ctx) return NextResponse.json({ error: "Non connecté" }, { status: 401 });
  if (ctx.role === "client") return NextResponse.json({ error: "Non disponible" }, { status: 403 });
  if (!(await rateLimit(`sync-audio:${ctx.userId}`, 60, 60_000))) return NextResponse.json({ error: "Trop d'envois, réessai automatique" }, { status: 429 });
  const fd = await req.formData().catch(() => null);
  const file = fd?.get("file"), id = fd?.get("id"), captureId = fd?.get("captureId");
  if (!(file instanceof File) || typeof id !== "string" || typeof captureId !== "string") return NextResponse.json({ error: "Requête invalide" }, { status: 400 });
  try {
    return NextResponse.json(await applyAudio(ctx, id, captureId, file));
  } catch (e) {
    if (e instanceof AppError) return NextResponse.json({ id, status: "rejected", message: e.message });
    console.error("[sync-audio]", e);
    return NextResponse.json({ error: "Erreur technique" }, { status: 500 });
  }
}
