import { NextResponse, type NextRequest } from "next/server";
import { LINK_KEYS, type LinkKey } from "@/lib/assistant-views";
import { getCtx } from "@/server/auth/session";
import { AppError } from "@/server/lib/errors";
import { can } from "@/server/permissions";
import { linkViews, settingViews } from "@/server/services/assistant-views";
import { getDrawing } from "@/server/services/drawings";
import { nativePushReady, vapidPublicKey } from "@/server/services/push";

/** Données d'une vue de la conversation (boutons, réglages, maquette), relues à chaque affichage avec les droits de la personne. */
export async function GET(req: NextRequest) {
  const ctx = await getCtx();
  if (!ctx) return NextResponse.json({ error: "Non connecté" }, { status: 401 });
  if (!can(ctx, "ai.use")) return NextResponse.json({ error: "Assistant non autorisé pour votre rôle" }, { status: 403 });
  const q = req.nextUrl.searchParams, list = (q.get("items") ?? "").slice(0, 2000).split("|").filter(Boolean).slice(0, 12);
  const json = (d: unknown) => NextResponse.json(d, { headers: { "Cache-Control": "no-store" } });
  try {
    switch (q.get("kind")) {
      case "links": return json({ links: await linkViews(ctx, LINK_KEYS.filter((k) => list.includes(k)) as LinkKey[]), push: { key: vapidPublicKey(), native: nativePushReady() } });
      case "settings": return json({ settings: await settingViews(ctx, list.map((x) => { const i = x.indexOf("="); return i < 0 ? { id: x } : { id: x.slice(0, i), value: x.slice(i + 1) }; })) });
      case "house": { const d = await getDrawing(ctx, q.get("id") ?? ""); return json({ id: d.id, name: d.name, data: d.data, version: d.version }); }
    }
    return NextResponse.json({ error: "Vue inconnue" }, { status: 400 });
  } catch (e) {
    if (e instanceof AppError) return NextResponse.json({ error: e.message }, { status: 404 });
    throw e;
  }
}
