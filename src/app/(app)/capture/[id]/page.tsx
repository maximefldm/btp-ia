import Link from "@/components/link";
import { notFound } from "next/navigation";
import { requireCtx } from "@/server/auth/session";
import { can } from "@/server/permissions";
import { orNotFound } from "@/server/lib/page";
import { aiConfigured } from "@/server/ai/providers";
import { canCapture, getCapture } from "@/server/services/captures";
import { ActionForm } from "@/components/action-form";
import { AssistantActions } from "@/components/assistant-actions";
import { LiveRefresh } from "@/components/live-refresh";
import { ReadAloud } from "@/components/read-aloud";
import { Badge, Card, Empty, LinkButton, PageHeader, TextArea } from "@/components/ui";
import { captureReportAction, deleteCaptureAction, editCaptureAction, understandAction } from "@/app/_actions/capture";
import { CAPTURE_STATUS, POINT_TYPES } from "@/lib/capture";
import { CONFIDENCE } from "@/lib/quality";
import { dateTimeFr } from "@/lib/format";

export const maxDuration = 300;
export const metadata = { title: "Fiche de terrain" };

export default async function CaptureDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const ctx = await requireCtx();
  if (!canCapture(ctx)) notFound();
  const { id } = await params;
  const c = await orNotFound(getCapture(ctx, id));
  const ai = aiConfigured() && can(ctx, "ai.use");
  const missing = c.expected - c.files.length;
  const hidden = <input type="hidden" name="id" value={id} />;
  // Juste envoyée ou en cours d'analyse : la page se met à jour toute seule.
  const fresh = c.status === "running" || (ai && c.status === "saved" && new Date().getTime() - c.createdAt.getTime() < 10 * 60_000);
  return (
    <>
      {fresh && <LiveRefresh seconds={4} />}
      <PageHeader title={c.kind === "meeting" ? "Réunion de chantier" : "Fiche de terrain"} subtitle={[c.siteName, c.zoneName, dateTimeFr(c.createdAt), c.author].filter(Boolean).join(" · ")}
        actions={<><LinkButton href={`/sites/${c.siteId}/jumeau${c.zoneId ? `?zone=${c.zoneId}` : ""}`}>Voir dans le jumeau</LinkButton><LinkButton href="/capture" variant="primary">Nouvelle fiche</LinkButton></>} />
      <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_380px]">
        <div className="min-w-0 space-y-4">
          <Card title="Ce que l'IA a compris" actions={<Badge tone={CAPTURE_STATUS[c.status].tone}>{CAPTURE_STATUS[c.status].label}</Badge>}>
            {missing > 0 && <p className="mb-3 text-sm font-medium text-warn">{missing} fichier{missing > 1 ? "s" : ""} encore sur le téléphone ou refusé{missing > 1 ? "s" : ""}.</p>}
            {c.status === "done" ? (
              <>
                <p className="text-base font-medium">{c.summary}</p>
                <ReadAloud text={[c.summary, c.points.filter((p) => p.type === "problem" || p.type === "todo").map((p) => p.text).join(". "), c.unsure].filter(Boolean).join(". ")} />
                {c.points.length > 0 && <ul className="mt-3 divide-y divide-line">{c.points.map((p, i) => { const f = c.files.find((x) => x.id === p.documentId); return (
                  <li key={i} className="py-2.5 text-sm">
                    <div className="flex flex-wrap items-center gap-2"><Badge tone={POINT_TYPES[p.type].tone}>{POINT_TYPES[p.type].label}</Badge>{p.confidence !== "high" && <Badge>{CONFIDENCE[p.confidence].label}</Badge>}</div>
                    <p className="mt-1 font-medium">{p.text}</p>
                    {p.quote && <p className="text-ink-2">« {p.quote} »</p>}
                    {f && <Link href={`/documents/${f.id}`} className="text-accent hover:underline">{f.name}</Link>}
                  </li>); })}</ul>}
                {c.unsure && <p className="mt-3 rounded-lg border border-warn-line bg-warn-soft p-3 text-sm"><b className="font-semibold">À vérifier : </b>{c.unsure}</p>}
              </>
            ) : c.status === "running" ? <p role="status" className="text-sm">Analyse en cours. Cette page se met à jour toute seule.</p>
              : <Empty>{c.error ?? (ai ? "Pas encore analysée." : "L'IA n'est pas encore activée. La fiche est gardée.")}</Empty>}
            {ai && c.own && c.status !== "running" && <ActionForm action={understandAction} offline={{ form: "capture_understand", label: `Analyse : ${c.siteName}`, later: true }} submit={c.status === "done" ? "Refaire l'analyse" : "Analyser"} variant={c.status === "done" ? "secondary" : "primary"}>{hidden}</ActionForm>}
          </Card>
          <Card title="Texte">
            {can(ctx, "documents.write") && c.status !== "running" ? (
              <ActionForm key={c.updatedAt.toISOString()} action={editCaptureAction} submit="Corriger le texte" variant="secondary">{hidden}<TextArea label="Dit ou écrit" name="text" rows={c.kind === "meeting" ? 16 : 6} defaultValue={c.text ?? ""} /></ActionForm>
            ) : <p className="whitespace-pre-wrap text-sm">{c.text ?? "Aucun texte."}</p>}
            {c.kind === "meeting" && <p className="mt-2 text-[13px] text-ink-2">Participants prévenus. Le son n&apos;a pas été conservé.</p>}
          </Card>
        </div>
        <div className="space-y-4">
          {c.actions.length > 0 && <Card title="Actions préparées" count={c.actions.length}>
            <p className="text-sm">{c.own ? "Rien n'est modifié sans votre OK." : `${c.author} doit les valider.`}</p>
            <AssistantActions actions={c.actions.map((a) => (a.error ? { ...a, summary: `${a.summary ?? "Action"} : ${a.error}` } : a))} conversationId="" />
          </Card>}
          {c.files.length > 0 && <Card title="Photos et documents" count={c.files.length}>
            <ul className="grid grid-cols-3 gap-2">{c.files.map((f) => <li key={f.id}><Link href={`/documents/${f.id}`} title={f.name}>
              {/* eslint-disable-next-line @next/next/no-img-element -- fichier privé servi par l'API */}
              {f.kind === "video" || f.mimeType.startsWith("image/") ? <img src={`/api/documents/${f.id}?size=thumb`} alt={f.name} loading="lazy" className="aspect-square w-full rounded-lg border border-line object-cover" /> : <span className="flex aspect-square items-center overflow-hidden rounded-lg border border-line bg-soft p-2 text-xs [overflow-wrap:anywhere]">{f.name}</span>}
            </Link></li>)}</ul>
          </Card>}
          {c.status === "done" && <Card title="Compte rendu">
            {c.reportId ? <Link href={`/documents/${c.reportId}`} className="text-sm font-medium text-accent hover:underline">Ouvrir le compte rendu</Link> : <><p className="text-sm">Un PDF à relire, rangé dans les documents du chantier.</p><ActionForm action={captureReportAction} submit="Créer le compte rendu" variant="secondary">{hidden}</ActionForm></>}
          </Card>}
          <Card title="Supprimer la fiche">
            <p className="text-sm">Le texte et l&apos;analyse sont effacés. Les photos et documents restent dans le chantier.</p>
            <ActionForm action={deleteCaptureAction} submit="Supprimer" variant="danger">{hidden}</ActionForm>
          </Card>
        </div>
      </div>
    </>
  );
}
