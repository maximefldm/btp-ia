import { redirect } from "next/navigation";
import { requireCtx } from "@/server/auth/session";
import { can, requirePerm } from "@/server/permissions";
import { listConversations } from "@/server/ai/assistant";
import { trustGroups } from "@/server/ai/executor";
import { TalkPage } from "@/components/talk-page";
import { dateTimeFr } from "@/lib/format";

/** La conversation vit dans ce cadre, pas dans la page : changer d'adresse (?c=…) ne doit pas interrompre une réponse en cours. */
export default async function AssistantLayout({ children }: { children: React.ReactNode }) {
  const ctx = await requireCtx();
  if (ctx.role === "client") redirect("/portal");
  requirePerm(ctx, "ai.use");
  const talks = await listConversations(ctx, 40);
  return (
    <>
    <TalkPage
      name={ctx.userName.split(" ")[0]} company={ctx.companyName} team={!can(ctx, "finance.read")}
      talks={talks.map((t) => ({ id: t.id, title: t.title ?? "Conversation", when: dateTimeFr(t.updatedAt) }))}
      confidence={{ groups: trustGroups(ctx), trust: ctx.trust }}
    />
    {children}
    </>
  );
}
