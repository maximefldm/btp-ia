import type { NextRequest } from "next/server";
import { pdfResponse } from "@/server/lib/pdf-response";
import { handoverPdf } from "@/server/services/handover";

export const maxDuration = 120;

export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  return pdfResponse((await params).id, handoverPdf, req.nextUrl.searchParams.get("download") === "1");
}
