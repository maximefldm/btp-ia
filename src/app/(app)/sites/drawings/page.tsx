import Link from "next/link";
import { redirect } from "next/navigation";
import { requireCtx } from "@/server/auth/session";
import { can } from "@/server/permissions";
import { listDrawings } from "@/server/services/drawings";
import { listSites } from "@/server/services/sites";
import { ActionForm } from "@/components/action-form";
import { Card, Empty, Field, LinkButton, PageHeader, Select, Table, Td, TextArea } from "@/components/ui";
import { createDrawingAction } from "@/app/_actions/trades";
import { dateFr } from "@/lib/format";

export const metadata = { title: "Plans dessinés" };

export default async function DrawingsPage({ searchParams }: { searchParams: Promise<{ siteId?: string }> }) {
  const ctx = await requireCtx();
  if (ctx.role === "client") redirect("/portal");
  const { siteId } = await searchParams;
  const [rows, sites] = await Promise.all([listDrawings(ctx), listSites(ctx, {})]);
  return (
    <>
      <PageHeader title="Plans dessinés" subtitle="Donnez les dimensions : BTP Pro dessine le plan, la vue 3D et prépare le métré." actions={<LinkButton href="/sites">Chantiers</LinkButton>} />
      <div className="grid gap-4 lg:grid-cols-[1fr_320px]">
        <Card className="min-w-0">
          {rows.length ? (
            <Table head={["Nom", "Chantier", "Pièces", "Modifié le"]}>
              {rows.map((r) => (
                <tr key={r.id} className="hover:bg-soft">
                  <Td><Link href={`/sites/drawings/${r.id}`} className="font-medium hover:underline">{r.name}</Link></Td>
                  <Td>{r.siteName ?? "—"}</Td>
                  <Td>{r.rooms}</Td>
                  <Td>{dateFr(r.updatedAt)}</Td>
                </tr>
              ))}
            </Table>
          ) : <Empty>Aucun plan. Listez les pièces et leurs dimensions pour commencer.</Empty>}
        </Card>
        {can(ctx, "documents.write") && (
          <Card title="Nouveau plan">
            <ActionForm action={createDrawingAction} submit="Dessiner le plan" className="space-y-2">
              <Field label="Nom" name="name" required maxLength={200} placeholder="Rez-de-chaussée" />
              <TextArea label="Pièces, une par ligne, en mètres" name="rooms" required rows={6} maxLength={4000} placeholder={"Séjour 5,20 x 4,10\nCuisine 3,40 x 2,80\nChambre 3,50 x 3,20"} />
              <Field label="Hauteur sous plafond (m)" name="height" inputMode="decimal" defaultValue="2,5" />
              <Select label="Chantier" name="siteId" defaultValue={sites.some((s) => s.id === siteId) ? siteId : ""} options={[{ value: "", label: "— Aucun —" }, ...sites.map((s) => ({ value: s.id, label: s.name }))]} />
            </ActionForm>
          </Card>
        )}
      </div>
    </>
  );
}
