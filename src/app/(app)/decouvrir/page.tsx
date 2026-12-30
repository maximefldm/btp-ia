import { redirect } from "next/navigation";
import { requireCtx } from "@/server/auth/session";
import { getProvider } from "@/server/ai/providers";
import { can } from "@/server/permissions";
import type { Permission } from "@/server/permissions/catalog";
import { Story } from "@/components/story";
import { Tour } from "@/components/tour";
import { storyStates } from "@/server/services/story";
import { TOUR } from "@/lib/tour";

export const metadata = { title: "Découvrir BTP IA" };

const NEEDS: Record<string, Permission> = { assistant: "ai.use", messages: "messaging.read", chantiers: "sites.read", equipe: "tasks.read", clients: "quotes.read", argent: "finance.read", materiel: "stock.read" };

/** Le patron voit ce que l'application fait à sa place ; les autres, les modules qu'ils peuvent ouvrir. */
export default async function TourPage() {
  const ctx = await requireCtx();
  if (ctx.role === "client") redirect("/portal");
  const ready = can(ctx, "ai.use") && !!getProvider();
  if (ctx.role === "owner" || ctx.role === "admin") return <Story chapters={await storyStates(ctx)} ready={ready} />;
  const stops = TOUR.filter((t) => can(ctx, NEEDS[t.key]));
  if (!stops.length) redirect("/");
  return <Tour stops={stops} ready={ready} />;
}
