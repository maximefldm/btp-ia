import { notFound } from "next/navigation";
import { requireCtx } from "@/server/auth/session";
import { can, grantOf } from "@/server/permissions";
import { listClients } from "@/server/services/clients";
import { canPassport, listBuildings, sitesToLink } from "@/server/services/passport";
import { ActionForm } from "@/components/action-form";
import { BuildingFields } from "@/components/building-fields";
import { AddPanel } from "@/components/add-panel";
import { PhotoCard, PhotoGrid, PhotoIntro, PhotoTag } from "@/components/photo-card";
import { siteCovers } from "@/server/services/documents";
import { LinkButton, PageHeader, Select } from "@/components/ui";
import { passportForSiteAction, saveBuildingAction } from "@/app/_actions/twin";
import { dateFr } from "@/lib/format";

export const metadata = { title: "Passeports" };

export default async function PassportsPage() {
  const ctx = await requireCtx();
  if (!canPassport(ctx)) notFound();
  const write = can(ctx, "sites.write"), whole = grantOf(ctx, "sites.write")?.scope === "all";
  const [rows, free, clients] = await Promise.all([listBuildings(ctx), write ? sitesToLink(ctx) : [], whole && can(ctx, "clients.read") ? listClients(ctx) : []]);
  const covers = await siteCovers(ctx, rows.flatMap((b) => b.siteIds));
  return (
    <>
      <PageHeader title="Passeports" subtitle="Le carnet de santé de chaque maison : ce qui a été fait, posé, et à entretenir." actions={write && <>
        {free.length > 0 && (
          <AddPanel label="Créer depuis un chantier" intro="Les travaux, les équipements et les documents du chantier y entrent tout seuls.">
            <ActionForm action={passportForSiteAction} submit="Créer le passeport" className="space-y-4">
              <Select label="Chantier" name="siteId" options={free.map((s) => ({ value: s.id, label: [s.name, s.city].filter(Boolean).join(", ") }))} />
              <p className="text-sm text-ink-2">Même client et même adresse : le chantier rejoint le passeport qui existe déjà.</p>
            </ActionForm>
          </AddPanel>
        )}
        {whole && <AddPanel label="Ajouter un bâtiment" variant="secondary" intro="Pour un bâtiment où vous n'avez pas encore de chantier."><ActionForm action={saveBuildingAction} submit="Créer" className="grid grid-cols-2 gap-3 [&>div]:col-span-2"><BuildingFields clients={clients.map((c) => ({ value: c.id, label: c.name }))} /></ActionForm></AddPanel>}
      </>} />
      {rows.length ? (
        <PhotoGrid>{rows.map((b) => (
          <li key={b.id}>
            <PhotoCard href={`/passeports/${b.id}`} photo={b.siteIds.map((id) => covers.get(id)).find(Boolean) ?? "/site-artisan/maison.webp"} title={b.name} subtitle={[b.client, b.place !== b.name && b.place].filter(Boolean).join(" · ")} tall tag={b.overdue ? <PhotoTag tone="red">Entretien en retard</PhotoTag> : b.shared ? <PhotoTag tone="green">Remis au client</PhotoTag> : undefined}>
              <span className="grid grid-cols-3 gap-3">
                {([[b.works, b.works > 1 ? "chantiers" : "chantier"], [b.equipment, b.equipment > 1 ? "équipements" : "équipement"]] as const).map(([n, l]) => <span key={l}><b className="block text-2xl font-semibold tabular-nums">{n}</b><span className="text-[13px] text-ink-2">{l}</span></span>)}
                <span><b className={`block text-[15px] font-semibold leading-8 ${b.overdue ? "text-danger" : ""}`}>{b.nextCare ? dateFr(b.nextCare, { day: "numeric", month: "short" }) : "Aucun"}</b><span className="text-[13px] text-ink-2">entretien</span></span>
              </span>
            </PhotoCard>
          </li>
        ))}</PhotoGrid>
      ) : (
        <PhotoIntro photo="/site-artisan/maison.webp" title="Le carnet de santé d'une maison" text="Comme pour une voiture : tout ce qui a été fait, avec les notices, les garanties et les dates d'entretien. Vous le remettez au client à la fin du chantier." steps={["Choisissez un chantier", "Le passeport se remplit avec ce que BTP IA connaît déjà", "Votre client le reçoit par un simple lien"]}>
          {write && !free.length && <LinkButton href="/sites/new" variant="primary">Créer un chantier</LinkButton>}
        </PhotoIntro>
      )}
    </>
  );
}
