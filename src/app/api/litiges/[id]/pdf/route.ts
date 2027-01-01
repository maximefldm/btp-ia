import type { NextRequest } from "next/server";
import { pdfResponse } from "@/server/lib/pdf-response";
import { disputePdf } from "@/server/services/disputes";

export const maxDuration = 60;

export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  return pdfResponse((await params).id, disputePdf, req.nextUrl.searchParams.get("download") === "1");
}
