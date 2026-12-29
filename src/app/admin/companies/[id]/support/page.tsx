import Link from "@/components/link";
import { requirePlatformAdmin } from "@/server/auth/session";
import { supportView } from "@/server/services/platform";
import { AppError } from "@/server/lib/errors";
import { ROLE_LABELS, type Role } from "@/server/permissions/catalog";
import { Badge, Card, Empty, PageHeader, Stat, Table, Td } from "@/components/ui";
import { dateFr, dateTimeFr } from "@/lib/format";

export const metadata = { title: "Vue support" };

/** Vue support en lecture seule : n'existe que pendant un accès accordé par le patron. Chaque affichage est journalisé. */
export default async function SupportViewPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const admin = await requirePlatformAdmin();
  const v = await supportView(admin, id).catch((e) => {
    if (e instanceof AppError) return null;
    throw e;
  });
  if (!v) {
    return (
      <>
        <PageHeader title="Vue support" />
        <Card>
          <p className="text-sm">Aucun accès en cours pour cette entreprise. Demandez-le depuis la <Link href={`/admin/companies/${id}`} className="underline">fiche entreprise</Link>.</p>
        </Card>
      </>
    );
  }
  const s = v.settings;
  return (
    <>
      <PageHeader title="Vue support (lecture seule)" subtitle={<>Accès accordé jusqu&apos;au {dateTimeFr(v.grant.expiresAt)}. Cette consultation est visible par le patron. <Link href={`/admin/companies/${id}`} className="underline">Retour à la fiche</Link></>} />
      <div className="mb-4 grid grid-cols-3 gap-3">
        <Stat label="Chantiers" value={v.counts.sites} />
        <Stat label="Devis" value={v.counts.quotes} />
        <Stat label="Factures" value={v.counts.invoices} />
      </div>
      <div className="grid gap-4 lg:grid-cols-2">
        <Card title="Membres">
          <Table head={["Nom", "Rôle", "Statut", "2FA", "Depuis"]}>
            {v.members.map((m, i) => (
              <tr key={i} className="border-t border-line">
                <Td>{m.name}</Td>
                <Td>{ROLE_LABELS[m.role as Role]}</Td>
                <Td>{m.status === "active" ? "Actif" : "Désactivé"}</Td>
                <Td>{m.totp ? "Oui" : "Non"}</Td>
                <Td>{dateFr(m.since)}</Td>
              </tr>
            ))}
          </Table>
        </Card>
        <Card title="Paramètres">
          <dl className="grid grid-cols-2 gap-2 text-sm">
            <dt className="text-muted">Métiers</dt>
            <dd>{v.trades.join(", ") || "—"}</dd>
            <dt className="text-muted">Modules désactivés</dt>
            <dd>{s.disabledModules?.join(", ") || "Aucun"}</dd>
            <dt className="text-muted">Onboarding</dt>
            <dd>{s.onboarding?.completed ? "Terminé" : "En cours"}</dd>
            <dt className="text-muted">Agents</dt>
            <dd>{s.agents?.enabled === false ? "Désactivés" : `Actifs, ${s.agents?.dailyLimit ?? 20} missions/jour`}</dd>
            <dt className="text-muted">Autonomie</dt>
            <dd className="font-mono text-xs">{JSON.stringify(s.autonomy ?? {})}</dd>
          </dl>
        </Card>
        <Card title="Alertes ouvertes">
          {v.openAlerts.length === 0 ? <Empty>Aucune.</Empty> : (
            <ul className="divide-y divide-line text-sm">
              {v.openAlerts.map((a, i) => <li key={i} className="py-1.5"><Badge tone={a.severity === 1 ? "red" : "amber"}>{a.severity === 1 ? "Urgent" : "Important"}</Badge> {a.title}</li>)}
            </ul>
          )}
        </Card>
        <Card title="Erreurs récentes">
          {v.failures.agents.length + v.failures.automations.length === 0 ? <Empty>Aucune erreur.</Empty> : (
            <ul className="divide-y divide-line text-sm">
              {v.failures.agents.map((f, i) => <li key={`a${i}`} className="py-1.5">Agent {f.agent} · {dateTimeFr(f.createdAt)}<div className="text-xs text-muted">{f.error}</div></li>)}
              {v.failures.automations.map((f, i) => <li key={`b${i}`} className="py-1.5">Automatisation · {dateTimeFr(f.createdAt)}<div className="text-xs text-muted">{f.error}</div></li>)}
            </ul>
          )}
        </Card>
        <Card title="Journal d'activité" className="lg:col-span-2">
          <ul className="divide-y divide-line text-sm">
            {v.events.map((e, i) => (
              <li key={i} className="flex gap-3 py-1.5">
                <span className="w-36 shrink-0 text-xs text-muted">{dateTimeFr(e.createdAt)}</span>
                <span className="font-mono text-xs">{e.action}</span>
                <span className="ml-auto text-xs text-muted">{e.actor}{e.agent ? ` · ${e.agent}` : ""}</span>
              </li>
            ))}
          </ul>
        </Card>
      </div>
    </>
  );
}
