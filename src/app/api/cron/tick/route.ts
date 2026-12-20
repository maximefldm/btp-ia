import { timingSafeEqual } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { runTick } from "@/server/jobs/tick";

export const maxDuration = 60;
export const dynamic = "force-dynamic";

/** Déclenchement du travail d'arrière-plan. Protégé par CRON_SECRET (en-tête Authorization: Bearer). */
async function handle(req: NextRequest) {
  const secret = process.env.CRON_SECRET ?? "";
  const got = Buffer.from(req.headers.get("authorization") ?? "");
  const expected = Buffer.from(`Bearer ${secret}`);
  if (secret.length < 32 || got.length !== expected.length || !timingSafeEqual(got, expected)) return NextResponse.json({ error: "Non autorisé" }, { status: 401 });
  return NextResponse.json(await runTick());
}
export const GET = handle;
export const POST = handle;
