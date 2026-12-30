import { ModuleTabs } from "@/components/nav";
import { MessagesSquare } from "lucide-react";
import { requireCtx } from "@/server/auth/session";
import { can } from "@/server/permissions";
import { listChannels } from "@/server/services/messaging";
import { ChatPane } from "@/components/chat-pane";
import { LiveRefresh } from "@/components/live-refresh";
import { PageHeader } from "@/components/ui";

export const metadata = { title: "Messages" };

export default async function MessagesPage({ searchParams }: { searchParams: Promise<{ q?: string }> }) {
  const ctx = await requireCtx();
  if (!can(ctx, "messaging.read")) return <PageHeader title="Messages" subtitle="Vous n'avez pas accès à la messagerie." />;
  const q = (await searchParams).q?.trim().slice(0, 100) ?? "";
  const rows = await listChannels(ctx);
  return (
    <>
    <ModuleTabs className="mb-4" />
    <div className="chat-shell">
      <LiveRefresh seconds={60} />
      <ChatPane ctx={ctx} rows={rows} q={q} />
      <div className="chat-wall hidden flex-1 flex-col items-center justify-center gap-3 p-8 text-center lg:flex">
        <span aria-hidden className="tile flex h-16 w-16 items-center justify-center rounded-full"><MessagesSquare size={28} strokeWidth={1.7} /></span>
        <p className="text-lg font-semibold">Choisissez une conversation</p>
        <p className="max-w-xs text-sm text-muted">Chantiers, équipe et collègues : tout ce qui s&apos;est dit reste ici.</p>
      </div>
    </div>
    </>
  );
}
