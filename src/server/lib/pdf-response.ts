import "server-only";
import { NextResponse } from "next/server";
import { z } from "zod";
import { getCtx } from "../auth/session";
import type { Ctx } from "../permissions";
import { AppError } from "./errors";
import { tooMany } from "./limits";

/** Réponse HTTP pour un PDF généré à la volée, après authentification. */
export async function pdfResponse(id: string, make: (ctx: Ctx, id: string) => Promise<{ bytes: Uint8Array; filename: string }>, download: boolean) {
  if (!z.uuid().safeParse(id).success) return NextResponse.json({ error: "Identifiant invalide" }, { status: 400 });
  const ctx = await getCtx({ evenLocked: true });
  if (!ctx) return NextResponse.json({ error: "Non connecté" }, { status: 401 });
  const limited = await tooMany(`pdf:${ctx.userId}`, 60);
  if (limited) return limited;
  try {
    const { bytes, filename } = await make(ctx, id);
    return new NextResponse(Buffer.from(bytes), {
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": `${download ? "attachment" : "inline"}; filename*=UTF-8''${encodeURIComponent(filename)}`,
        "Cache-Control": "private, no-store",
      },
    });
  } catch (e) {
    if (e instanceof AppError) return NextResponse.json({ error: e.message }, { status: e.code === "not_found" ? 404 : e.code === "forbidden" ? 403 : 400 });
    console.error("[pdf]", e);
    return NextResponse.json({ error: "PDF indisponible" }, { status: 500 });
  }
}
