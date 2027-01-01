import Link from "@/components/link";
import { listCompanies, platformOverview } from "@/server/services/platform";
import { Badge, Card, Empty, PageHeader, Stat, Table, Td } from "@/components/ui";
import { bytesFr, dateFr, intFr, SUB_STATUS } from "@/lib/format";

export const metadata = { title: "Entreprises" };

export default async function AdminHome({ searchParams }: { searchParams: Promise<{ q?: string; status?: string }> }) {
  const { q, status } = await searchParams;
  const [o, rows] = await Promise.all([platformOverview(), listCompanies({ q: q?.slice(0, 100), status })]);
  return (
    <>
      <PageHeader title="Entreprises" subtitle="Comptes clients de BTP IA, usage et abonnement. Les données métier restent privées sans accès accordé." />
      <div className="mb-4 grid grid-cols-2 gap-3 md:grid-cols-4 lg:grid-cols-6">
        <Stat label="Entreprises" value={o.companies} hint={`${o.newCompanies} sur 30 jours`} />
        <Stat label="Actives" value={o.activeCompanies} hint={`${o.companies - o.activeCompanies} suspendues`} />
        <Stat label="Utilisateurs" value={o.users} />
        <Stat label="Tickets ouverts" value={o.openTickets} tone={o.openTickets ? "danger" : undefined} />
        <Stat label="Jetons IA (30 j)" value={intFr(o.aiTokens30d)} />
        <Stat label="Stockage" value={bytesFr(o.storageBytes)} />
      </div>
      <Card
        title="Comptes"
        actions={
          <form className="flex gap-2" role="search">
            <input name="q" defaultValue={q} placeholder="Nom ou SIRET" aria-label="Rechercher une entreprise" className="rounded-lg border border-line bg-paper px-2.5 py-1.5 text-sm" />
            <select name="status" defaultValue={status ?? ""} aria-label="Statut" className="rounded-lg border border-line bg-paper px-2 py-1.5 text-sm">
              <option value="">Tous</option>
              <option value="active">Actives</option>
              <option value="suspended">Suspendues</option>
            </select>
            <button className="press rounded-lg border border-line px-3 text-sm">Filtrer</button>
          </form>
        }
      >
        {rows.length === 0 ? (
          <Empty>Aucune entreprise ne correspond.</Empty>
        ) : (
          <Table head={["Entreprise", "Formule", "Membres", "Chantiers", "Stockage", "IA 30 j", "Dernière activité", "Statut"]}>
            {rows.map((r) => (
              <tr key={r.id} className="border-t border-line">
                <Td>
                  <Link href={`/admin/companies/${r.id}`} className="font-medium hover:underline">{r.name}</Link>
                  <div className="text-xs text-muted">Créée le {dateFr(r.createdAt)}{r.siret ? ` · ${r.siret}` : ""}</div>
                </Td>
                <Td>
                  {r.planName ?? <span className="text-muted">Aucune</span>}
                  {r.subscriptionStatus && <div><Badge tone={SUB_STATUS[r.subscriptionStatus]?.tone}>{SUB_STATUS[r.subscriptionStatus]?.label ?? r.subscriptionStatus}</Badge></div>}
                </Td>
                <Td>{r.members}</Td>
                <Td>{r.sites}</Td>
                <Td>{bytesFr(r.storageBytes)}</Td>
                <Td>{intFr(r.aiTokens30d)}</Td>
                <Td>{r.lastActivity ? dateFr(r.lastActivity) : "—"}</Td>
                <Td>{r.status === "active" ? <Badge tone="green">Active</Badge> : <Badge tone="red">Suspendue</Badge>}</Td>
              </tr>
            ))}
          </Table>
        )}
      </Card>
    </>
  );
}
