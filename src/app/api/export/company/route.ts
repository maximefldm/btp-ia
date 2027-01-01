import { NextResponse } from "next/server";
import { getCtx } from "@/server/auth/session";
import { exportCompany } from "@/server/services/gdpr";
import { AppError } from "@/server/lib/errors";
import { rateLimit } from "@/server/lib/rate-limit";

export const maxDuration = 60;

/** Export JSON de toutes les données de l'entreprise (patron, 2FA validée). */
export async function GET() {
  const ctx = await getCtx({ evenLocked: true });
  if (!ctx) return NextResponse.json({ error: "Non connecté" }, { status: 401 });
  if (!(await rateLimit(`export-company:${ctx.companyId}`, 3, 60 * 60_000))) return NextResponse.json({ error: "3 exports par heure au maximum" }, { status: 429 });
  try {
    const data = await exportCompany(ctx);
    const name = `btp-ia-export-${new Date().toISOString().slice(0, 10)}.json`;
    return new NextResponse(JSON.stringify(data), { headers: { "Content-Type": "application/json; charset=utf-8", "Content-Disposition": `attachment; filename="${name}"`, "Cache-Control": "no-store" } });
  } catch (e) {
    if (e instanceof AppError) return NextResponse.json({ error: e.message }, { status: 403 });
    console.error("[export]", e);
    return NextResponse.json({ error: "Erreur technique" }, { status: 500 });
  }
}
