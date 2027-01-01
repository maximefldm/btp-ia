import { NextResponse, type NextRequest } from "next/server";
import { getCtx } from "@/server/auth/session";
import { AppError } from "@/server/lib/errors";
import { tooMany } from "@/server/lib/limits";
import { startWhatsapp } from "@/server/services/whatsapp";

export const maxDuration = 60;

/** Ouvre la page d'inscription WhatsApp de l'entreprise (nouvel onglet). La suite se vérifie dans Connexions. */
export async function GET(req: NextRequest) {
  const ctx = await getCtx();
  if (!ctx) return NextResponse.redirect(new URL("/login", req.nextUrl.origin));
  const limited = await tooMany(`oauth-start:${ctx.userId}`, 10);
  if (limited) return limited;
  try {
    return NextResponse.redirect(await startWhatsapp(ctx));
  } catch (e) {
    if (!(e instanceof AppError)) console.error("[whatsapp] inscription", e);
    const back = new URL("/settings/connections", req.nextUrl.origin);
    back.searchParams.set("error", e instanceof AppError ? e.message : "Erreur technique");
    return NextResponse.redirect(back);
  }
}
