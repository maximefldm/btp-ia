import Link from "@/components/link";
import type { Ctx } from "@/server/permissions";
import { can } from "@/server/permissions";
import { ROLE_LABELS } from "@/server/permissions/catalog";
import { canCall, listCallable } from "@/server/services/calls";
import { channelTitle, listColleagues, searchMessages, type listChannels } from "@/server/services/messaging";
import { activeSiteNames } from "@/server/services/sites";
import { createTopicAction, newConversationAction } from "@/app/_actions/messaging";
import { whenFr } from "@/lib/messages";
import { ActionForm } from "./action-form";
import { ChannelList } from "./channel-list";
import { AudiencePicker } from "./channel-settings";
import { Check, PickList } from "./check";
import { QuickCall } from "./quick-call";
import { NewChat } from "./new-chat";
import { EmojiText } from "./emoji";
import { Field, Select } from "./ui";

/** Colonne des conversations : seule à l'écran sur téléphone, à gauche de la conversation ouverte sur ordinateur. */
export async function ChatPane({ ctx, rows, activeId, q = "", className }: { ctx: Ctx; rows: Awaited<ReturnType<typeof listChannels>>; activeId?: string; q?: string; className?: string }) {
  const canCreate = can(ctx, "messaging.channels") && ctx.role !== "client" && ctx.role !== "subcontractor";
  const [callable, colleagues, sites, hits] = await Promise.all([
    canCall(ctx) ? listCallable(ctx) : [],
    canCreate ? listColleagues(ctx) : [],
    canCreate && can(ctx, "sites.read") ? activeSiteNames(ctx) : [],
    q.length >= 2 ? searchMessages(ctx, q) : null,
  ]);
  return (
    <div className={`flex min-h-0 w-full shrink-0 flex-col md:border-line lg:w-88 lg:border-r ${className ?? ""}`}>
      <header className="flex shrink-0 items-center gap-2 px-4 pb-3 pt-4 md:px-3.5">
        <h1 className="min-w-0 flex-1 text-2xl font-bold">Messages</h1>
        {canCall(ctx) && <QuickCall label="Appeler" className="press flex h-10 items-center gap-1.5 rounded-full bg-soft px-3.5 text-sm font-medium" people={callable.map((p) => ({ membershipId: p.membershipId, name: p.name, job: p.job || ROLE_LABELS[p.role as keyof typeof ROLE_LABELS] }))} />}
        {canCreate && (
          <NewChat
            people={colleagues.length > 0 && (
              <ActionForm action={newConversationAction} submit="Démarrer">
                <PickList label="Avec" name="membershipIds" options={colleagues.map((c) => ({ value: c.membershipId, label: `${c.name} · ${ROLE_LABELS[c.role as keyof typeof ROLE_LABELS] ?? ""}` }))} hint="Une personne : conversation directe. Plusieurs : un groupe." />
                <Field label="Nom du groupe (facultatif)" name="name" className="mt-3" maxLength={120} />
              </ActionForm>
            )}
            topic={
              <ActionForm action={createTopicAction} submit="Créer" className="space-y-3">
                <Field label="Sujet" name="name" required maxLength={120} placeholder="Consignes de sécurité" />
                <Select label="Où" name="siteId" options={[...(ctx.grants.get("messaging.channels")?.scope === "all" ? [{ value: "", label: "Toute l'entreprise" }] : []), ...sites.map((s) => ({ value: s.id, label: s.name }))]} />
                <AudiencePicker selected={["office", "site_manager", "worker"]} />
                <Check name="readOnly" label="Annonces : seuls les responsables écrivent" />
              </ActionForm>
            }
          />
        )}
      </header>
      <ChannelList key={q} rows={rows} activeId={activeId} me={ctx.membershipId} query={q}>
        {hits && (
          <section aria-label={`Messages contenant « ${q} »`}>
            <p className="px-4 pb-1 pt-1 text-[13px] text-muted">{hits.length ? `Messages contenant « ${q} »` : `Aucun message ne contient « ${q} ».`}</p>
            <ul>
              {hits.map((h) => (
                <li key={h.id} className="border-b border-line">
                  <Link href={`/messages/${h.channelId}#${h.id}`} className="block px-4 py-3 text-sm hover:bg-soft">
                    <span className="flex items-baseline gap-2"><span className="min-w-0 flex-1 truncate font-semibold">{channelTitle({ kind: h.channelKind, name: h.channelName }, h.siteName)}</span><span className="shrink-0 text-xs text-muted">{whenFr(h.createdAt)}</span></span>
                    <span className="mt-0.5 line-clamp-2 text-ink-2">{h.authorName ? `${h.authorName} : ` : ""}<EmojiText>{h.body}</EmojiText></span>
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        )}
      </ChannelList>
    </div>
  );
}
