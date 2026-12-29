import Link from "@/components/link";
import { notFound } from "next/navigation";
import { requireCtx } from "@/server/auth/session";
import { can, grantOf } from "@/server/permissions";
import { orNotFound } from "@/server/lib/page";
import { canDispute, listDisputes } from "@/server/services/disputes";
import { listSites } from "@/server/services/sites";
import { listClients } from "@/server/services/clients";
import { ActionForm } from "@/components/action-form";
import { Badge, Card, Empty, Field, PageHeader, Select, Table, Td, TextArea } from "@/components/ui";
import { createDisputeAction } from "@/app/_actions/followup";
import { EVIDENCE_LIMIT } from "@/lib/evidence";
import { dateFr } from "@/lib/format";

export const metadata = { title: "Litiges et preuves" };

export default async function DisputesPage({ searchParams }: { searchParams: Promise<{ site?: string }> }) {
  const ctx = await requireCtx();
  if (!canDispute(ctx)) notFound();
  const { site } = await searchParams;
  const allSites = grantOf(ctx, "sites.write")?.scope === "all";
  const [rows, sites, clients] = await Promise.all([orNotFound(listDisputes(ctx, site || undefined)), listSites(ctx, {}), allSites && can(ctx, "clients.read") ? listClients(ctx, {}) : []]);
  return (
    <>
      <PageHeader title="Litiges et preuves" subtitle={site ? sites.find((s) => s.id === site)?.name : "Un dossier daté pour chaque désaccord."} />
      <div className="grid items-start gap-4 lg:grid-cols-[1fr_360px]">
        <Card title="Dossiers" count={rows.length || undefined}>
          {rows.length ? (
            <Table head={["Dossier", "Chantier ou client", "Éléments", "État"]}>
              {rows.map((d) => <tr key={d.id}><Td><Link href={`/litiges/${d.id}`} className="font-semibold hover:underline">{d.title}</Link><span className="block text-ink-2">{d.number}, {dateFr(d.createdAt)}</span></Td><Td>{d.siteName ?? d.clientName ?? "—"}</Td><Td>{d.items}</Td><Td><Badge tone={d.status === "open" ? "amber" : "gray"}>{d.status === "open" ? "En cours" : "Clos"}</Badge></Td></tr>)}
            </Table>
          ) : <Empty>Aucun litige. Tant mieux.</Empty>}
        </Card>
        <Card title="Ouvrir un dossier">
          <ActionForm action={createDisputeAction} submit="Ouvrir" className="space-y-2">
            <Field label="Titre" name="title" required maxLength={200} placeholder="Retard contesté, malfaçon…" />
            <Select label="Chantier" name="siteId" defaultValue={site ?? ""} options={[...(allSites ? [{ value: "", label: "—" }] : []), ...sites.map((s) => ({ value: s.id, label: s.name }))]} />
            {clients.length > 0 && <Select label="Ou client" name="clientId" options={[{ value: "", label: "—" }, ...clients.map((c) => ({ value: c.id, label: c.name }))]} />}
            <TextArea label="Ce qui est contesté" name="subject" rows={3} maxLength={4000} />
            <div className="grid grid-cols-2 gap-2"><Field label="Du" name="fromDate" type="date" /><Field label="Au" name="toDate" type="date" /></div>
          </ActionForm>
          <p className="mt-3 text-[13px] text-ink-2">{EVIDENCE_LIMIT}</p>
        </Card>
      </div>
    </>
  );
}
