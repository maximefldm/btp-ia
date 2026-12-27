import { NextResponse, type NextRequest } from "next/server";
import { getCtx } from "@/server/auth/session";
import { applyOps, fieldSnapshot } from "@/server/services/sync";
import { AppError } from "@/server/lib/errors";
import { rateLimit } from "@/server/lib/rate-limit";
import { sameOrigin } from "@/server/lib/same-origin";

// Une lecture des pièces par l'IA demandée sans réseau passe aussi par ici.
export const maxDuration = 300;

const noStore = { "Cache-Control": "no-store" };

/** Instantané terrain pour le cache du téléphone. */
export async function GET() {
  const ctx = await getCtx();
  if (!ctx) return NextResponse.json({ error: "Non connecté" }, { status: 401, headers: noStore });
  if (ctx.role === "client") return NextResponse.json({ error: "Non disponible" }, { status: 403, headers: noStore });
  return NextResponse.json(await fieldSnapshot(ctx), { headers: noStore });
}

/** File d'opérations saisies hors ligne. */
export async function POST(req: NextRequest) {
  if (!sameOrigin(req)) return NextResponse.json({ error: "Origine refusée" }, { status: 403 });
  const ctx = await getCtx();
  if (!ctx) return NextResponse.json({ error: "Non connecté" }, { status: 401 });
  if (ctx.role === "client") return NextResponse.json({ error: "Non disponible" }, { status: 403 });
  if (!(await rateLimit(`sync:${ctx.userId}`, 60, 60_000))) return NextResponse.json({ error: "Trop d'envois, réessai automatique" }, { status: 429 });
  try {
    return NextResponse.json({ results: await applyOps(ctx, await req.json().catch(() => null)) }, { headers: noStore });
  } catch (e) {
    if (e instanceof AppError) return NextResponse.json({ error: e.message }, { status: 400 });
    console.error("[sync]", e);
    return NextResponse.json({ error: "Erreur technique" }, { status: 500 });
  }
}
