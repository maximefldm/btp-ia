import { aiConfigured } from "@/server/ai/providers";
import { can, type Ctx } from "@/server/permissions";
import { listSites } from "@/server/services/sites";
import { defaultSlot, slotOf, socialPhotos, type SocialItem } from "@/server/services/social";
import type { socialSetup } from "@/server/services/social";
import { SocialComposer } from "./social-composer";

/** Réunit ce qu'il faut au formulaire : chantiers, photos visibles, comptes reliés. */
export async function SocialForm({ ctx, setup, item, siteId, photoIds }: { ctx: Ctx; setup: Awaited<ReturnType<typeof socialSetup>>; item?: SocialItem; siteId?: string | null; photoIds?: string[] }) {
  const p = item?.post;
  const slot = p?.scheduledAt && p.scheduledAt.getTime() > new Date().getTime() ? slotOf(p.scheduledAt) : defaultSlot();
  const chosen = p?.photoIds ?? photoIds ?? [];
  const [photos, sites] = await Promise.all([socialPhotos(ctx, chosen), can(ctx, "sites.read") ? listSites(ctx) : []]);
  const linked = Object.entries(setup.accounts).filter(([, a]) => a).map(([n]) => [n, null]);
  return (
    <SocialComposer
      key={p?.updatedAt.toISOString() ?? "new"}
      post={{
        id: p?.id ?? null, body: p?.body ?? "", siteId: p?.siteId ?? siteId ?? null, photoIds: chosen.filter((id) => photos.some((x) => x.id === id)), photosAllowed: p?.photosAllowed ?? false,
        networks: item ? Object.fromEntries(item.targets.map((t) => [t.network, t.body])) : linked.length ? Object.fromEntries(linked) : { facebook: null },
        day: slot.day, time: slot.time, scheduled: p?.status === "scheduled",
      }}
      photos={photos}
      sites={sites.map((s) => ({ id: s.id, name: s.name }))}
      accounts={setup.accounts}
      company={ctx.companyName}
      canSend={can(ctx, "prospects.send")}
      canUpload={can(ctx, "documents.write")}
      ai={aiConfigured()}
      locked={item?.targets.filter((t) => t.status === "published").map((t) => t.network) ?? []}
    />
  );
}
