import Link from "next/link";
import { requireCtx } from "@/server/auth/session";
import { getConversation, listChannels, channelTitle } from "@/server/services/messaging";
import { ActionForm } from "@/components/action-form";
import { ChannelList } from "@/components/channel-list";
import { LiveRefresh } from "@/components/live-refresh";
import { MessageComposer } from "@/components/message-composer";
import { Card } from "@/components/ui";
import { deleteMessageAction, postMessageAction } from "@/app/_actions/messaging";
import { can } from "@/server/permissions";
import { dateTimeFr } from "@/lib/format";

export const metadata = { title: "Conversation" };

export default async function ConversationPage({ params }: { params: Promise<{ id: string }> }) {
  const ctx = await requireCtx();
  const { id } = await params;
  const conv = await getConversation(ctx, id);
  const rows = await listChannels(ctx);
  const title = rows.find((r) => r.channel.id === id)?.title ?? channelTitle(conv.channel, conv.siteName);
  const canWrite = can(ctx, "messaging.write");
  const canModerate = ctx.role === "owner" || ctx.role === "admin";

  return (
    <>
      <LiveRefresh seconds={5} />
      <div className="grid h-[calc(100vh-7rem)] gap-4 lg:grid-cols-[300px_1fr]">
        <Card className="hidden overflow-auto p-0! lg:block">
          <ChannelList rows={rows} activeId={id} />
        </Card>
        <section className="flex min-h-0 flex-col rounded-xl border border-line bg-paper">
          <header className="flex items-center gap-3 border-b border-line px-4 py-3">
            <Link href="/messages" className="text-sm text-muted lg:hidden" aria-label="Retour aux conversations">
              ←
            </Link>
            <h1 className="flex-1 truncate text-base font-semibold">{title}</h1>
            {conv.channel.siteId && (
              <Link href={`/sites/${conv.channel.siteId}`} className="text-sm text-muted hover:underline">
                Fiche chantier
              </Link>
            )}
          </header>
          <ol className="flex-1 space-y-3 overflow-auto px-4 py-3" aria-live="polite">
            {conv.messages.length === 0 && <li className="text-sm text-muted">Aucun message pour l&apos;instant.</li>}
            {conv.messages.map(({ message: m, authorName }) => {
              const mine = m.authorMembershipId === ctx.membershipId;
              return (
                <li key={m.id} className={mine ? "flex flex-col items-end" : "flex flex-col items-start"}>
                  <span className="mb-0.5 text-xs text-muted">
                    {m.authorKind === "ai" ? `Assistant${authorName ? ` (pour ${authorName})` : ""}` : m.authorKind === "system" ? "BTP Pro" : mine ? "Vous" : authorName ?? "—"} · {dateTimeFr(m.createdAt)}
                  </span>
                  <div className={`max-w-[80%] whitespace-pre-wrap rounded-2xl px-3 py-2 text-sm ${mine ? "bg-ink text-white" : "bg-soft"}`}>
                    {m.body}
                    {m.attachments.map((a) => (
                      <Link key={a.documentId} href={`/documents/${a.documentId}`} className="mt-1 block underline">
                        {a.name}
                      </Link>
                    ))}
                  </div>
                  {(mine || canModerate) && (
                    <ActionForm action={deleteMessageAction} hideSubmit className="mt-0.5">
                      <input type="hidden" name="id" value={m.id} />
                      <button className="text-xs text-muted hover:underline">Retirer</button>
                    </ActionForm>
                  )}
                </li>
              );
            })}
          </ol>
          {canWrite ? <MessageComposer action={postMessageAction} channelId={id} /> : <p className="border-t border-line p-3 text-sm text-muted">Lecture seule.</p>}
        </section>
      </div>
    </>
  );
}
