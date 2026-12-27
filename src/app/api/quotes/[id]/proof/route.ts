import type { NextRequest } from "next/server";
import { pdfResponse } from "@/server/lib/pdf-response";
import { proofPdf, signedPdf } from "@/server/services/signing";

export const maxDuration = 60;

/** Dossier de preuve d'une signature en ligne ; `?signed=1` : le devis signé seul. */
export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  return pdfResponse((await params).id, req.nextUrl.searchParams.get("signed") === "1" ? signedPdf : proofPdf, true);
}
