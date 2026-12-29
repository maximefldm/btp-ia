import Link from "@/components/link";
import { notFound } from "next/navigation";
import { requireCtx } from "@/server/auth/session";
import { can } from "@/server/permissions";
import { aiConfigured } from "@/server/ai/providers";
import { speechConfigured } from "@/server/ai/speech";
import { canCapture, listCaptures } from "@/server/services/captures";
import { activeSiteNames } from "@/server/services/sites";
import { canTwin, zoneChoices } from "@/server/services/twin";
import { CaptureForm } from "@/components/capture-form";
import { Badge, Card, Empty, PageHeader } from "@/components/ui";
import { CAPTURE_STATUS } from "@/lib/capture";
import { dateTimeFr } from "@/lib/format";

export const maxDuration = 300;
export const metadata = { title: "Montrer et dire" };

export default async function CapturePage({ searchParams }: { searchParams: Promise<{ site?: string; zone?: string }> }) {
  const ctx = await requireCtx();
  if (!canCapture(ctx)) notFound();
  const q = await searchParams;
  const [sites, zones, rows] = await Promise.all([activeSiteNames(ctx), canTwin(ctx) ? zoneChoices(ctx) : [], listCaptures(ctx)]);
  const site = sites.find((s) => s.id === q.site)?.id ?? null;
  return (
    <>
      <PageHeader title="Montrer et dire" subtitle="Montrez, parlez, l'IA comprend et prépare la suite. Vous validez." />
      <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_380px]">
        <Card>{sites.length ? <CaptureForm key={`${site}${q.zone}`} sites={sites.map((s) => ({ id: s.id, name: s.name }))} zones={zones} siteId={site} zoneId={site && zones.some((z) => z.id === q.zone && z.siteId === site) ? q.zone! : null} ready={aiConfigured() && can(ctx, "ai.use")} speech={speechConfigured() && can(ctx, "ai.use")} /> : <Empty>Aucun chantier en cours pour vous.</Empty>}</Card>
        <Card title="Fiches récentes" count={rows.length || undefined}>
          {rows.length ? <ul className="divide-y divide-line">{rows.map((r) => (
            <li key={r.id}><Link href={`/capture/${r.id}`} className="press -mx-2 block rounded-lg px-2 py-2.5 text-sm hover:bg-soft">
              <span className="flex items-center justify-between gap-2"><b className="min-w-0 truncate font-semibold">{r.kind === "meeting" ? "Réunion, " : ""}{r.siteName}</b><Badge tone={r.waiting ? "amber" : CAPTURE_STATUS[r.status].tone}>{r.waiting ? `${r.waiting} à valider` : CAPTURE_STATUS[r.status].label}</Badge></span>
              {r.title && <span className="line-clamp-2">{r.title}</span>}
              <span className="text-[13px] text-ink-2">{[dateTimeFr(r.createdAt), r.zoneName, r.author, r.files && `${r.files} fichier${r.files > 1 ? "s" : ""}`].filter(Boolean).join(" · ")}</span>
            </Link></li>
          ))}</ul> : <Empty>Vos fiches s&apos;affichent ici.</Empty>}
        </Card>
      </div>
    </>
  );
}
