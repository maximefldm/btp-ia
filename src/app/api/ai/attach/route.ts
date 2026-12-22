import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { getCtx } from "@/server/auth/session";
import { can } from "@/server/permissions";
import { AppError } from "@/server/lib/errors";
import { rateLimit } from "@/server/lib/rate-limit";
import { sameOrigin } from "@/server/lib/same-origin";
import { uploadDocument } from "@/server/services/documents";

export const maxDuration = 60;

/** Pièce jointe donnée à l'assistant (photo, plan, Kbis, grille tarifaire…) : enregistrée comme document, puis analysée avec view_document. */
export async function POST(req: NextRequest) {
  if (!sameOrigin(req)) return NextResponse.json({ error: "Origine refusée" }, { status: 403 });
  const ctx = await getCtx();
  if (!ctx) return NextResponse.json({ error: "Non connecté" }, { status: 401 });
  if (!can(ctx, "ai.use") || !can(ctx, "documents.write")) return NextResponse.json({ error: "Non autorisé pour votre rôle" }, { status: 403 });
  if (!(await rateLimit(`ai-attach:${ctx.userId}`, 20, 60_000))) return NextResponse.json({ error: "Trop d'envois, patientez une minute" }, { status: 429 });
  const fd = await req.formData().catch(() => null);
  const file = fd?.get("file");
  if (!(file instanceof File) || !file.size) return NextResponse.json({ error: "Fichier manquant" }, { status: 400 });
  const siteId = z.uuid().safeParse(fd?.get("siteId")).data ?? null;
  try {
    const doc = await uploadDocument(ctx, { siteId, visibility: "internal", description: "Transmis à l'assistant" }, { name: file.name, bytes: new Uint8Array(await file.arrayBuffer()) });
    return NextResponse.json({ id: doc.id, name: doc.name });
  } catch (e) {
    if (e instanceof AppError) return NextResponse.json({ error: e.message }, { status: 400 });
    console.error("[ai-attach]", e);
    return NextResponse.json({ error: "Envoi impossible" }, { status: 500 });
  }
}
