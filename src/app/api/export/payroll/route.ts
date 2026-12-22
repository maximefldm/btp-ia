import { NextResponse, type NextRequest } from "next/server";
import { getCtx } from "@/server/auth/session";
import { AppError } from "@/server/lib/errors";
import { tooMany } from "@/server/lib/limits";
import { payrollCsv, payrollHours } from "@/server/services/exports";

export const maxDuration = 60;

/** Heures validées du mois pour la paie (CSV compatible Excel). */
export async function GET(req: NextRequest) {
  const ctx = await getCtx();
  if (!ctx) return NextResponse.json({ error: "Non connecté" }, { status: 401 });
  const limited = await tooMany(`payroll:${ctx.userId}`, 20, 60 * 60_000);
  if (limited) return limited;
  const month = req.nextUrl.searchParams.get("month") ?? "";
  try {
    const p = await payrollHours(ctx, month);
    return new NextResponse(payrollCsv(p), { headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="heures-paie-${month}.csv"`, "Cache-Control": "private, no-store" } });
  } catch (e) {
    if (e instanceof AppError) return NextResponse.json({ error: e.message }, { status: e.code === "forbidden" ? 403 : 400 });
    console.error("[payroll]", e);
    return NextResponse.json({ error: "Export impossible" }, { status: 500 });
  }
}
