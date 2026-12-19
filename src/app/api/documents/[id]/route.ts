import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { getCtx } from "@/server/auth/session";
import { readDocumentFile, INLINE_MIMES } from "@/server/services/documents";
import { AppError } from "@/server/lib/errors";

/** Téléchargement d'un document après contrôle des permissions. Jamais d'URL publique. */
export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!z.uuid().safeParse(id).success) return NextResponse.json({ error: "Identifiant invalide" }, { status: 400 });
  const ctx = await getCtx();
  if (!ctx) return NextResponse.json({ error: "Non connecté" }, { status: 401 });
  try {
    const { doc, bytes } = await readDocumentFile(ctx, id);
    const inline = req.nextUrl.searchParams.get("download") !== "1" && INLINE_MIMES.has(doc.mimeType);
    return new NextResponse(Buffer.from(bytes), {
      headers: {
        "Content-Type": doc.mimeType,
        "Content-Length": String(bytes.length),
        "Content-Disposition": `${inline ? "inline" : "attachment"}; filename*=UTF-8''${encodeURIComponent(doc.name)}`,
        "Cache-Control": "private, no-store",
        // Le lecteur PDF du navigateur refuse un cadre « sandbox » : on ne l'applique qu'aux autres types.
        "Content-Security-Policy": `default-src 'none'; img-src 'self'; style-src 'unsafe-inline'; frame-ancestors 'self'${doc.mimeType === "application/pdf" ? "" : "; sandbox"}`,
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch (e) {
    if (e instanceof AppError) return NextResponse.json({ error: e.message }, { status: e.code === "not_found" ? 404 : e.code === "forbidden" ? 403 : 400 });
    console.error("[documents]", e);
    return NextResponse.json({ error: "Fichier indisponible" }, { status: 500 });
  }
}
