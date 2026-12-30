import { headers } from "next/headers";
import { ModuleTabs } from "@/components/nav";
import Link from "@/components/link";
import { ChevronLeft, HardHat } from "lucide-react";
import { requireCtx } from "@/server/auth/session";
import { orNotFound } from "@/server/lib/page";
import { canManageChannel, canPost, channelPeople, channelTitle, conversationView, listChannels, listColleagues } from "@/server/services/messaging";
import { ChannelSettings } from "@/components/channel-settings";
import { ChatAvatar } from "@/components/chat-parts";
import { ChatPane } from "@/components/chat-pane";
import { Conversation } from "@/components/conversation";
import { LiveRefresh } from "@/components/live-refresh";
import { callableMember } from "@/server/services/calls";
import { CallButtons } from "@/components/call-center";
import { nativeApp } from "@/server/lib/native";
import { can } from "@/server/permissions";
import { ROLE_LABELS } from "@/server/permissions/catalog";

export const metadata = { title: "Conversation" };

const ABOUT: Record<string, string> = { site: "Équipe du chantier", subcontractors: "Équipe et sous-traitants", client: "Équipe et client", internal: "Toute l'entreprise", topic: "Conversation ouverte par rôle" };

export default async function ConversationPage({ params }: { params: Promise<{ id: string }> }) {
  const ctx = await requireCtx();
  const { id } = await params;
  const conv = await orNotFound(conversationView(ctx, id, { quiet: (await headers()).has("x-btp-keep") }));
  const { channel } = conv;
  const [rows, people, native] = await Promise.all([listChannels(ctx), channelPeople(ctx, id), nativeApp()]);
  const row = rows.find((r) => r.channel.id === id);
  const title = row?.title ?? channelTitle(channel, conv.siteName);
  const manage = canManageChannel(ctx, channel);
  const direct = channel.kind === "direct";
  const other = direct ? people.find((p) => p.membershipId !== ctx.membershipId) : undefined;
  const [others, callee] = await Promise.all([
    manage && channel.kind === "group" ? listColleagues(ctx).then((l) => l.filter((c) => !people.some((p) => p.membershipId === c.membershipId))) : [],
    other ? callableMember(ctx, other.membershipId) : null,
  ]);
  const about = other ? ROLE_LABELS[other.role as keyof typeof ROLE_LABELS] : channel.kind === "group" ? people.map((p) => (p.membershipId === ctx.membershipId ? "Vous" : p.name.split(" ")[0])).join(", ") : channel.readOnly ? "Annonces" : ABOUT[channel.kind];

  return (
    <>
    <ModuleTabs className="mb-4" />
    <div className="chat-shell" data-open="">
      <LiveRefresh seconds={30} />
      <ChatPane ctx={ctx} rows={rows} activeId={id} className="hidden lg:flex" />
      <section aria-label={title} className="flex min-h-0 flex-1 flex-col">
        <header className="relative z-20 flex shrink-0 items-center gap-2.5 border-b border-line bg-card-low px-2 pb-2 pt-[calc(0.5rem+var(--safe-top))] md:px-4 md:py-2.5">
          <Link href="/messages" aria-label="Retour aux conversations" className="press -mr-1.5 flex h-11 w-9 shrink-0 items-center justify-center lg:hidden"><ChevronLeft size={27} aria-hidden /></Link>
          <ChatAvatar size={42} kind={channel.kind} readOnly={channel.readOnly} name={title} seed={channel.siteId ?? row?.otherId ?? channel.id} />
          <div className="min-w-0 flex-1">
            <h1 className="truncate text-base font-semibold leading-tight">{title}</h1>
            {about && <p className="truncate text-[13px] text-muted">{about}</p>}
          </div>
          {channel.siteId && <Link href={ctx.role === "client" ? "/portal" : `/sites/${channel.siteId}`} aria-label="Voir le chantier" className="press flex h-10 min-w-10 shrink-0 items-center justify-center gap-1.5 rounded-full bg-soft text-sm font-medium sm:px-3.5"><HardHat size={18} aria-hidden /><span className="hidden sm:inline">Voir le chantier</span></Link>}
          {callee && <CallButtons to={callee.membershipId} name={callee.name} compact />}
          {(people.length > 0 || manage) && !direct && <ChannelSettings channel={channel} people={people} others={others} manage={manage} me={ctx.membershipId} />}
        </header>
        <Conversation key={id} channelId={id} messages={conv.messages} more={conv.more} group={!direct} canWrite={can(ctx, "messaging.write") && canPost(ctx, channel)} canModerate={ctx.role === "owner" || ctx.role === "admin"} native={native} readBefore={conv.readBefore?.toISOString() ?? null} closed={channel.readOnly ? "Annonces : seuls les responsables écrivent ici." : "Vous pouvez lire cette conversation, pas y écrire."} />
      </section>
    </div>
    </>
  );
}
