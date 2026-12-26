import type { NextRequest } from "next/server";
import { pdfResponse } from "@/server/lib/pdf-response";
import { casePdf, noticePdf } from "@/server/services/reminders";

export const maxDuration = 60;

/** Mise en demeure : aperçu (réglages dans l'adresse), exemplaire envoyé (?sent=) ou dossier complet (?case=1). */
export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const q = req.nextUrl.searchParams;
  const days = Number(q.get("deadlineDays"));
  return pdfResponse(
    (await params).id,
    (ctx, id) => (q.get("case") === "1" ? casePdf(ctx, id) : noticePdf(ctx, id, { reminderId: q.get("sent") ?? undefined, ...(days && { deadlineDays: days }), penalties: q.get("penalties") !== "0", extra: q.get("extra"), ...(q.has("channel") && { channel: q.get("channel") as "email" }) })),
    q.get("download") === "1",
  );
}
