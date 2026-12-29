import { requireCtx } from "@/server/auth/session";
import { can } from "@/server/permissions";
import Link from "next/link";
import { channelTitle, listChannels, listColleagues, searchMessages } from "@/server/services/messaging";
import { dateTimeFr } from "@/lib/format";
import { ActionForm } from "@/components/action-form";
import { ChannelList } from "@/components/channel-list";
import { AudiencePicker } from "@/components/channel-settings";
import { Check, PickList } from "@/components/check";
import { ROLE_LABELS } from "@/server/permissions/catalog";
import { activeSiteNames } from "@/server/services/sites";
import { Card, Field, LinkButton, PageHeader, Select } from "@/components/ui";
import { LiveRefresh } from "@/components/live-refresh";
import { canCall } from "@/server/services/calls";
import { createTopicAction, newConversationAction } from "@/app/_actions/messaging";

export const metadata = { title: "Messages" };

export default async function MessagesPage({ searchParams }: { searchParams: Promise<{ q?: string }> }) {
  const ctx = await requireCtx();
  if (!can(ctx, "messaging.read")) return <PageHeader title="Messages" subtitle="Vous n'avez pas accès à la messagerie." />;
  const q = (await searchParams).q?.trim().slice(0, 100) ?? "";
  const [rows, hits] = await Promise.all([listChannels(ctx), q.length >= 2 ? searchMessages(ctx, q) : Promise.resolve(null)]);
  const colleagues = can(ctx, "messaging.channels") && ctx.role !== "client" && ctx.role !== "subcontractor" ? await listColleagues(ctx) : [];
  const canTopic = can(ctx, "messaging.channels") && ctx.role !== "client" && ctx.role !== "subcontractor";
  const sites = canTopic && can(ctx, "sites.read") ? await activeSiteNames(ctx) : [];
  return (
    <>
      <LiveRefresh seconds={10} />
      <PageHeader title="Messages" subtitle="Conversations de chantier, d'équipe et directes." actions={canCall(ctx) ? <LinkButton href="/messages/appels">Appeler</LinkButton> : undefined} />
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
        <div className="space-y-4">
        {canTopic && (
          <Card title="Conversation par rôle">
            <ActionForm action={createTopicAction} submit="Créer" className="space-y-3">
              <Field label="Sujet" name="name" required maxLength={120} placeholder="Consignes de sécurité" />
              <Select label="Où" name="siteId" options={[...(ctx.grants.get("messaging.channels")?.scope === "all" ? [{ value: "", label: "Toute l'entreprise" }] : []), ...sites.map((s) => ({ value: s.id, label: s.name }))]} />
              <AudiencePicker selected={["office", "site_manager", "worker"]} />
              <Check name="readOnly" label="Annonces : seuls les responsables écrivent" />
            </ActionForm>
          </Card>
        )}
        {colleagues.length > 0 && (
          <Card title="Nouvelle conversation">
            <ActionForm action={newConversationAction} submit="Démarrer">
              <PickList label="Avec" name="membershipIds" options={colleagues.map((c) => ({ value: c.membershipId, label: `${c.name} · ${ROLE_LABELS[c.role as keyof typeof ROLE_LABELS] ?? ""}` }))} />
              <Field label="Nom du groupe (facultatif)" name="name" className="mt-2" maxLength={120} />
            </ActionForm>
          </Card>
        )}
        </div>
      </div>
    </>
  );
}
