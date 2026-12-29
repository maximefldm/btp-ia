import Link from "@/components/link";
import { listTickets } from "@/server/services/platform";
import { Badge, Card, Empty, PageHeader, Table, Td } from "@/components/ui";
import { dateTimeFr, TICKET_STATUS } from "@/lib/format";

export const metadata = { title: "Support" };

export default async function TicketsPage({ searchParams }: { searchParams: Promise<{ status?: string }> }) {
  const { status } = await searchParams;
  const rows = await listTickets(status);
  const tabs = [["", "Tous"], ["open", "Ouverts"], ["answered", "Répondus"], ["closed", "Fermés"]];
  return (
    <>
      <PageHeader title="Support" subtitle="Demandes envoyées par les entreprises depuis leurs paramètres." />
      <nav aria-label="Filtrer les tickets" className="mb-3 flex gap-2 text-sm">
        {tabs.map(([v, l]) => (
          <Link key={v} href={v ? `/admin/tickets?status=${v}` : "/admin/tickets"} aria-current={(status ?? "") === v ? "page" : undefined} className="rounded-full border border-line px-3 py-1 aria-[current=page]:border-brand aria-[current=page]:bg-brand aria-[current=page]:text-white">{l}</Link>
        ))}
      </nav>
      <Card>
        {rows.length === 0 ? (
          <Empty>Aucun ticket.</Empty>
        ) : (
          <Table head={["Sujet", "Entreprise", "Auteur", "Mis à jour", "Statut"]}>
            {rows.map(({ t, companyName, authorName }) => (
              <tr key={t.id} className="border-t border-line">
                <Td><Link href={`/admin/tickets/${t.id}`} className="font-medium hover:underline">{t.subject}</Link></Td>
                <Td>{companyName ?? "—"}</Td>
                <Td>{authorName ?? "—"}</Td>
                <Td>{dateTimeFr(t.updatedAt)}</Td>
                <Td><Badge tone={TICKET_STATUS[t.status]?.tone}>{TICKET_STATUS[t.status]?.label ?? t.status}</Badge></Td>
              </tr>
            ))}
          </Table>
        )}
      </Card>
    </>
  );
}
