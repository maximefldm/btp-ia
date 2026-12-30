import { NextResponse } from "next/server";
import { getCtx } from "@/server/auth/session";
import { offlinePages } from "@/server/services/offline-pages";
import { rateLimit } from "@/server/lib/rate-limit";

const headers = { "Cache-Control": "no-store" };

/** Ce que cet appareil doit garder pour fonctionner sans réseau, selon les droits de la personne. */
export async function GET() {
  const ctx = await getCtx();
  if (!ctx) return NextResponse.json({ error: "Non connecté" }, { status: 401, headers });
  if (ctx.role === "client") return NextResponse.json({ error: "Non disponible" }, { status: 403, headers });
  if (!(await rateLimit(`offline-pages:${ctx.userId}`, 20, 60_000))) return NextResponse.json({ error: "Trop de demandes" }, { status: 429, headers });
  return NextResponse.json(await offlinePages(ctx), { headers });
}
