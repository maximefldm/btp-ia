import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { getCtx, requirePlatformAdmin } from "@/server/auth/session";
import { INLINE_MIMES } from "@/server/services/documents";
import { readTicketFileAdmin } from "@/server/services/platform";
import { readTicketFile } from "@/server/services/support";
import { AppError } from "@/server/lib/errors";
import { tooMany } from "@/server/lib/limits";

/** Photo jointe à une demande : son auteur, les responsables de l'entreprise, ou l'équipe BTP IA (`?admin=1`). */
export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!z.uuid().safeParse(id).success) return NextResponse.json({ error: "Identifiant invalide" }, { status: 400 });
  const admin = req.nextUrl.searchParams.has("admin") ? await requirePlatformAdmin() : null;
  const ctx = admin ? null : await getCtx();
  if (!admin && !ctx) return NextResponse.json({ error: "Non connecté" }, { status: 401 });
  const limited = await tooMany(`doc:${admin?.userId ?? ctx!.userId}`, 300);
  if (limited) return limited;
  try {
    const f = admin ? await readTicketFileAdmin(id) : await readTicketFile(ctx!, id);
    const body = Buffer.from(f.bytes);
    // Au-delà de 4 Mo, l'hébergeur n'accepte que les réponses envoyées au fil de l'eau.
    return new NextResponse(body.length > 4_000_000 ? new Response(body).body : body, {
      headers: {
        "Content-Type": f.mime,
        "Content-Length": String(body.length),
        "Content-Disposition": `${INLINE_MIMES.has(f.mime) ? "inline" : "attachment"}; filename="photo-${id.slice(0, 8)}.${f.mime.split("/")[1]}"`,
        "Cache-Control": "private, no-store",
        "Content-Security-Policy": `default-src 'none'; img-src 'self'; style-src 'unsafe-inline'; frame-ancestors 'self'${f.mime === "application/pdf" ? "" : "; sandbox"}`,
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch (e) {
    if (e instanceof AppError) return NextResponse.json({ error: e.message }, { status: e.code === "not_found" ? 404 : e.code === "forbidden" ? 403 : 400 });
    console.error("[support]", e);
    return NextResponse.json({ error: "Photo indisponible" }, { status: 500 });
  }
}
