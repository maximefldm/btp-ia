import { NextResponse, type NextRequest } from "next/server";
import { OAUTH_COOKIE, OAUTH_TALK, talkBack } from "@/server/integrations/connections";
import { completeOAuth, connectionPage, OAUTH_PROVIDERS, type OAuthProvider } from "@/server/services/connections";
import { AppError } from "@/server/lib/errors";
import { clientIp, tooMany } from "@/server/lib/limits";

export const maxDuration = 60;

/** Retour du fournisseur après autorisation par le patron. L'état signé et le cookie bloquent les retours forgés. */
export async function GET(req: NextRequest, { params }: { params: Promise<{ provider: string }> }) {
  const { provider } = await params;
  const back = new URL(connectionPage(provider), process.env.APP_URL || req.nextUrl.origin);
  if (!OAUTH_PROVIDERS.includes(provider as OAuthProvider)) return NextResponse.redirect(back);
  const limited = await tooMany(`oauth-cb:${clientIp(req.headers)}`, 20);
  if (limited) return limited;
  const talk = talkBack(req.cookies.get(OAUTH_TALK)?.value);
  if (talk) { back.pathname = "/assistant"; back.search = `?c=${talk}`; }
  const sp = req.nextUrl.searchParams;
  try {
    await completeOAuth(provider as OAuthProvider, { state: sp.get("state"), code: sp.get("code"), error: sp.get("error") }, req.cookies.get(OAUTH_COOKIE)?.value);
    back.searchParams.set("ok", provider);
  } catch (e) {
    if (!(e instanceof AppError)) console.error("[oauth]", provider, e);
    back.searchParams.set("error", e instanceof AppError ? e.message : "La connexion n'a pas abouti, réessayez");
  }
  const res = NextResponse.redirect(back);
  res.cookies.delete({ name: OAUTH_COOKIE, path: "/api/integrations/oauth" });
  res.cookies.delete({ name: OAUTH_TALK, path: "/api/integrations/oauth" });
  return res;
}
