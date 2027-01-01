import Link from "@/components/link";
import { notFound } from "next/navigation";
import { getTicketAdmin } from "@/server/services/platform";
import { AppError } from "@/server/lib/errors";
import { ActionForm } from "@/components/action-form";
import { Badge, Card, PageHeader, TextArea } from "@/components/ui";
import { replyTicketAdminAction, setTicketStatusAdminAction } from "@/app/_actions/platform";
import { dateTimeFr, TICKET_KINDS, TICKET_STATUS, type TicketKind } from "@/lib/format";

export const metadata = { title: "Ticket" };

export default async function AdminTicketPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const d = await getTicketAdmin(id).catch((e) => {
    if (e instanceof AppError) notFound();
    throw e;
  });
  const t = d.t;
  return (
    <>
      <PageHeader
        title={t.subject}
        subtitle={<>{TICKET_KINDS[t.kind as TicketKind] ?? t.kind} · <Badge tone={TICKET_STATUS[t.status]?.tone}>{TICKET_STATUS[t.status]?.label}</Badge> · {t.companyId ? <Link href={`/admin/companies/${t.companyId}`} className="underline">{d.companyName}</Link> : "Sans entreprise"} · {d.authorName ?? "?"}</>}
      />
      <Card className="mb-4">
        <ol className="space-y-4">
          <li>
            <div className="text-xs text-muted">{d.authorName} · {dateTimeFr(t.createdAt)}</div>
            <p className="mt-1 whitespace-pre-wrap text-sm">{t.body}</p>
            {t.fileKey && <a href={`/api/support/${t.id}/photo?admin=1`} target="_blank" rel="noreferrer" className="mt-2 inline-block text-sm underline">Ouvrir la photo jointe</a>}
            {t.context && <p className="mt-2 text-xs text-muted [overflow-wrap:anywhere]">{t.context}</p>}
          </li>
          {d.thread.map(({ m, authorName }) => (
            <li key={m.id} className={m.fromPlatform ? "rounded-lg bg-soft p-3" : undefined}>
              <div className="text-xs text-muted">{authorName}{m.fromPlatform ? " (support BTP IA)" : ""} · {dateTimeFr(m.createdAt)}</div>
              <p className="mt-1 whitespace-pre-wrap text-sm">{m.body}</p>
            </li>
          ))}
        </ol>
      </Card>
      <Card title="Répondre">
        <ActionForm action={replyTicketAdminAction} submit="Envoyer">
          <input type="hidden" name="ticketId" value={t.id} />
          <TextArea label="Message" name="body" required rows={5} maxLength={5000} />
          <label className="mt-2 flex items-center gap-2 text-sm"><input type="checkbox" name="close" value="1" /> Fermer le ticket après l&apos;envoi</label>
        </ActionForm>
        {t.status === "closed" && (
          <ActionForm action={setTicketStatusAdminAction} submit="Rouvrir" variant="secondary">
            <input type="hidden" name="ticketId" value={t.id} />
            <input type="hidden" name="status" value="open" />
          </ActionForm>
        )}
      </Card>
    </>
  );
}
