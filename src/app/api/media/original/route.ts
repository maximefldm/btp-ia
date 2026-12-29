import { NextResponse, type NextRequest } from "next/server";
import { getCtx } from "@/server/auth/session";
import { maxOriginalBytes, putOriginal } from "@/server/services/media";
import { AppError } from "@/server/lib/errors";
import { sameOrigin } from "@/server/lib/same-origin";

export const maxDuration = 300;

/** Original envoyé d'un bloc, quand le stockage est le disque du serveur. */
export async function PUT(req: NextRequest) {
  if (!sameOrigin(req)) return NextResponse.json({ error: "Origine refusée" }, { status: 403 });
  const ctx = await getCtx();
  if (!ctx) return NextResponse.json({ error: "Non connecté" }, { status: 401 });
  if (ctx.role === "client") return NextResponse.json({ error: "Non disponible" }, { status: 403 });
  if (Number(req.headers.get("content-length")) > maxOriginalBytes()) return NextResponse.json({ error: "Fichier trop lourd" }, { status: 422 });
  try {
    await putOriginal(ctx, req.nextUrl.searchParams.get("id") ?? "", new Uint8Array(await req.arrayBuffer()));
    return NextResponse.json({ state: "done" });
  } catch (e) {
    if (e instanceof AppError) return NextResponse.json({ error: e.message }, { status: 422 });
    console.error("[media]", e);
    return NextResponse.json({ error: "Erreur technique" }, { status: 500 });
  }
}
