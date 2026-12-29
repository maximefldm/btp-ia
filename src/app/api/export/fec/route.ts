import { NextResponse, type NextRequest } from "next/server";
import { getCtx } from "@/server/auth/session";
import { AppError } from "@/server/lib/errors";
import { tooMany } from "@/server/lib/limits";
import { buildFec } from "@/server/services/exports";

export const maxDuration = 60;

/** Fichier des écritures comptables (FEC) de la période demandée. */
export async function GET(req: NextRequest) {
  const ctx = await getCtx({ evenLocked: true });
  if (!ctx) return NextResponse.json({ error: "Non connecté" }, { status: 401 });
  const limited = await tooMany(`fec:${ctx.userId}`, 20, 60 * 60_000);
  if (limited) return limited;
  try {
    const f = await buildFec(ctx, req.nextUrl.searchParams.get("from") ?? "", req.nextUrl.searchParams.get("to") ?? "");
    return new NextResponse(f.content, { headers: { "Content-Type": "text/plain; charset=utf-8", "Content-Disposition": `attachment; filename="${f.filename}"`, "Cache-Control": "private, no-store" } });
  } catch (e) {
    if (e instanceof AppError) return NextResponse.json({ error: e.message }, { status: e.code === "forbidden" ? 403 : 400 });
    console.error("[fec]", e);
    return NextResponse.json({ error: "Export impossible" }, { status: 500 });
  }
}
