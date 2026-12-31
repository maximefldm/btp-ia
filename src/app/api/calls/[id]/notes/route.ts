import { NextResponse, type NextRequest } from "next/server";
import { getCtx } from "@/server/auth/session";
import { AppError } from "@/server/lib/errors";
import { tooMany } from "@/server/lib/limits";
import { sameOrigin } from "@/server/lib/same-origin";
import { moveNotes } from "@/server/services/call-notes";

/** Écrire l'appel : proposer, accepter, refuser, arrêter. Il faut être connecté : la clé de sonnerie d'un téléphone ne suffit pas. */
export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  if (!sameOrigin(req)) return NextResponse.json({ error: "Origine refusée" }, { status: 403 });
  const ctx = await getCtx();
  if (!ctx) return NextResponse.json({ error: "Session expirée : reconnectez-vous" }, { status: 401 });
  const limited = await tooMany(`call-notes:${ctx.userId}`, 20);
  if (limited) return limited;
  try {
    await moveNotes(ctx, (await params).id, await req.json().catch(() => null));
    return NextResponse.json({ ok: true });
  } catch (e) {
    if (e instanceof AppError) return NextResponse.json({ error: e.message }, { status: e.code === "not_found" ? 404 : e.code === "forbidden" ? 403 : e.code === "conflict" ? 409 : 400 });
    console.error("[appel écrit]", e);
    return NextResponse.json({ error: "Erreur technique" }, { status: 500 });
  }
}
