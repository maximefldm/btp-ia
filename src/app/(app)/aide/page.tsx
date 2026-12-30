import { redirect } from "next/navigation";
import { Mail } from "lucide-react";
import { requireCtx } from "@/server/auth/session";
import { aiConfigured } from "@/server/ai/providers";
import { can } from "@/server/permissions";
import { contactEmail } from "@/server/services/contact-email";
import { listGrants, listMyTickets } from "@/server/services/support";
import { AddPanel } from "@/components/add-panel";
import { ActionForm } from "@/components/action-form";
import { HelpAssistant } from "@/components/help-assistant";
import { FileInput } from "@/components/file-input";
import { Badge, Card, Empty, LinkButton, PageHeader, TextArea } from "@/components/ui";
import { closeTicketAction, createTicketAction, decideGrantAction, replyTicketAction } from "@/app/_actions/support";
import { dateTimeFr, grantState, TICKET_KINDS, TICKET_STATUS, type TicketKind } from "@/lib/format";

export const metadata = { title: "Aide et contact" };

const CHOICES: [TicketKind, string][] = [["problem", "Signaler un problème"], ["question", "Poser une question"], ["idea", "Proposer une idée"]];

const FIELD = ["Comment pointer mes heures ?", "J'ai oublié de pointer, que faire ?", "Comment demander une absence ?", "Comment envoyer des photos du chantier ?"];
const OFFICE = ["Comment envoyer un devis à signer ?", "Comment donner accès à un salarié ?", "Comment relier ma boîte mail ?", "Comment corriger une facture émise ?"];

/** Demander à l'assistant, écrire à l'équipe BTP IA et suivre la réponse : toute l'équipe de l'entreprise, ouvriers compris. */
export default async function HelpPage({ searchParams }: { searchParams: Promise<{ motif?: string; page?: string }> }) {
  const ctx = await requireCtx();
  if (ctx.role === "client") redirect("/portal");
  const { motif, page } = await searchParams, admin = can(ctx, "admin.settings"), isOwner = ctx.role === "owner";
  const [tickets, grants, email] = await Promise.all([listMyTickets(ctx), admin ? listGrants(ctx) : [], contactEmail()]);
  const ai = can(ctx, "ai.use") && aiConfigured();
  const first = CHOICES.find(([k]) => k === motif)?.[0] ?? "problem";
  return (
    <>
      <PageHeader title="Aide et contact" subtitle={ai ? "L'assistant répond tout de suite. L'équipe BTP IA prend le relais si besoin." : "Un problème, une question, une idée : écrivez à l'équipe BTP IA."} actions={<><AddPanel label="Écrire à l'équipe" title="Écrire à l'équipe BTP IA" icon={<Mail size={17} aria-hidden />} defaultOpen={!!motif || !!page}><ActionForm action={createTicketAction} submit="Envoyer">
              <div className="space-y-4">
                <fieldset>
                  <legend className="sr-only">Votre demande</legend>
                  <div className="grid gap-2 sm:grid-cols-3">
                    {CHOICES.map(([k, l]) => (
                      <label key={k} className="flex cursor-pointer items-center gap-2 rounded-lg border border-line px-3 py-2.5 text-sm has-checked:border-ink has-checked:bg-soft has-checked:font-medium has-focus-visible:outline-2">
                        <input type="radio" name="kind" value={k} defaultChecked={k === first} className="shrink-0" /> {l}
                      </label>
                    ))}
                  </div>
                </fieldset>
                <TextArea label="Votre message" name="body" required rows={6} maxLength={5000} placeholder="Ce que vous faisiez, et ce qui s'est passé" />
                <FileInput label="Photo ou capture d'écran (facultatif)" name="file" accept="image/*,application/pdf" />
                {page?.startsWith("/") && <input type="hidden" name="page" value={page.slice(0, 200)} />}
              </div>
            </ActionForm>
            <p className="mt-3 text-xs text-muted">Nous recevons aussi votre nom, votre entreprise et le modèle de votre appareil.{!admin && " Le patron de l'entreprise peut lire vos demandes."}</p>
</AddPanel><LinkButton href="/decouvrir">Revoir la visite</LinkButton></>} />
      {can(ctx, "ai.use") && (
        <Card title="Demander à l'assistant IA" className="mb-4">
          {ai ? <HelpAssistant questions={can(ctx, "quotes.write") ? OFFICE : FIELD} /> : <p className="text-sm">L&apos;assistant n&apos;est pas encore activé. En attendant, écrivez-nous avec le bouton du haut.</p>}
        </Card>
      )}
      <div className="grid items-start gap-4 lg:grid-cols-2">
        <div className="space-y-4">
          {email && (
            <Card title="Nous contacter par email">
              <p className="text-sm">Écrivez à <a href={`mailto:${email}`} className="font-medium underline underline-offset-4 [overflow-wrap:anywhere]">{email}</a>.</p>
            </Card>
          )}
          {admin && (
            <Card title={<span id="acces" className="scroll-mt-20">Accès du support à vos données</span>}>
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
          )}
        </div>
        <section aria-label="Demandes envoyées" className="space-y-4">
          {tickets.length === 0 && <Card><Empty>Vos demandes et nos réponses apparaîtront ici.</Empty></Card>}
          {tickets.map((t) => (
            <Card key={t.id} title={<span id={`ticket-${t.id}`} className="scroll-mt-20 [overflow-wrap:anywhere]">{t.subject} <Badge tone={TICKET_STATUS[t.status]?.tone}>{TICKET_STATUS[t.status]?.label}</Badge></span>}>
              <ol className="space-y-3">
                <li>
                  <div className="text-xs text-muted">{TICKET_KINDS[t.kind as TicketKind] ?? t.kind} · {t.userId === ctx.userId ? "Vous" : t.authorName} · {dateTimeFr(t.createdAt)}</div>
                  <p className="mt-1 whitespace-pre-wrap text-sm [overflow-wrap:anywhere]">{t.body}</p>
                  {t.fileKey && <a href={`/api/support/${t.id}/photo`} target="_blank" rel="noreferrer" className="mt-2 inline-block text-sm underline">Voir la photo jointe</a>}
                </li>
                {t.thread.map(({ m, authorName }) => (
                  <li key={m.id} className={m.fromPlatform ? "rounded-lg bg-soft p-3" : undefined}>
                    <div className="text-xs text-muted">{m.fromPlatform ? "Support BTP IA" : authorName} · {dateTimeFr(m.createdAt)}</div>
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
        </section>
      </div>
    </>
  );
}
