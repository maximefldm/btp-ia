import { redirect } from "next/navigation";
import { requireCtx } from "@/server/auth/session";
import { getProvider } from "@/server/ai/providers";
import { can } from "@/server/permissions";
import type { Permission } from "@/server/permissions/catalog";
import { Tour } from "@/components/tour";
import { TOUR } from "@/lib/tour";

export const metadata = { title: "Découvrir BTP IA" };

const NEEDS: Record<string, Permission> = { assistant: "ai.use", messages: "messaging.read", chantiers: "sites.read", equipe: "tasks.read", clients: "quotes.read", argent: "finance.read", materiel: "stock.read" };

/** Toute l'application expliquée, module par module. Chacun ne voit que ceux qu'il peut ouvrir. */
export default async function TourPage() {
  const ctx = await requireCtx();
  if (ctx.role === "client") redirect("/portal");
  const stops = TOUR.filter((t) => can(ctx, NEEDS[t.key]));
  if (!stops.length) redirect("/");
  return <Tour stops={stops} ready={can(ctx, "ai.use") && !!getProvider()} />;
}
