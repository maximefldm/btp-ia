import { requireCtx } from "@/server/auth/session";
import { can } from "@/server/permissions";
import Link from "next/link";
import { channelTitle, listChannels, listColleagues, searchMessages } from "@/server/services/messaging";
import { dateTimeFr } from "@/lib/format";
import { ActionForm } from "@/components/action-form";
import { ChannelList } from "@/components/channel-list";
import { Card, Field, PageHeader } from "@/components/ui";
import { LiveRefresh } from "@/components/live-refresh";
import { newConversationAction } from "@/app/_actions/messaging";

export const metadata = { title: "Messages" };

export default async function MessagesPage({ searchParams }: { searchParams: Promise<{ q?: string }> }) {
  const ctx = await requireCtx();
  if (!can(ctx, "messaging.read")) return <PageHeader title="Messages" subtitle="Vous n'avez pas accès à la messagerie." />;
  const q = (await searchParams).q?.trim().slice(0, 100) ?? "";
  const [rows, hits] = await Promise.all([listChannels(ctx), q.length >= 2 ? searchMessages(ctx, q) : Promise.resolve(null)]);
  const colleagues = can(ctx, "messaging.channels") && ctx.role !== "client" && ctx.role !== "subcontractor" ? await listColleagues(ctx) : [];
  return (
    <>
      <LiveRefresh seconds={10} />
      <PageHeader title="Messages" subtitle="Conversations de chantier, d'équipe et directes." />
      <form role="search" className="mb-4 flex gap-2">
        <input name="q" defaultValue={q} placeholder="Rechercher dans les messages" aria-label="Rechercher dans les messages" className="w-72 rounded-lg border border-line bg-paper px-3 py-2 text-sm" />
        <button className="press rounded-lg border border-line bg-paper px-3 py-2 text-sm">Rechercher</button>
      </form>
      {hits && (
        <Card title={`Résultats pour « ${q} »`} className="mb-4">
          {hits.length === 0 ? (
            <p className="text-sm text-muted">Aucun message trouvé.</p>
          ) : (
            <ul className="divide-y divide-line">
              {hits.map((h) => (
                <li key={h.id} className="py-2 text-sm">
                  <Link href={`/messages/${h.channelId}`} className="font-medium hover:underline">{channelTitle({ kind: h.channelKind, name: h.channelName }, h.siteName)}</Link>
                  <span className="ml-2 text-xs text-muted">{h.authorName ?? "—"} · {dateTimeFr(h.createdAt)}</span>
                  <p className="line-clamp-2 text-muted">{h.body}</p>
                </li>
              ))}
            </ul>
          )}
        </Card>
      )}
      <div className="grid gap-4 lg:grid-cols-[1fr_320px]">
        <Card className="p-0!">
          <ChannelList rows={rows} />
        </Card>
        {colleagues.length > 0 && (
          <Card title="Nouvelle conversation">
            <ActionForm action={newConversationAction} submit="Démarrer">
              <fieldset>
                <legend className="mb-1 text-xs font-medium text-ink-2">Avec</legend>
                <ul className="max-h-56 space-y-1 overflow-auto">
                  {colleagues.map((c) => (
                    <li key={c.membershipId}>
                      <label className="flex items-center gap-2 text-sm">
                        <input type="checkbox" name="membershipIds" value={c.membershipId} /> {c.name}
                      </label>
                    </li>
                  ))}
                </ul>
              </fieldset>
              <Field label="Nom du groupe (facultatif)" name="name" className="mt-2" maxLength={120} />
            </ActionForm>
          </Card>
        )}
      </div>
    </>
  );
}
