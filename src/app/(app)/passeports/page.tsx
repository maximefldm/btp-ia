import Link from "@/components/link";
import { notFound } from "next/navigation";
import { requireCtx } from "@/server/auth/session";
import { can, grantOf } from "@/server/permissions";
import { listClients } from "@/server/services/clients";
import { canPassport, listBuildings, sitesToLink } from "@/server/services/passport";
import { ActionForm } from "@/components/action-form";
import { BuildingFields } from "@/components/building-fields";
import { Badge, Card, Empty, PageHeader, Select } from "@/components/ui";
import { passportForSiteAction, saveBuildingAction } from "@/app/_actions/twin";
import { dateFr } from "@/lib/format";

export const metadata = { title: "Passeports des bâtiments" };

export default async function PassportsPage() {
  const ctx = await requireCtx();
  if (!canPassport(ctx)) notFound();
  const write = can(ctx, "sites.write"), whole = grantOf(ctx, "sites.write")?.scope === "all";
  const [rows, free, clients] = await Promise.all([listBuildings(ctx), write ? sitesToLink(ctx) : [], whole && can(ctx, "clients.read") ? listClients(ctx) : []]);
  return (
    <>
      <PageHeader title="Passeports des bâtiments" subtitle="La mémoire de chaque bâtiment : travaux, matériaux, équipements, entretien" />
      <div className="grid items-start gap-4 lg:grid-cols-[1fr_360px]">
        <Card title="Bâtiments" count={rows.length || undefined}>
          {rows.length ? (
            <ul className="divide-y divide-line">{rows.map((b) => (
              <li key={b.id}>
                <Link href={`/passeports/${b.id}`} className="press -mx-2 flex flex-wrap items-center gap-x-4 gap-y-1 rounded-lg px-2 py-3 hover:bg-soft">
                  <span className="min-w-0 flex-1 basis-60"><b className="block font-semibold">{b.name}</b><span className="text-sm text-ink-2">{[b.kind, b.client, b.place !== b.name && b.place].filter(Boolean).join(" · ")}</span></span>
                  <span className="text-sm tabular-nums">{b.works} chantier{b.works > 1 ? "s" : ""}, {b.equipment} équipement{b.equipment > 1 ? "s" : ""}</span>
                  {b.overdue ? <Badge tone="red">{b.overdue} entretien{b.overdue > 1 ? "s" : ""} en retard</Badge> : b.nextCare && <Badge>Entretien le {dateFr(b.nextCare)}</Badge>}
                  {b.shared && <Badge tone="green">Transmis</Badge>}
                </Link>
              </li>
            ))}</ul>
          ) : <Empty>Aucun passeport. Créez le premier depuis un chantier.</Empty>}
        </Card>
        {write && (
          <div className="space-y-4">
            <Card title="Depuis un chantier">
              {free.length ? (
                <ActionForm action={passportForSiteAction} submit="Créer le passeport" className="space-y-2">
                  <Select label="Chantier" name="siteId" options={free.map((s) => ({ value: s.id, label: [s.name, s.city].filter(Boolean).join(", ") }))} />
                  <p className="text-[13px] text-ink-2">Même client et même adresse : le chantier rejoint le passeport qui existe déjà.</p>
                </ActionForm>
              ) : <p className="text-sm">Tous vos chantiers ont déjà leur passeport.</p>}
            </Card>
            {whole && (
              <Card title="Bâtiment sans chantier">
                <details><summary className="cursor-pointer text-sm font-medium text-accent">Ajouter à la main</summary>
                  <ActionForm action={saveBuildingAction} submit="Créer" variant="secondary" className="mt-3 grid grid-cols-2 gap-2 [&>div]:col-span-2"><BuildingFields clients={clients.map((c) => ({ value: c.id, label: c.name }))} /></ActionForm>
                </details>
              </Card>
            )}
          </div>
        )}
      </div>
    </>
  );
}
