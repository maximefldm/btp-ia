import type { NextRequest } from "next/server";
import { pdfResponse } from "@/server/lib/pdf-response";
import { invoicePdf } from "@/server/services/pdf";

export const maxDuration = 60;

export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  return pdfResponse((await params).id, invoicePdf, req.nextUrl.searchParams.get("download") === "1");
}
