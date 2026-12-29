import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { getCtx } from "@/server/auth/session";
import { INLINE_MIMES, openDocument } from "@/server/services/documents";
import { AppError } from "@/server/lib/errors";
import { tooMany } from "@/server/lib/limits";
import { photoVersion } from "@/server/lib/photo-versions";
import { storage } from "@/server/lib/storage";

export const maxDuration = 300;

/** Au-delà de 4,5 Mo, l'hébergeur n'accepte que les réponses envoyées au fil de l'eau. */
const CHUNK = 4_000_000;

/**
 * Téléchargement d'un document après contrôle des permissions. Jamais d'URL publique.
 * ?size=thumb (grilles) ou ?size=view (plein écran) : image légère tirée de la photo ou de la vidéo.
 */
export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!z.uuid().safeParse(id).success) return NextResponse.json({ error: "Identifiant invalide" }, { status: 400 });
  const ctx = await getCtx({ evenLocked: true });
  if (!ctx) return NextResponse.json({ error: "Non connecté" }, { status: 401 });
  const size = z.enum(["thumb", "view"]).safeParse(req.nextUrl.searchParams.get("size")).data;
  // Une grille ouvre des centaines de miniatures d'un coup, une vidéo se lit par petits morceaux.
  const limited = await (size || req.headers.has("range") ? tooMany(`doc-light:${ctx.userId}`, 2000) : tooMany(`doc:${ctx.userId}`, 300));
  if (limited) return limited;
  try {
    const doc = await openDocument(ctx, id);
    const name = (n: string) => `filename*=UTF-8''${encodeURIComponent(n)}`;
    const headers = (mime: string, more: Record<string, string>) => ({
      "Content-Type": mime,
      // Le lecteur PDF du navigateur refuse un cadre « sandbox » : on ne l'applique qu'aux autres types.
      "Content-Security-Policy": `default-src 'none'; img-src 'self'; media-src 'self'; style-src 'unsafe-inline'; frame-ancestors 'self'${mime === "application/pdf" ? "" : "; sandbox"}`,
      "X-Content-Type-Options": "nosniff",
      ...more,
    });
    if (size) {
      const v = await photoVersion(doc, size);
      if (!v) return NextResponse.json({ error: "Pas d'aperçu" }, { status: 404 });
      const bytes = v.bytes ?? (await storage().get(v.key));
      return new NextResponse(Buffer.from(bytes), { headers: headers(v.mime, { "Content-Length": String(bytes.length), "Content-Disposition": `inline; ${name(`${doc.name.replace(/\.[^.]+$/, "")}.${v.mime === "image/webp" ? "webp" : "jpg"}`)}`, "Cache-Control": "private, max-age=3600" }) });
    }

    const inline = req.nextUrl.searchParams.get("download") !== "1" && INLINE_MIMES.has(doc.mimeType);
    const total = doc.sizeBytes;
    const base = headers(doc.mimeType, { "Accept-Ranges": "bytes", "Content-Disposition": `${inline ? "inline" : "attachment"}; ${name(doc.name)}`, "Cache-Control": "private, no-store" });
    // Lecture audio et vidéo : Safari exige les requêtes partielles. On répond par morceaux, le lecteur demande la suite.
    const range = req.headers.get("range")?.match(/^bytes=(\d*)-(\d*)$/);
    if (range && (range[1] || range[2])) {
      const start = range[1] ? Number(range[1]) : Math.max(0, total - Number(range[2]));
      const end = Math.min(range[1] && range[2] ? Number(range[2]) : total - 1, total - 1, start + CHUNK - 1);
      if (start >= total || start > end) return new NextResponse(null, { status: 416, headers: { "Content-Range": `bytes */${total}` } });
      const part = await storage().range(doc.storageKey, start, end);
      return new NextResponse(Buffer.from(part.bytes), { status: 206, headers: { ...base, "Content-Length": String(part.bytes.length), "Content-Range": `bytes ${start}-${start + part.bytes.length - 1}/${part.size}` } });
    }
    if (total <= CHUNK) {
      const bytes = await storage().get(doc.storageKey);
      return new NextResponse(Buffer.from(bytes), { headers: { ...base, "Content-Length": String(bytes.length) } });
    }
    return new NextResponse(await storage().stream(doc.storageKey), { headers: { ...base, "Content-Length": String(total) } });
  } catch (e) {
    if (e instanceof AppError) return NextResponse.json({ error: e.message }, { status: e.code === "not_found" ? 404 : e.code === "forbidden" ? 403 : 400 });
    console.error("[documents]", e);
    return NextResponse.json({ error: "Fichier indisponible" }, { status: 500 });
  }
}
