import { NextResponse, type NextRequest } from "next/server";
import { getCtx } from "@/server/auth/session";
import { applyPhoto } from "@/server/services/sync";
import { AppError } from "@/server/lib/errors";
import { rateLimit } from "@/server/lib/rate-limit";
import { sameOrigin } from "@/server/lib/same-origin";

export const maxDuration = 60;

/** Photo ou fichier de chantier pris hors ligne (multipart : id, siteId, zoneId, captureId, description, file, original). */
export async function POST(req: NextRequest) {
  if (!sameOrigin(req)) return NextResponse.json({ error: "Origine refusée" }, { status: 403 });
  const ctx = await getCtx();
  if (!ctx) return NextResponse.json({ error: "Non connecté" }, { status: 401 });
  if (ctx.role === "client") return NextResponse.json({ error: "Non disponible" }, { status: 403 });
  if (!(await rateLimit(`sync-photo:${ctx.userId}`, 60, 60_000))) return NextResponse.json({ error: "Trop d'envois, réessai automatique" }, { status: 429 });
  const fd = await req.formData().catch(() => null);
  const file = fd?.get("file");
  const id = fd?.get("id");
  const siteId = fd?.get("siteId");
  const description = fd?.get("description"), zoneId = fd?.get("zoneId"), captureId = fd?.get("captureId"), original = fd?.get("original");
  if (!(file instanceof File) || typeof id !== "string" || typeof siteId !== "string") return NextResponse.json({ error: "Requête invalide" }, { status: 400 });
  try {
    const r = await applyPhoto(ctx, id, siteId, typeof description === "string" && description.trim() ? description.trim().slice(0, 2000) : null, { name: file.name, bytes: new Uint8Array(await file.arrayBuffer()) }, typeof zoneId === "string" && zoneId ? zoneId : null, typeof captureId === "string" && captureId ? captureId : null, typeof original === "string" && original ? JSON.parse(original.slice(0, 2000)) : null);
    return NextResponse.json(r);
  } catch (e) {
    if (e instanceof AppError) return NextResponse.json({ id, status: "rejected", message: e.message });
    console.error("[sync-photo]", e);
    return NextResponse.json({ error: "Erreur technique" }, { status: 500 });
  }
}
