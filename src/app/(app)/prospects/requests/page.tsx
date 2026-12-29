import Link from "@/components/link";
import { redirect } from "next/navigation";
import { requireCtx } from "@/server/auth/session";
import { can } from "@/server/permissions";
import { aiConfigured } from "@/server/ai/providers";
import { getConnection, getEmailConnection } from "@/server/integrations/connections";
import { JOB_AD_VIEWS, jobAdCounts, jobSearch, jobSearchHints, listJobAds, startingReply, type JobAdView } from "@/server/services/job-ads";
import { ActionForm } from "@/components/action-form";
import { JobAdReply } from "@/components/job-ad-reply";
import { Badge, Card, Empty, Field, LinkButton, PageHeader, Stat, TextArea } from "@/components/ui";
import { jobAdAction, saveJobSearchAction, searchNowAction } from "@/app/_actions/job-ads";
import { dateFr, JOB_AD_SOURCE } from "@/lib/format";

export const metadata = { title: "Annonces de travaux" };

const VIEW: Record<JobAdView, string> = { new: "À traiter", answered: "Répondues", dismissed: "Écartées" };

export default async function RequestsPage({ searchParams }: { searchParams: Promise<{ view?: string }> }) {
  const ctx = await requireCtx();
  if (ctx.role === "client") redirect("/portal");
  if (!can(ctx, "prospects.read")) return <PageHeader title="Annonces de travaux" subtitle="Vous n'avez pas accès à la prospection." />;
  const sp = await searchParams;
  const view = JOB_AD_VIEWS.find((v) => v === sp.view) ?? "new";
  const [rows, n, mail, lbc, platforms, hints] = await Promise.all([listJobAds(ctx, view), jobAdCounts(ctx), getEmailConnection(ctx.companyId), getConnection(ctx.companyId, "leboncoin"), getConnection(ctx.companyId, "lead_emails"), jobSearchHints(ctx)]);
  const set = !!ctx.settings.jobSearch;
  const s = jobSearch(ctx.settings);
  const admin = can(ctx, "admin.settings");
  const write = can(ctx, "prospects.write");
  const lbcOn = !!mail && lbc?.status === "connected";
  const platOn = !!mail && platforms?.status === "connected";
  const sources = [
    { name: "Demandes reçues par email avec un contact", on: lbcOn || platOn, how: s.autoReply ? "Réponse envoyée toute seule" : "Réponse en un clic" },
    { name: "Annonces Leboncoin (alertes email)", on: lbcOn, how: "Réponse prête, à coller sur Leboncoin" },
    { name: "Plateformes de travaux (alertes email)", on: platOn, how: "Réponse prête, à coller sur la plateforme" },
    { name: "Appels d'offres publics (BOAMP)", on: set && s.tenders, how: "Lettre prête, dossier à déposer chez l'acheteur" },
  ];
  return (
    <>
      <PageHeader title="Annonces de travaux" subtitle={<><Link href="/prospects" className="underline">Prospects</Link> · des gens cherchent une entreprise comme la vôtre : BTP IA les repère et prépare la réponse.</>} actions={<LinkButton href="/prospects/channels">Canaux</LinkButton>} />
      <div className="mb-4 grid grid-cols-3 gap-3">
        <Stat label="À traiter" value={n.open} />
        <Stat label="Répondues (30 jours)" value={n.answered} />
        <Stat label="Dont auto" value={n.auto} />
      </div>
      <div className="grid gap-4 *:min-w-0 lg:grid-cols-[1fr_360px]">
        <div className="space-y-4">
          <nav aria-label="Annonces" className="flex gap-2">
            {JOB_AD_VIEWS.map((v) => <Link key={v} href={v === "new" ? "/prospects/requests" : `/prospects/requests?view=${v}`} aria-current={v === view ? "page" : undefined} className={`rounded-lg px-3 py-1.5 text-sm ${v === view ? "bg-brand text-white" : "border border-line bg-paper hover:bg-soft"}`}>{VIEW[v]}</Link>)}
          </nav>
          {rows.length === 0 && <Card><Empty>{view !== "new" ? "Rien ici pour l'instant." : set ? "Aucune annonce à traiter. La recherche continue en arrière-plan." : "Indiquez votre métier et vos départements pour lancer la recherche."}</Empty></Card>}
          {rows.map((a) => (
            <Card key={a.id}>
              <div className="flex flex-wrap items-center gap-2 text-xs text-muted">
                <Badge tone={a.replyTo ? "green" : "gray"}>{JOB_AD_SOURCE[a.source] ?? a.source}</Badge>
                {a.department && <span>Département {a.department}</span>}
                {a.publishedAt && <span>· {dateFr(a.publishedAt)}</span>}
                {a.deadlineAt && <span className="font-medium text-warn">· Réponse avant le {dateFr(a.deadlineAt)}</span>}
                {a.auto && <Badge tone="blue">Réponse automatique</Badge>}
              </div>
              <h2 className="mt-2 text-sm font-medium break-words">{a.title}</h2>
              {a.buyer && <p className="text-sm text-muted">{a.buyer}</p>}
              {a.description && <p className="mt-1 line-clamp-4 text-sm whitespace-pre-line break-words text-muted">{a.description}</p>}
              {a.matched.length > 0 && <p className="mt-1 text-xs text-muted">Reconnu : {a.matched.join(", ")}</p>}
              {a.lastError && <p className="mt-2 text-sm text-danger">{a.lastError}</p>}
              {a.status === "sending" && <p className="mt-2 text-sm text-muted">Envoi en cours…</p>}
              {a.status === "new" && write && <JobAdReply key={a.updatedAt.toISOString()} id={a.id} reply={startingReply(a, s.template)} url={a.url} canEmail={!!a.replyTo} canSend={can(ctx, "prospects.send")} ai={aiConfigured()} />}
              {a.status === "answered" && (
                <div className="mt-2 text-sm">
                  {a.reply && <p className="rounded-lg bg-soft px-3 py-2 whitespace-pre-line break-words">{a.reply}</p>}
                  <p className="mt-2 text-xs text-muted">Répondu le {dateFr(a.answeredAt!)}{a.prospectId && <> · <Link href={`/prospects/${a.prospectId}`} className="underline">Suivre le prospect</Link></>}</p>
                </div>
              )}
              {a.status === "dismissed" && write && <ActionForm action={jobAdAction} submit="Remettre dans la liste" variant="secondary"><input type="hidden" name="id" value={a.id} /><input type="hidden" name="do" value="restore" /></ActionForm>}
            </Card>
          ))}
          {set && s.tenders && <p className="text-xs text-muted">Appels d&apos;offres : source BOAMP (DILA), Licence Ouverte 2.0. L&apos;avis officiel fait foi, vérifiez-y la date et l&apos;heure limites.</p>}
        </div>
        <div className="space-y-4">
          <Card title="D'où viennent les annonces">
            <ul className="space-y-3">
              {sources.map((x) => (
                <li key={x.name} className="text-sm">
                  <span className="flex items-start justify-between gap-2"><span className="font-medium">{x.name}</span><Badge tone={x.on ? "green" : "gray"}>{x.on ? "Actif" : "Inactif"}</Badge></span>
                  <span className="text-xs text-muted">{x.how}</span>
                </li>
              ))}
            </ul>
            {(!mail || !lbcOn || !platOn) && (
              <p className="mt-3 text-xs text-muted">
                Pour Leboncoin et les plateformes : {!mail && <>{can(ctx, "admin.settings") ? <Link href="/settings/connections" className="underline">reliez votre boîte mail</Link> : "faites relier la boîte mail par la direction"}, </>}activez-les dans <Link href="/prospects/channels" className="underline">Canaux</Link>, puis créez sur le site une alerte email avec vos critères.
              </p>
            )}
            {set && s.tenders && write && <ActionForm action={searchNowAction} submit="Chercher maintenant" variant="secondary" />}
          </Card>
          {admin && (
            <Card title="Ce que vous cherchez">
              <ActionForm action={saveJobSearchAction} className="space-y-3">
                <TextArea label="Mots-clés de votre métier, séparés par des virgules" name="keywords" rows={3} required defaultValue={(set ? s.keywords : hints.keywords).join(", ")} placeholder="toiture, couverture, charpente" />
                <Field label="Départements" name="departments" defaultValue={(set ? s.departments : hints.departments).join(", ")} placeholder="69, 01, 38" />
                <label className="flex items-start gap-2 text-sm"><input type="checkbox" name="tenders" value="1" defaultChecked={s.tenders} className="mt-1" /> Chercher aussi les appels d&apos;offres publics</label>
                <TextArea label="Réponse type (votre nom et téléphone sont ajoutés)" name="template" rows={9} required defaultValue={s.template} />
                <label className="flex items-start gap-2 text-sm"><input type="checkbox" name="autoReply" value="1" defaultChecked={s.autoReply} className="mt-1" /> <span>Répondre automatiquement<span className="block text-xs text-muted">Envoie la réponse type, sans vous demander, aux personnes joignables par email dont la demande contient un de vos mots-clés. Une seule fois par personne, 30 par jour au plus.</span></span></label>
              </ActionForm>
            </Card>
          )}
        </div>
      </div>
    </>
  );
}
