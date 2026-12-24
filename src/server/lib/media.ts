import "server-only";
import { NextResponse } from "next/server";

/** Image ou film reçu d'un autre serveur, transmis au fil de l'eau (l'hébergeur refuse les réponses de plus de 4 Mo d'un seul bloc). */
export function mediaReply(res: Response | null) {
  if (!res) return NextResponse.json({ error: "Fichier introuvable" }, { status: 404 });
  const headers = new Headers({ "Cache-Control": "private, max-age=86400", "X-Content-Type-Options": "nosniff", "Referrer-Policy": "no-referrer" });
  for (const k of ["content-type", "content-length", "content-range", "accept-ranges"]) if (res.headers.has(k)) headers.set(k, res.headers.get(k)!);
  return new NextResponse(res.body, { status: res.status, headers });
}
