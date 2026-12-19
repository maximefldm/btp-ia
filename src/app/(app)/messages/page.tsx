import { requireCtx } from "@/server/auth/session";
import { can } from "@/server/permissions";
import { listChannels, listColleagues } from "@/server/services/messaging";
import { ActionForm } from "@/components/action-form";
import { ChannelList } from "@/components/channel-list";
import { Card, Field, PageHeader } from "@/components/ui";
import { LiveRefresh } from "@/components/live-refresh";
import { newConversationAction } from "@/app/_actions/messaging";

export const metadata = { title: "Messages" };

export default async function MessagesPage() {
  const ctx = await requireCtx();
  if (!can(ctx, "messaging.read")) return <PageHeader title="Messages" subtitle="Vous n'avez pas accès à la messagerie." />;
  const rows = await listChannels(ctx);
  const colleagues = can(ctx, "messaging.channels") && ctx.role !== "client" && ctx.role !== "subcontractor" ? await listColleagues(ctx) : [];
  return (
    <>
      <LiveRefresh seconds={10} />
      <PageHeader title="Messages" subtitle="Conversations de chantier, d'équipe et directes." />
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
