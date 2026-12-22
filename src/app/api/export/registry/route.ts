import { NextResponse } from "next/server";
import { getCtx } from "@/server/auth/session";
import { rateLimit } from "@/server/lib/rate-limit";
import { can } from "@/server/permissions";
import { registry } from "@/lib/privacy";

/** Registre des traitements prérempli, au format CSV (Excel français : point-virgule, BOM). */
export async function GET() {
  const ctx = await getCtx();
  if (!ctx || !can(ctx, "admin.settings")) return NextResponse.json({ error: "Accès refusé" }, { status: 403 });
  if (!(await rateLimit(`export-registry:${ctx.companyId}`, 20, 60 * 60_000))) return NextResponse.json({ error: "Trop de demandes" }, { status: 429 });
  const cell = (v: string) => `"${(/^[=+\-@\t\r]/.test(v) ? `'${v}` : v).replace(/"/g, '""')}"`;
  const rows = [["Responsable", "Traitement", "Finalité", "Base légale", "Personnes concernées", "Données", "Durée de conservation"], ...registry(ctx.settings).map((r) => [ctx.companyName, r.name, r.purpose, r.basis, r.people, r.data, r.keep])];
  return new NextResponse("\uFEFF" + rows.map((r) => r.map(cell).join(";")).join("\r\n"), { headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="registre-des-traitements.csv"`, "Cache-Control": "no-store" } });
}
