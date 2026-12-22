import { NextResponse } from "next/server";
import { getSession } from "@/server/auth/session";
import { exportMe } from "@/server/services/gdpr";
import { rateLimit } from "@/server/lib/rate-limit";

export const maxDuration = 60;

/** Export JSON des données personnelles de l'utilisateur connecté. */
export async function GET() {
  const s = await getSession();
  if (!s || (!s.s.mfaPassed && s.u.totpEnabled)) return NextResponse.json({ error: "Non connecté" }, { status: 401 });
  if (!(await rateLimit(`export-me:${s.u.id}`, 5, 60 * 60_000))) return NextResponse.json({ error: "5 exports par heure au maximum" }, { status: 429 });
  const data = await exportMe(s.u.id);
  return new NextResponse(JSON.stringify(data), { headers: { "Content-Type": "application/json; charset=utf-8", "Content-Disposition": `attachment; filename="mes-donnees-btp-pro.json"`, "Cache-Control": "no-store" } });
}
