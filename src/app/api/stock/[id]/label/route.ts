import { NextResponse } from "next/server";
import QRCode from "qrcode";
import { getCtx } from "@/server/auth/session";
import { AppError } from "@/server/lib/errors";
import { tooMany } from "@/server/lib/limits";
import { getStockItem, qrTarget } from "@/server/services/stock";

export const maxDuration = 60;

const xml = (s: string) => s.replace(/[<>&"']/g, (c) => ({ "<": "&lt;", ">": "&gt;", "&": "&amp;", '"': "&quot;", "'": "&apos;" })[c]!);

/** Étiquette imprimable (SVG, 60 × 80 mm) : QR code vers la fiche, nom et code de l'équipement. */
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const ctx = await getCtx();
  if (!ctx) return NextResponse.json({ error: "Non connecté" }, { status: 401 });
  const limited = await tooMany(`label:${ctx.userId}`, 60);
  if (limited) return limited;
  try {
    const { item } = await getStockItem(ctx, (await params).id);
    if (item.kind !== "equipment" || !item.qrCode) return NextResponse.json({ error: "Cet article n'a pas de code QR" }, { status: 400 });
    const qr = await QRCode.toString(qrTarget(item.qrCode), { type: "svg", margin: 0, errorCorrectionLevel: "M" });
    const inner = qr.replace(/^<svg[^>]*?viewBox="([^"]+)"[^>]*>/, '<svg x="5" y="5" width="50" height="50" viewBox="$1">');
    const name = item.name.length > 34 ? `${item.name.slice(0, 33)}…` : item.name;
    const svg = `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="60mm" height="80mm" viewBox="0 0 60 80">
<rect width="60" height="80" fill="#fff" stroke="#000" stroke-width="0.3"/>
${inner}
<text x="30" y="64" font-family="Helvetica, Arial, sans-serif" font-size="3.6" font-weight="bold" text-anchor="middle">${xml(name)}</text>
<text x="30" y="70" font-family="Menlo, monospace" font-size="3.4" text-anchor="middle">${xml(item.qrCode)}</text>
<text x="30" y="76" font-family="Helvetica, Arial, sans-serif" font-size="2.4" fill="#555" text-anchor="middle">Scanner pour ouvrir la fiche</text>
</svg>`;
    return new NextResponse(svg, { headers: { "Content-Type": "image/svg+xml; charset=utf-8", "Content-Disposition": `inline; filename="etiquette-${item.qrCode}.svg"`, "Cache-Control": "private, no-store", "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'" } });
  } catch (e) {
    if (e instanceof AppError) return NextResponse.json({ error: e.message }, { status: e.code === "forbidden" ? 403 : e.code === "not_found" ? 404 : 400 });
    console.error("[label]", e);
    return NextResponse.json({ error: "Étiquette impossible" }, { status: 500 });
  }
}
