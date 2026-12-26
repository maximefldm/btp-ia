import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { getCtx } from "@/server/auth/session";
import { INLINE_MIMES } from "@/server/services/documents";
import { readCertificationFile } from "@/server/services/certifications";
import { AppError } from "@/server/lib/errors";
import { tooMany } from "@/server/lib/limits";

/** Justificatif d'une habilitation : l'intéressé et ceux qui gèrent les équipes. */
export async function GET(_: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!z.uuid().safeParse(id).success) return NextResponse.json({ error: "Identifiant invalide" }, { status: 400 });
  const ctx = await getCtx();
  if (!ctx) return NextResponse.json({ error: "Non connecté" }, { status: 401 });
  const limited = await tooMany(`doc:${ctx.userId}`, 300);
  if (limited) return limited;
  try {
    const f = await readCertificationFile(ctx, id);
    const body = Buffer.from(f.bytes);
    // Au-delà de 4 Mo, l'hébergeur n'accepte que les réponses envoyées au fil de l'eau.
    return new NextResponse(body.length > 4_000_000 ? new Response(body).body : body, {
      headers: {
        "Content-Type": f.mime,
        "Content-Length": String(body.length),
        "Content-Disposition": `${INLINE_MIMES.has(f.mime) ? "inline" : "attachment"}; filename*=UTF-8''${encodeURIComponent(f.name)}`,
        "Cache-Control": "private, no-store",
        "Content-Security-Policy": `default-src 'none'; img-src 'self'; style-src 'unsafe-inline'; frame-ancestors 'self'${f.mime === "application/pdf" ? "" : "; sandbox"}`,
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch (e) {
    if (e instanceof AppError) return NextResponse.json({ error: e.message }, { status: e.code === "not_found" ? 404 : e.code === "forbidden" ? 403 : 400 });
    console.error("[habilitations]", e);
    return NextResponse.json({ error: "Fichier indisponible" }, { status: 500 });
  }
}
