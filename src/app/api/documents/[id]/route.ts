import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { getCtx } from "@/server/auth/session";
import { readDocumentFile, INLINE_MIMES } from "@/server/services/documents";
import { AppError } from "@/server/lib/errors";
import { tooMany } from "@/server/lib/limits";

export const maxDuration = 60;

/** Téléchargement d'un document après contrôle des permissions. Jamais d'URL publique. */
export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!z.uuid().safeParse(id).success) return NextResponse.json({ error: "Identifiant invalide" }, { status: 400 });
  const ctx = await getCtx();
  if (!ctx) return NextResponse.json({ error: "Non connecté" }, { status: 401 });
  const limited = await tooMany(`doc:${ctx.userId}`, 300);
  if (limited) return limited;
  try {
    const { doc, bytes } = await readDocumentFile(ctx, id);
    const inline = req.nextUrl.searchParams.get("download") !== "1" && INLINE_MIMES.has(doc.mimeType);
    // Lecture audio/vidéo : Safari exige les requêtes partielles (Range).
    const media = /^(audio|video)\//.test(doc.mimeType);
    const range = media ? req.headers.get("range")?.match(/^bytes=(\d*)-(\d*)$/) : null;
    let body = Buffer.from(bytes);
    let status = 200;
    const extra: Record<string, string> = media ? { "Accept-Ranges": "bytes" } : {};
    if (range && (range[1] || range[2])) {
      const size = bytes.length;
      const start = range[1] ? Number(range[1]) : Math.max(0, size - Number(range[2]));
      const end = range[1] && range[2] ? Math.min(Number(range[2]), size - 1) : size - 1;
      if (start >= size || start > end) return new NextResponse(null, { status: 416, headers: { "Content-Range": `bytes */${size}` } });
      body = body.subarray(start, end + 1);
      status = 206;
      extra["Content-Range"] = `bytes ${start}-${end}/${size}`;
    }
    // Au-delà de 4 Mo, l'hébergeur n'accepte que les réponses envoyées au fil de l'eau.
    const out = body.length > 4_000_000 ? new Response(body).body : body;
    return new NextResponse(out, {
      status,
      headers: {
        ...extra,
        "Content-Type": doc.mimeType,
        "Content-Length": String(body.length),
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
