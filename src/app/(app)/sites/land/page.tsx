import Link from "@/components/link";
import { redirect } from "next/navigation";
import { requireCtx } from "@/server/auth/session";
import { requirePage } from "@/server/lib/page";
import { can } from "@/server/permissions";
import { listLandStudies } from "@/server/services/land";
import { listSites } from "@/server/services/sites";
import { ActionForm } from "@/components/action-form";
import { Card, Empty, Field, LinkButton, PageHeader, Select, Table, Td, TextArea } from "@/components/ui";
import { createLandStudyAction } from "@/app/_actions/trades";
import { dateFr } from "@/lib/format";

export const metadata = { title: "Études de terrain" };
export const maxDuration = 120;

export default async function LandPage({ searchParams }: { searchParams: Promise<{ siteId?: string }> }) {
  const ctx = await requireCtx();
  if (ctx.role === "client") redirect("/portal");
  requirePage(ctx, "quotes.read");
  const { siteId } = await searchParams;
  const [rows, sites] = await Promise.all([listLandStudies(ctx), listSites(ctx, {})]);
  const site = sites.find((s) => s.id === siteId);
  return (
    <>
      <PageHeader title="Études de terrain" subtitle="Cadastre, urbanisme, risques et dénivelé, d'après les données publiques." actions={<LinkButton href="/sites">Chantiers</LinkButton>} />
      <div className="grid gap-4 lg:grid-cols-[1fr_320px]">
        <Card className="min-w-0">
          {rows.length ? (
            <Table head={["Adresse", "Parcelle", "Zone", "Chantier", "Date"]}>
              {rows.map(({ s, siteName }) => (
                <tr key={s.id} className="hover:bg-soft">
                  <Td><Link href={`/sites/land/${s.id}`} className="font-medium hover:underline">{s.address}</Link></Td>
                  <Td>{s.result.parcel ? `${s.result.parcel.section} ${s.result.parcel.number}` : "—"}</Td>
                  <Td>{s.result.zones?.map((z) => z.label).join(", ") || "—"}</Td>
                  <Td>{siteName ?? "—"}</Td>
                  <Td>{dateFr(s.createdAt)}</Td>
                </tr>
              ))}
            </Table>
          ) : <Empty>Aucune étude. Entrez une adresse pour connaître le terrain avant de chiffrer.</Empty>}
        </Card>
        {can(ctx, "quotes.write") && (
          <Card title="Nouvelle étude">
            <ActionForm action={createLandStudyAction} submit="Étudier le terrain" className="space-y-2">
              <Field label="Adresse" name="address" required maxLength={300} placeholder="12 rue des Lilas, 69100 Villeurbanne" defaultValue={site ? [site.address, site.postalCode, site.city].filter(Boolean).join(" ") : ""} />
              <div className="grid grid-cols-2 gap-2">
                <Field label="Section cadastrale" name="section" maxLength={2} placeholder="AB" />
                <Field label="Numéro" name="number" maxLength={4} inputMode="numeric" placeholder="0123" />
              </div>
              <p className="text-xs text-muted">Section et numéro facultatifs. Avec eux, vous êtes sûr de la parcelle ; sinon elle est déduite de l&apos;adresse.</p>
              <Select label="Chantier" name="siteId" defaultValue={site?.id ?? ""} options={[{ value: "", label: "— Aucun —" }, ...sites.map((s) => ({ value: s.id, label: s.name }))]} />
              <TextArea label="Notes" name="notes" maxLength={5000} rows={2} />
            </ActionForm>
          </Card>
        )}
      </div>
    </>
  );
}
