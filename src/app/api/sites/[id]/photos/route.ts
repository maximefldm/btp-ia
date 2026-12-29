import { NextResponse, type NextRequest } from "next/server";
import { getCtx } from "@/server/auth/session";
import { maxOriginalBytes, siteMedia } from "@/server/services/media";
import { AppError } from "@/server/lib/errors";
import { tooMany } from "@/server/lib/limits";

/** Endroits et dernières photos d'un chantier, pour l'appareil photo (choix de l'endroit, « Même cadrage »). */
export async function GET(_: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const ctx = await getCtx();
  if (!ctx) return NextResponse.json({ error: "Non connecté" }, { status: 401 });
  if (ctx.role === "client") return NextResponse.json({ error: "Non disponible" }, { status: 403 });
  const limited = await tooMany(`site-photos:${ctx.userId}`, 60);
  if (limited) return limited;
  try {
    const { items, zones } = await siteMedia(ctx, (await params).id, 200);
    const photos = items.filter((i) => i.kind === "photo").map(({ id, at, zoneId }) => ({ id, at, zoneId }));
    return NextResponse.json({ zones, photos, maxFileBytes: maxOriginalBytes() }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (e) {
    if (e instanceof AppError) return NextResponse.json({ error: e.message }, { status: e.code === "forbidden" ? 403 : 404 });
    console.error("[photos]", e);
    return NextResponse.json({ error: "Erreur technique" }, { status: 500 });
  }
}
