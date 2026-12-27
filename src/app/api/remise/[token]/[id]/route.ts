import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { readHandoverFile } from "@/server/services/handover";
import { clientIp, tooMany } from "@/server/lib/limits";

export const maxDuration = 60;

/** Document d'un dossier de fin de chantier : toujours téléchargé, jamais affiché dans l'application. */
export async function GET(req: NextRequest, { params }: { params: Promise<{ token: string; id: string }> }) {
  const { token, id } = await params;
  const limited = await tooMany(`remise:${clientIp(req.headers)}`, 60);
  if (limited) return limited;
  try {
    const r = z.uuid().safeParse(id).success ? await readHandoverFile(token, id) : null;
    if (!r) return NextResponse.json({ error: "Lien expiré ou document retiré" }, { status: 404 });
    return new NextResponse(new Response(Buffer.from(r.bytes)).body, {
      headers: { "Content-Type": r.doc.mimeType, "Content-Length": String(r.bytes.length), "Content-Disposition": `attachment; filename*=UTF-8''${encodeURIComponent(r.doc.name)}`, "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff", "Referrer-Policy": "no-referrer" },
    });
  } catch (e) {
    console.error("[remise]", e);
    return NextResponse.json({ error: "Fichier indisponible" }, { status: 500 });
  }
}
