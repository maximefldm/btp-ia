import Link from "@/components/link";
import { desc, eq } from "drizzle-orm";
import { requireCtx } from "@/server/auth/session";
import { read } from "@/server/services/_base";
import { notifications } from "@/server/db/schema";
import { ActionForm } from "@/components/action-form";
import { Card, Empty, PageHeader } from "@/components/ui";
import { dateTimeFr } from "@/lib/format";
import { markNotificationsReadAction } from "@/app/_actions/admin";

export const metadata = { title: "Notifications" };

export default async function NotificationsPage() {
  const ctx = await requireCtx();
  const rows = await read(ctx, (tx) => tx.select().from(notifications).where(eq(notifications.userId, ctx.userId)).orderBy(desc(notifications.createdAt)).limit(200));
  return (
    <>
      <PageHeader title="Notifications" actions={
          <div className="flex items-start gap-2">
            <Link href="/settings/notifications" className="press mt-3 rounded-lg border border-line bg-paper px-3.5 py-2 text-sm">Préférences</Link>
            <ActionForm action={markNotificationsReadAction} submit="Tout marquer comme lu" variant="secondary" />
          </div>
        } />
      <Card>
        {rows.length ? (
          <ul className="divide-y divide-line">
            {rows.map((n) => (
              <li key={n.id} className={`py-3 ${n.readAt ? "opacity-60" : ""}`}>
                <div className="flex items-center gap-2">
                  {!n.readAt && <span className="h-2 w-2 rounded-full bg-accent" aria-label="Non lu" />}
                  {n.link ? <Link href={n.link} className="flex-1 text-sm font-medium hover:underline">{n.title}</Link> : <span className="flex-1 text-sm font-medium">{n.title}</span>}
                  <span className="text-xs text-muted">{dateTimeFr(n.createdAt)}</span>
                </div>
                {n.body && <p className="mt-1 whitespace-pre-wrap text-sm text-ink-2">{n.body}</p>}
              </li>
            ))}
          </ul>
        ) : <Empty>Aucune notification.</Empty>}
      </Card>
    </>
  );
}
