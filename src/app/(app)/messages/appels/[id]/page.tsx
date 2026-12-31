import { notFound } from "next/navigation";
import { requireCtx } from "@/server/auth/session";
import { orNotFound } from "@/server/lib/page";
import { can } from "@/server/permissions";
import { aiConfigured } from "@/server/ai/providers";
import { canCall, ownCall } from "@/server/services/calls";
import { getCallNote } from "@/server/services/call-notes";
import { ActionForm } from "@/components/action-form";
import { LiveRefresh } from "@/components/live-refresh";
import { NoteActions, NotePoints } from "@/components/note-brief";
import { ReadAloud } from "@/components/read-aloud";
import { Card, Empty, LinkButton, PageHeader } from "@/components/ui";
import { deleteCallNoteAction, retryCallNoteAction } from "@/app/_actions/call-notes";
import { duration, retentionDays } from "@/lib/privacy";
import { callLength } from "@/lib/calls";
import { dateTimeFr } from "@/lib/format";

export const maxDuration = 180;
export const metadata = { title: "Brief d'appel" };

export default async function CallNotePage({ params }: { params: Promise<{ id: string }> }) {
  const ctx = await requireCtx();
  if (!canCall(ctx)) notFound();
  const { id } = await params;
  const n = await getCallNote(ctx, id).catch(() => null);
  // Ouverte juste après avoir raccroché : le texte n'est pas encore rangé.
  if (!n) {
    await orNotFound(ownCall(ctx, id));
    return <><LiveRefresh seconds={3} /><PageHeader title="Brief d'appel" /><Card title="Brief"><p role="status" className="text-sm">Le brief se prépare. Cette page se met à jour toute seule. Si l&apos;appel n&apos;a pas été écrit, il n&apos;y a rien à lire ici.</p></Card></>;
  }
  const hidden = <input type="hidden" name="id" value={id} />, wait = n.status === "briefing";
  const todo = n.points.filter((p) => p.type === "decision" || p.type === "todo").map((p) => `${p.who ? `${p.who} : ` : ""}${p.text}`);
  return (
    <>
      {wait && <LiveRefresh seconds={4} />}
      <PageHeader title={`Appel avec ${n.other}`} subtitle={[dateTimeFr(n.at), n.seconds !== null && callLength(n.seconds), n.video && "vidéo"].filter(Boolean).join(" · ")} actions={<LinkButton href="/messages/appels">Tous les appels</LinkButton>} />
      <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_380px]">
        <div className="min-w-0 space-y-4">
          <Card title="Brief">
            {n.status === "done" ? (
              <>
                <p className="text-base font-medium">{n.summary}</p>
                <ReadAloud text={[n.summary, ...todo].filter(Boolean).join(". ")} />
                <NotePoints points={n.points} unsure={n.unsure} />
                <p className="mt-3 text-[13px] text-ink-2">Écrit par l&apos;IA à partir de l&apos;appel. Elle peut se tromper : le texte complet est en dessous.</p>
              </>
            ) : wait ? <p role="status" className="text-sm">L&apos;IA relit l&apos;appel. Cette page se met à jour toute seule.</p>
              : <Empty>{n.error ?? "L'IA n'est pas encore activée. Le texte de l'appel est gardé."}</Empty>}
            {!wait && n.status !== "done" && n.lines.length > 0 && aiConfigured() && can(ctx, "ai.use") && <ActionForm action={retryCallNoteAction} submit="Faire le brief" variant="primary">{hidden}</ActionForm>}
          </Card>
          {n.actions.length > 0 && <Card title="Vos actions" count={n.actions.length}>
            <p className="text-sm">Rien ne part et rien ne change sans votre appui. {n.other} ne voit pas cette liste.</p>
            <NoteActions actions={n.actions} />
          </Card>}
          <Card title="Texte de l'appel">
            {n.lines.length ? <ol className="space-y-2.5 text-sm">{n.lines.map((l, i) => <li key={i} className="flex gap-3"><span className="w-10 shrink-0 tabular-nums text-ink-2">{callLength(l.at)}</span><p className="min-w-0"><span className="font-semibold">{l.mine ? "Vous" : l.who} :</span> {l.text}</p></li>)}</ol>
              : <Empty>Le texte a été effacé, sa durée de conservation est passée. Le brief reste.</Empty>}
          </Card>
        </div>
        <div className="space-y-4">
          <Card title="Qui peut lire">
            <p className="text-sm">Vous et {n.other} seulement. Vous avez accepté tous les deux que l&apos;appel soit écrit, et le son n&apos;a pas été gardé. Le texte s&apos;efface seul au bout de {duration(retentionDays(ctx.settings, "calls"))}, le brief au bout d&apos;un an.</p>
          </Card>
          <Card title="Effacer">
            <p className="text-sm">Le texte, le brief et les actions pas encore validées disparaissent pour vous deux, sans retour possible.</p>
            <ActionForm action={deleteCallNoteAction} submit="Effacer pour nous deux" variant="danger">{hidden}</ActionForm>
          </Card>
        </div>
      </div>
    </>
  );
}
