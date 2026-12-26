import type { NextRequest } from "next/server";
import { pdfResponse } from "@/server/lib/pdf-response";
import { siteReportPdf } from "@/server/services/site-report";

export const maxDuration = 60;

export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const q = req.nextUrl.searchParams;
  return pdfResponse((await params).id, (ctx, id) => siteReportPdf(ctx, { id, from: q.get("du") || null, to: q.get("au") || null, forClient: q.get("pour") === "client" }), q.get("download") === "1");
}
