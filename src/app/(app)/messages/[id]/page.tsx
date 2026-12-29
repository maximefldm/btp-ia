import Link from "next/link";
import { requireCtx } from "@/server/auth/session";
import { orNotFound } from "@/server/lib/page";
import { canManageChannel, canPost, channelPeople, getConversation, listChannels, listColleagues, channelTitle } from "@/server/services/messaging";
import { ActionForm } from "@/components/action-form";
import { ChannelSettings } from "@/components/channel-settings";
import { ChannelList } from "@/components/channel-list";
import { LiveRefresh } from "@/components/live-refresh";
import { MessageComposer } from "@/components/message-composer";
import { Card } from "@/components/ui";
import { deleteMessageAction, postMessageAction } from "@/app/_actions/messaging";
import { reportContentAction } from "@/app/_actions/support";
import { callableMember } from "@/server/services/calls";
import { CallButtons } from "@/components/call-center";
import { nativeApp } from "@/server/lib/native";
import { can } from "@/server/permissions";
import { dateTimeFr } from "@/lib/format";

export const metadata = { title: "Conversation" };

export default async function ConversationPage({ params }: { params: Promise<{ id: string }> }) {
  const ctx = await requireCtx();
  const { id } = await params;
  const conv = await orNotFound(getConversation(ctx, id));
  const rows = await listChannels(ctx);
  const title = rows.find((r) => r.channel.id === id)?.title ?? channelTitle(conv.channel, conv.siteName);
  const canWrite = can(ctx, "messaging.write") && canPost(ctx, conv.channel);
  const manage = canManageChannel(ctx, conv.channel);
  const people = await channelPeople(ctx, id);
  const others = manage && conv.channel.kind === "group" ? (await listColleagues(ctx)).filter((c) => !people.some((p) => p.membershipId === c.membershipId)) : [];
  const native = await nativeApp();
  const callee = conv.channel.kind === "direct" ? await callableMember(ctx, people.find((p) => p.membershipId !== ctx.membershipId)?.membershipId) : null;
  const canModerate = ctx.role === "owner" || ctx.role === "admin";

  return (
    <>
      <LiveRefresh seconds={5} />
      <div className="grid h-[calc(100dvh-7rem-var(--safe-top)-var(--safe-bottom))] gap-4 lg:grid-cols-[300px_1fr]">
        <Card className="hidden overflow-auto p-0! lg:block">
          <ChannelList rows={rows} activeId={id} />
        </Card>
        <section className="flex min-h-0 flex-col rounded-xl border border-line bg-paper">
          <header className="relative flex items-center gap-3 border-b border-line px-4 py-3">
            <Link href="/messages" className="text-sm text-muted lg:hidden" aria-label="Retour aux conversations">
              ←
            </Link>
            <h1 className="flex-1 truncate text-base font-semibold">{title}</h1>
            {conv.channel.siteId && (
              <Link href={`/sites/${conv.channel.siteId}`} className="text-sm text-muted hover:underline">
                Fiche chantier
              </Link>
            )}
            {callee && <CallButtons to={callee.membershipId} name={callee.name} compact />}
            {(people.length > 0 || manage) && conv.channel.kind !== "direct" && (
              <ChannelSettings channel={conv.channel} people={people} others={others} manage={manage} me={ctx.membershipId} />
            )}
          </header>
          <ol className="flex-1 space-y-3 overflow-auto px-4 py-3" aria-live="polite">
            {conv.messages.length === 0 && <li className="text-sm text-muted">Aucun message pour l&apos;instant.</li>}
            {conv.messages.map(({ message: m, authorName }) => {
              const mine = m.authorMembershipId === ctx.membershipId;
              return (
                <li key={m.id} className={mine ? "flex flex-col items-end" : "flex flex-col items-start"}>
                  <span className="mb-0.5 text-xs text-muted">
                    {m.authorKind === "ai" ? `Assistant${authorName ? ` (pour ${authorName})` : ""}` : m.authorKind === "system" ? "BTP IA" : mine ? "Vous" : authorName ?? "—"} · {dateTimeFr(m.createdAt)}
                  </span>
                  <div className={`max-w-[80%] whitespace-pre-wrap rounded-2xl px-3 py-2 text-sm ${mine ? "bg-brand text-white" : "bg-soft"}`}>
                    {m.body}
                    {m.attachments.map((a) =>
                      a.mimeType.startsWith("audio/") ? (
                        <audio key={a.documentId} controls preload="none" src={`/api/documents/${a.documentId}`} className="mt-1 max-w-full" aria-label="Message vocal" />
                      ) : ["image/jpeg", "image/png", "image/webp"].includes(a.mimeType) ? (
                        <Link key={a.documentId} href={`/documents/${a.documentId}`} className="mt-1 block">
                          {/* eslint-disable-next-line @next/next/no-img-element -- fichier privé servi après contrôle d'accès */}
                          <img src={`/api/documents/${a.documentId}?size=view`} alt={a.name} loading="lazy" className="max-h-56 rounded-lg object-cover" />
                        </Link>
                      ) : (
                        <Link key={a.documentId} href={`/documents/${a.documentId}`} className="mt-1 block underline">
                          {a.name}
                        </Link>
                      ),
                    )}
                    {m.places.map((pl) =>
                      pl.lat != null && pl.lon != null ? (
                        <span key={pl.text} className="mt-1 flex flex-wrap gap-2 text-xs">
                          <span>📍 {pl.label}</span>
                          <a href={`https://www.google.com/maps/dir/?api=1&destination=${pl.lat},${pl.lon}`} target="_blank" rel="noopener noreferrer" className="underline">Itinéraire</a>
                          <a href={`https://waze.com/ul?ll=${pl.lat},${pl.lon}&navigate=yes`} target="_blank" rel="noopener noreferrer" className="underline">Waze</a>
                        </span>
                      ) : (
                        <span key={pl.text} className="mt-1 block text-xs">
                          ⚠ Adresse « {pl.text} » ambiguë, à vérifier avant de partir : {pl.candidates?.join(" ; ")}
                        </span>
                      ),
                    )}
                  </div>
                  {(mine || canModerate) && (
                    <ActionForm action={deleteMessageAction} hideSubmit className="mt-0.5">
                      <input type="hidden" name="id" value={m.id} />
                      <button className="text-xs text-muted hover:underline">Retirer</button>
                    </ActionForm>
                  )}
                  {native && !mine && m.authorKind !== "system" && (
                    <ActionForm action={reportContentAction} hideSubmit className="mt-0.5">
                      <input type="hidden" name="kind" value="message" />
                      <input type="hidden" name="id" value={m.id} />
                      <button className="text-xs text-muted hover:underline">Signaler</button>
                    </ActionForm>
                  )}
                </li>
              );
            })}
          </ol>
          {canWrite ? <MessageComposer action={postMessageAction} channelId={id} voice={!!conv.channel.siteId} /> : <p className="border-t border-line p-3 text-sm text-muted">{conv.channel.readOnly ? "Annonces : seuls les responsables écrivent ici." : "Lecture seule."}</p>}
        </section>
      </div>
    </>
  );
}
