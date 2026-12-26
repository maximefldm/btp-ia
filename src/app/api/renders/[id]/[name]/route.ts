import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { getCtx } from "@/server/auth/session";
import { AppError } from "@/server/lib/errors";
import { tooMany } from "@/server/lib/limits";
import { mediaReply } from "@/server/lib/media";
import { renderFile } from "@/server/services/renders";

export const maxDuration = 60;

/** Image ou film calculé, après contrôle des droits sur le plan. */
export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string; name: string }> }) {
  const { id, name } = await params;
  const ctx = await getCtx();
  if (!ctx) return NextResponse.json({ error: "Non connecté" }, { status: 401 });
  const limited = await tooMany(`rendu:${ctx.userId}`, 300);
  if (limited) return limited;
  try {
    return mediaReply(z.uuid().safeParse(id).success ? await renderFile(ctx, id, name, req.headers.get("range")) : null);
  } catch (e) {
    if (!(e instanceof AppError)) console.error("[rendus]", e);
    return mediaReply(null);
  }
}
