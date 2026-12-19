import { redirect } from "next/navigation";
import { requireCtx } from "@/server/auth/session";
import { can } from "@/server/permissions";
import { listGrants, listMyTickets } from "@/server/services/support";
import { ActionForm } from "@/components/action-form";
import { Badge, Card, Empty, Field, PageHeader, TextArea } from "@/components/ui";
import { closeTicketAction, createTicketAction, decideGrantAction, replyTicketAction } from "@/app/_actions/support";
import { dateTimeFr, grantState, TICKET_STATUS } from "@/lib/format";

export const metadata = { title: "Support" };

export default async function SupportPage() {
  const ctx = await requireCtx();
  if (ctx.role === "client") redirect("/portal");
  if (!can(ctx, "admin.settings")) return <PageHeader title="Support" subtitle="Le patron ou un administrateur contacte le support pour l'entreprise." />;
  const [tickets, grants] = await Promise.all([listMyTickets(ctx), listGrants(ctx)]);
  const isOwner = ctx.role === "owner";
  return (
    <>
      <PageHeader title="Support BTP Pro" subtitle="Posez une question à l'équipe, suivez les réponses et gardez la main sur les accès à vos données." />
      <div className="grid gap-4 lg:grid-cols-[1fr_380px]">
        <div className="space-y-4">
          {tickets.length === 0 && <Card><Empty>Aucune demande pour l&apos;instant.</Empty></Card>}
          {tickets.map((t) => (
            <Card key={t.id} title={<span id={`ticket-${t.id}`}>{t.subject} <Badge tone={TICKET_STATUS[t.status]?.tone}>{TICKET_STATUS[t.status]?.label}</Badge></span>}>
              <ol className="space-y-3">
                <li>
                  <div className="text-xs text-muted">{dateTimeFr(t.createdAt)}</div>
                  <p className="mt-1 whitespace-pre-wrap text-sm">{t.body}</p>
                </li>
                {t.thread.map(({ m, authorName }) => (
                  <li key={m.id} className={m.fromPlatform ? "rounded-lg bg-soft p-3" : undefined}>
                    <div className="text-xs text-muted">{m.fromPlatform ? "Support BTP Pro" : authorName} · {dateTimeFr(m.createdAt)}</div>
                    <p className="mt-1 whitespace-pre-wrap text-sm">{m.body}</p>
                  </li>
                ))}
              </ol>
              {t.status !== "closed" && (
                <div className="mt-3 border-t border-line pt-3">
                  <ActionForm action={replyTicketAction} submit="Répondre" variant="secondary">
                    <input type="hidden" name="ticketId" value={t.id} />
                    <TextArea label="Votre message" name="body" required rows={3} maxLength={5000} />
                  </ActionForm>
                  <ActionForm action={closeTicketAction} submit="Fermer la demande" variant="secondary">
                    <input type="hidden" name="ticketId" value={t.id} />
                  </ActionForm>
                </div>
              )}
            </Card>
          ))}
        </div>
        <div className="space-y-4">
          <Card title="Nouvelle demande">
            <ActionForm action={createTicketAction} submit="Envoyer">
              <div className="space-y-3">
                <Field label="Sujet" name="subject" required maxLength={150} />
                <TextArea label="Décrivez le problème" name="body" required rows={5} maxLength={5000} />
              </div>
            </ActionForm>
          </Card>
          <Card title="Accès du support à vos données">
            <p className="mb-3 text-sm text-muted">Le support ne voit rien de vos chantiers sans votre accord. Un accès accordé est limité dans le temps, en lecture seule, et vous pouvez le couper à tout moment.</p>
            {grants.length === 0 ? (
              <Empty>Aucune demande d&apos;accès.</Empty>
            ) : (
              <ul className="divide-y divide-line text-sm">
                {grants.map(({ g, adminName }) => {
                  const st = grantState(g);
                  return (
                    <li key={g.id} className="py-3">
                      <div className="flex flex-wrap items-center gap-2">
                        <Badge tone={st.tone}>{st.label}</Badge>
                        <span className="text-xs text-muted">{adminName} · {dateTimeFr(g.createdAt)} · {g.durationHours} h</span>
                      </div>
                      <p className="mt-1">{g.reason}</p>
                      {st.active && g.expiresAt && <p className="text-xs text-muted">Jusqu&apos;au {dateTimeFr(g.expiresAt)}</p>}
                      {isOwner && st.pending && (
                        <div className="flex gap-2">
                          <ActionForm action={decideGrantAction} submit="Accorder">
                            <input type="hidden" name="grantId" value={g.id} />
                            <input type="hidden" name="decision" value="approve" />
                          </ActionForm>
                          <ActionForm action={decideGrantAction} submit="Refuser" variant="secondary">
                            <input type="hidden" name="grantId" value={g.id} />
                            <input type="hidden" name="decision" value="refuse" />
                          </ActionForm>
                        </div>
                      )}
                      {isOwner && st.active && (
                        <ActionForm action={decideGrantAction} submit="Révoquer maintenant" variant="danger">
                          <input type="hidden" name="grantId" value={g.id} />
                          <input type="hidden" name="decision" value="revoke" />
                        </ActionForm>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
            {!isOwner && <p className="mt-2 text-xs text-muted">Seul le patron accorde ou refuse un accès.</p>}
          </Card>
        </div>
      </div>
    </>
  );
}
