import { NextResponse, type NextRequest } from "next/server";
import { getCtx } from "@/server/auth/session";
import { OAUTH_COOKIE } from "@/server/integrations/connections";
import { connectionPage, OAUTH_PROVIDERS, startOAuth, type OAuthProvider } from "@/server/services/connections";
import { AppError } from "@/server/lib/errors";
import { tooMany } from "@/server/lib/limits";

export const maxDuration = 60;

/** Lance la connexion d'un compte de l'entreprise chez le fournisseur (Google, Microsoft, Meta). */
export async function GET(req: NextRequest, { params }: { params: Promise<{ provider: string }> }) {
  const { provider } = await params;
  const back = new URL(connectionPage(provider), req.nextUrl.origin);
  if (!OAUTH_PROVIDERS.includes(provider as OAuthProvider)) return NextResponse.redirect(back);
  const ctx = await getCtx();
  if (!ctx) return NextResponse.redirect(new URL("/login", req.nextUrl.origin));
  const limited = await tooMany(`oauth-start:${ctx.userId}`, 10);
  if (limited) return limited;
  try {
    const { url, nonce } = startOAuth(ctx, provider as OAuthProvider);
    const res = NextResponse.redirect(url);
    res.cookies.set(OAUTH_COOKIE, nonce, { httpOnly: true, secure: req.nextUrl.protocol === "https:", sameSite: "lax", path: "/api/integrations/oauth", maxAge: 600 });
    return res;
  } catch (e) {
    back.searchParams.set("error", e instanceof AppError ? e.message : "Erreur technique");
    return NextResponse.redirect(back);
  }
}
