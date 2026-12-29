import { redirect } from "next/navigation";
import { requireCtx } from "@/server/auth/session";
import { can } from "@/server/permissions";
import { trustGroups } from "@/server/ai/executor";
import { listMemories } from "@/server/services/ai-memory";
import { requirePerm } from "@/server/permissions";
import { ChatPanel } from "@/components/chat-panel";
import { ActionForm } from "@/components/action-form";
import { Card, Empty, PageHeader } from "@/components/ui";
import { deleteMemoryAction } from "@/app/_actions/admin";

export const metadata = { title: "Assistant" };
const SCOPE: Record<string, string> = { site: "Chantier", owner_preference: "Préférence", company_rule: "Règle", observed_habit: "Habitude", one_off: "Ponctuel" };

export default async function AssistantPage({ searchParams }: { searchParams: Promise<{ demande?: string }> }) {
  const ctx = await requireCtx();
  if (ctx.role === "client") redirect("/portal");
  requirePerm(ctx, "ai.use");
  // Demande écrite à la fin de l'inscription : posée dans le champ, jamais envoyée toute seule.
  const { demande } = await searchParams;
  const memories = await listMemories(ctx);
  return (
    <>
      <PageHeader title="Assistant" subtitle="Le centre de commande de l'application : chaque action passe par les mêmes règles et permissions que l'interface." />
      <div className="grid gap-4 lg:grid-cols-3">
        <div className="lg:col-span-2"><ChatPanel inline draft={typeof demande === "string" ? demande.slice(0, 500) : ""} team={!can(ctx, "finance.read")} confidence={{ groups: trustGroups(ctx), trust: ctx.trust }} /></div>
        <Card title="Mémoire de l'assistant">
          {memories.length ? (
            <ul className="divide-y divide-line">
              {memories.map((m) => (
                <li key={m.id} className={`py-2 text-sm ${m.active ? "" : "opacity-50"}`}>
                  <div className="text-xs text-muted">{SCOPE[m.scope] ?? m.scope} · {m.key} · {m.userId ? "vous seul" : "partagé"}</div>
                  <div>{m.content}</div>
                  {m.editable && <div className="mt-1 flex gap-3">
                    <ActionForm action={deleteMemoryAction} hideSubmit>
                      <input type="hidden" name="id" value={m.id} />
                      <input type="hidden" name="active" value={m.active ? "0" : "1"} />
                      <button className="text-xs text-muted hover:text-ink">{m.active ? "Désactiver" : "Réactiver"}</button>
                    </ActionForm>
                    <ActionForm action={deleteMemoryAction} hideSubmit>
                      <input type="hidden" name="id" value={m.id} />
                      <button className="text-xs text-muted hover:text-danger">Supprimer</button>
                    </ActionForm>
                  </div>}
                </li>
              ))}
            </ul>
          ) : <Empty>Rien de mémorisé. Dites par exemple : « Retiens que ma marge cible est de 35 %. »</Empty>}
        </Card>
      </div>
    </>
  );
}
