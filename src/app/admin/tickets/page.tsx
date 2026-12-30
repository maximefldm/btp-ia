import Link from "@/components/link";
import { listTickets } from "@/server/services/platform";
import { Badge, Card, Empty, PageHeader, Table, Td } from "@/components/ui";
import { ActionForm } from "@/components/action-form";
import { Field } from "@/components/ui";
import { saveContactEmailAction } from "@/app/_actions/platform";
import { contactSettings } from "@/server/services/contact-email";
import { dateTimeFr, TICKET_KINDS, TICKET_STATUS, type TicketKind } from "@/lib/format";

export const metadata = { title: "Support" };

export default async function TicketsPage({ searchParams }: { searchParams: Promise<{ status?: string }> }) {
  const { status } = await searchParams;
  const [rows, contact] = await Promise.all([listTickets(status), contactSettings()]);
  const tabs = [["", "Tous"], ["open", "Ouverts"], ["answered", "Répondus"], ["closed", "Fermés"]];
  return (
    <>
      <PageHeader title="Support" subtitle="Demandes envoyées par les entreprises depuis « Aide et contact »." />
      <nav aria-label="Filtrer les tickets" className="mb-3 flex gap-2 text-sm">
        {tabs.map(([v, l]) => (
          <Link key={v} href={v ? `/admin/tickets?status=${v}` : "/admin/tickets"} aria-current={(status ?? "") === v ? "page" : undefined} className="rounded-full border border-line px-3 py-1 aria-[current=page]:border-brand aria-[current=page]:bg-brand aria-[current=page]:text-white">{l}</Link>
        ))}
      </nav>
      <Card>
        {rows.length === 0 ? (
          <Empty>Aucun ticket.</Empty>
        ) : (
          <Table head={["Motif", "Sujet", "Entreprise", "Auteur", "Mis à jour", "Statut"]}>
            {rows.map(({ t, companyName, authorName }) => (
              <tr key={t.id} className="border-t border-line">
                <Td><Badge tone={t.kind === "problem" ? "red" : "gray"}>{TICKET_KINDS[t.kind as TicketKind] ?? t.kind}</Badge></Td>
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
      <Card title="Adresse email de contact" className="mt-4 max-w-2xl">
        <p className="mb-3 text-sm">Affichée dans « Aide et contact » et sur les pages publiques. Chaque nouvelle demande y est aussi envoyée{contact.canSend ? "." : ", dès que le service d'envoi d'emails sera branché. En attendant, tout arrive ici."}</p>
        <ActionForm action={saveContactEmailAction}>
          <Field label="Adresse" name="email" type="email" maxLength={200} placeholder="Vide : aucune adresse affichée" defaultValue={contact.saved ?? ""} hint={!contact.saved && contact.shown ? `Sans saisie, l'adresse des mentions légales est affichée : ${contact.shown}` : undefined} />
        </ActionForm>
      </Card>
    </>
  );
}
