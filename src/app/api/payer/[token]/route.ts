import { NextResponse, type NextRequest } from "next/server";
import { AppError } from "@/server/lib/errors";
import { clientIp, tooMany } from "@/server/lib/limits";
import { payPdf } from "@/server/services/invoice-payments";

export const maxDuration = 60;

/** Facture à payer : le lien personnel sert d'accès. */
export async function GET(req: NextRequest, { params }: { params: Promise<{ token: string }> }) {
  const limited = await tooMany(`payer:${clientIp(req.headers)}`, 60);
  if (limited) return limited;
  try {
    const { bytes, filename } = await payPdf(decodeURIComponent((await params).token));
    return new NextResponse(new Uint8Array(bytes), {
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": `${req.nextUrl.searchParams.get("download") === "1" ? "attachment" : "inline"}; filename*=UTF-8''${encodeURIComponent(filename)}`,
        "Cache-Control": "private, no-store",
        "X-Robots-Tag": "noindex",
      },
    });
  } catch (e) {
    if (e instanceof AppError) return NextResponse.json({ error: e.message }, { status: 404 });
    console.error("[payer]", e);
    return NextResponse.json({ error: "PDF indisponible" }, { status: 500 });
  }
}
