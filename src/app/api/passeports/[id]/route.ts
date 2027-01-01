import type { NextRequest } from "next/server";
import { pdfResponse } from "@/server/lib/pdf-response";
import { passportJson, passportPdf } from "@/server/services/passport";

export const maxDuration = 120;

/** Passeport en PDF, ou en JSON (format ouvert) avec ?format=json. */
export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (req.nextUrl.searchParams.get("format") !== "json") return pdfResponse(id, passportPdf, req.nextUrl.searchParams.get("download") === "1");
  const res = await pdfResponse(id, async (ctx, x) => {
    const { text, filename } = await passportJson(ctx, x);
    return { bytes: new TextEncoder().encode(text), filename };
  }, true);
  if (res.ok) res.headers.set("Content-Type", "application/json; charset=utf-8");
  return res;
}
