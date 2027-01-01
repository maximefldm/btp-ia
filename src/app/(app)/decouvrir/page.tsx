import { redirect } from "next/navigation";
import { requireCtx } from "@/server/auth/session";
import { getProvider } from "@/server/ai/providers";
import { can } from "@/server/permissions";
import type { Permission } from "@/server/permissions/catalog";
import { Guide } from "@/components/guide";
import { Tour } from "@/components/tour";
import { guideView } from "@/server/services/guide";
import { TOUR } from "@/lib/tour";

export const metadata = { title: "Découvrir BTP IA" };

const NEEDS: Record<string, Permission> = { assistant: "ai.use", messages: "messaging.read", chantiers: "sites.read", equipe: "tasks.read", clients: "quotes.read", argent: "finance.read", materiel: "stock.read" };

/** Le patron retrouve la conversation de découverte et change ses réponses ; les autres, les modules qu'ils peuvent ouvrir. */
export default async function TourPage() {
  const ctx = await requireCtx();
  if (ctx.role === "client") redirect("/portal");
  if (ctx.role === "owner" || ctx.role === "admin") return <Guide who="owner" view={await guideView(ctx)} locked={false} />;
  const stops = TOUR.filter((t) => can(ctx, NEEDS[t.key]));
  if (!stops.length) redirect("/");
  return <Tour stops={stops} ready={can(ctx, "ai.use") && !!getProvider()} />;
}
