import { NextResponse, type NextRequest } from "next/server";
import { AppError } from "@/server/lib/errors";
import { clientIp, tooMany } from "@/server/lib/limits";
import { handleStripeWebhook } from "@/server/services/subscription-billing";

export const maxDuration = 60;

/** Webhook Stripe (pas de session : l'authenticité vient de la signature). */
export async function POST(req: NextRequest) {
  const limited = await tooMany(`wh-stripe:${clientIp(req.headers)}`, 300);
  if (limited) return limited;
  const raw = await req.text();
  if (raw.length > 1_000_000) return NextResponse.json({ error: "Trop volumineux" }, { status: 413 });
  try {
    const handled = await handleStripeWebhook(raw, req.headers.get("stripe-signature"));
    return NextResponse.json({ received: true, handled });
  } catch (e) {
    if (e instanceof AppError) return NextResponse.json({ error: e.message }, { status: 400 });
    console.error("[billing-webhook]", e);
    // 500 : Stripe renverra l'événement plus tard.
    return NextResponse.json({ error: "Erreur technique" }, { status: 500 });
  }
}
