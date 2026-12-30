import { NextResponse, type NextRequest } from "next/server";
import { getCtx } from "@/server/auth/session";
import { applyActionFiles } from "@/server/services/sync";
import { AppError } from "@/server/lib/errors";
import { rateLimit } from "@/server/lib/rate-limit";
import { sameOrigin } from "@/server/lib/same-origin";

export const maxDuration = 60;

/** Saisie faite sans réseau et accompagnée de fichiers (multipart : `op` en JSON, puis chaque fichier sous le nom de son champ). */
export async function POST(req: NextRequest) {
  if (!sameOrigin(req)) return NextResponse.json({ error: "Origine refusée" }, { status: 403 });
  const ctx = await getCtx();
  if (!ctx) return NextResponse.json({ error: "Non connecté" }, { status: 401 });
  if (ctx.role === "client") return NextResponse.json({ error: "Non disponible" }, { status: 403 });
  if (!(await rateLimit(`sync-photo:${ctx.userId}`, 60, 60_000))) return NextResponse.json({ error: "Trop d'envois, réessai automatique" }, { status: 429 });
  const fd = await req.formData().catch(() => null);
  const raw = fd?.get("op");
  if (!fd || typeof raw !== "string") return NextResponse.json({ error: "Requête invalide" }, { status: 400 });
  try {
    const files = [...fd].filter((x): x is [string, File] => x[1] instanceof File);
    return NextResponse.json(await applyActionFiles(ctx, JSON.parse(raw), files), { headers: { "Cache-Control": "no-store" } });
  } catch (e) {
    if (e instanceof AppError || e instanceof SyntaxError) return NextResponse.json({ error: e.message }, { status: 400 });
    console.error("[sync-files]", e);
    return NextResponse.json({ error: "Erreur technique" }, { status: 500 });
  }
}
