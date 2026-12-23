import { redirect } from "next/navigation";
import { desc } from "drizzle-orm";
import { requireCtx } from "@/server/auth/session";
import { can } from "@/server/permissions";
import { trustGroups } from "@/server/ai/executor";
import { read } from "@/server/services/_base";
import { aiMemories } from "@/server/db/schema";
import { requirePerm } from "@/server/permissions";
import { ChatPanel } from "@/components/chat-panel";
import { ActionForm } from "@/components/action-form";
import { Card, Empty, PageHeader } from "@/components/ui";
import { deleteMemoryAction } from "@/app/_actions/admin";

export const metadata = { title: "Assistant" };
const SCOPE: Record<string, string> = { site: "Chantier", owner_preference: "Préférence", company_rule: "Règle", observed_habit: "Habitude", one_off: "Ponctuel" };

export default async function AssistantPage() {
  const ctx = await requireCtx();
  if (ctx.role === "client") redirect("/portal");
  requirePerm(ctx, "ai.use");
  const memories = await read(ctx, (tx) => tx.select().from(aiMemories).orderBy(desc(aiMemories.updatedAt)).limit(100));
  return (
    <>
      <PageHeader title="Assistant" subtitle="Le centre de commande de l'application : chaque action passe par les mêmes règles et permissions que l'interface." />
      <div className="grid gap-4 lg:grid-cols-3">
        <div className="lg:col-span-2"><ChatPanel inline team={!can(ctx, "finance.read")} confidence={{ groups: trustGroups(ctx), trust: ctx.trust }} /></div>
        <Card title="Mémoire de l'entreprise">
          {memories.length ? (
            <ul className="divide-y divide-line">
              {memories.map((m) => (
                <li key={m.id} className={`py-2 text-sm ${m.active ? "" : "opacity-50"}`}>
                  <div className="text-xs text-muted">{SCOPE[m.scope] ?? m.scope} · {m.key}</div>
                  <div>{m.content}</div>
                  <div className="mt-1 flex gap-3">
                    <ActionForm action={deleteMemoryAction} hideSubmit>
                      <input type="hidden" name="id" value={m.id} />
                      <input type="hidden" name="active" value={m.active ? "0" : "1"} />
                      <button className="text-xs text-muted hover:text-ink">{m.active ? "Désactiver" : "Réactiver"}</button>
                    </ActionForm>
                    <ActionForm action={deleteMemoryAction} hideSubmit>
                      <input type="hidden" name="id" value={m.id} />
                      <button className="text-xs text-muted hover:text-danger">Supprimer</button>
                    </ActionForm>
                  </div>
                </li>
              ))}
            </ul>
          ) : <Empty>Rien de mémorisé. Dites par exemple : « Retiens que ma marge cible est de 35 %. »</Empty>}
        </Card>
      </div>
    </>
  );
}
