import { Star } from "lucide-react";
import Link from "@/components/link";
import { requireCtx } from "@/server/auth/session";
import { requirePage } from "@/server/lib/page";
import { can } from "@/server/permissions";
import { aiConfigured } from "@/server/ai/providers";
import { listReviews, reviewCounts, reviewSetup, reviewSignature, type Review } from "@/server/services/reviews";
import { PAGE_SIZE } from "@/server/services/_base";
import { ActionForm } from "@/components/action-form";
import { CopyButton } from "@/components/copy-button";
import { EmojiText } from "@/components/emoji";
import { ConnectLink, Pending } from "@/components/provider-link";
import { ReviewReply } from "@/components/review-reply";
import { ReviewSettings } from "@/components/review-settings";
import { Avatar, Badge, Card, Empty, PageHeader, Pager } from "@/components/ui";
import { disconnectAction } from "@/app/_actions/connections";
import { reviewAction, syncReviewsAction } from "@/app/_actions/reviews";
import { dateFr, dateTimeFr } from "@/lib/format";
import { REVIEW_VIEWS, starsText, starterReply, type ReviewView } from "@/lib/reviews";

export const metadata = { title: "Avis Google" };

const VIEW: Record<ReviewView, string> = { new: "À traiter", answered: "Répondus", dismissed: "Sans réponse" };
const EMPTY: Record<ReviewView, string> = { new: "Tous vos avis ont reçu une réponse.", answered: "Aucune réponse publiée pour l'instant.", dismissed: "Aucun avis classé sans réponse." };

function Stars({ n, size = 16 }: { n: number; size?: number }) {
  return (
    <span role="img" aria-label={`${starsText(n)} sur 5`} className="inline-flex gap-0.5">
      {[1, 2, 3, 4, 5].map((i) => <Star key={i} size={size} strokeWidth={1.6} aria-hidden className={i <= n ? "fill-warn-mark text-warn-mark" : "text-line-2"} />)}
    </span>
  );
}

const SmallAction = ({ id, what, label, danger }: { id: string; what: string; label: string; danger?: boolean }) => (
  <ActionForm action={reviewAction} submit={label} variant={danger ? "danger" : "secondary"}>
    <input type="hidden" name="id" value={id} />
    <input type="hidden" name="do" value={what} />
  </ActionForm>
);

function ReviewCard({ r, place, signature, write, send, ai }: { r: Review; place: string | null; signature: string; write: boolean; send: boolean; ai: boolean }) {
  const live = !!r.reply && r.replyState !== "rejected";
  return (
    <Card>
      <div className="flex items-start gap-3">
        <Avatar name={r.author ?? "Anonyme"} size={38} />
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
            <h2 className="min-w-0 text-sm font-semibold break-words">{r.author ?? "Avis anonyme"}</h2>
            <Stars n={r.rating} />
          </div>
          <p className="text-xs text-muted">{[dateFr(r.postedAt), place].filter(Boolean).join(" · ")}</p>
        </div>
      </div>
      {r.comment ? <p className="mt-3 text-sm whitespace-pre-line break-words"><EmojiText>{r.comment}</EmojiText></p> : <p className="mt-3 text-sm text-muted">Note laissée sans commentaire.</p>}
      {r.edited && <p className="mt-3 rounded-lg bg-warn-soft px-3 py-2 text-sm text-warn">L&apos;auteur a modifié son avis après votre réponse.</p>}
      {r.reply && (
        <div className="mt-3 rounded-lg bg-soft px-3.5 py-3 text-sm">
          <div className="mb-1 flex flex-wrap items-center gap-2 text-xs text-muted">
            <span className="font-semibold text-ink">Votre réponse</span>
            {r.replyAt && <span>{dateFr(r.replyAt)}</span>}
            {r.auto && <Badge tone="blue">Publiée par l&apos;IA</Badge>}
            {r.replyState === "pending" && <Badge tone="amber">En vérification chez Google</Badge>}
            {r.replyState === "rejected" && <Badge tone="red">Refusée par Google</Badge>}
          </div>
          <p className="whitespace-pre-line break-words"><EmojiText>{r.reply}</EmojiText></p>
        </div>
      )}
      {r.lastError && <p className="mt-3 text-sm text-danger">{r.lastError}</p>}
      {r.status === "new" && r.attention && <p className="mt-3 rounded-lg bg-warn-soft px-3 py-2 text-sm text-warn">À relire avant de publier : {r.attention}</p>}
      {r.status === "sending" && <p className="mt-3 text-sm text-muted">Publication en cours…</p>}
      {r.status === "new" && write && <ReviewReply key={r.draft ?? "start"} id={r.id} text={r.draft ?? r.reply ?? starterReply(r.rating, signature)} published={live} canSend={send} ai={ai} />}
      {r.status === "answered" && send && (
        <details className="mt-3 text-sm">
          <summary className="cursor-pointer text-muted">Modifier ou supprimer</summary>
          <ReviewReply key={r.draft ?? r.reply} id={r.id} text={r.draft ?? r.reply ?? ""} published canSend ai={ai} />
          <SmallAction id={r.id} what="delete" label="Supprimer ma réponse de Google" danger />
        </details>
      )}
      {r.status === "dismissed" && write && <SmallAction id={r.id} what="restore" label="Remettre à traiter" />}
      {r.url && <p className="mt-3 text-xs"><a href={r.url} target="_blank" rel="noreferrer" className="text-muted underline">Voir sur Google</a></p>}
    </Card>
  );
}

export default async function ReviewsPage({ searchParams }: { searchParams: Promise<{ view?: string; page?: string; ok?: string; error?: string }> }) {
  const ctx = await requireCtx();
  requirePage(ctx, "prospects.read");
  const sp = await searchParams;
  const admin = can(ctx, "admin.settings");
  const setup = await reviewSetup(ctx);
  const notice = (
    <>
      {sp.ok && <p className="mb-4 rounded-lg border border-ok-line bg-ok-soft px-3 py-2 text-sm text-ok">Fiche Google reliée.</p>}
      {sp.error && <p className="mb-4 rounded-lg border border-danger-line bg-danger-soft px-3 py-2 text-sm text-danger">{sp.error}</p>}
    </>
  );
  if (!setup)
    return (
      <>
        <PageHeader title="Avis Google" subtitle="Les avis de votre fiche Google Maps, et vos réponses, au même endroit." />
        {notice}
        <Card title="Relier votre fiche Google">
          <ul className="mb-4 list-disc space-y-1.5 pl-5 text-sm">
            <li>Chaque nouvel avis arrive ici, avec une notification.</li>
            <li>L&apos;IA prépare la réponse avec votre signature et vos consignes.</li>
            <li>Vous choisissez ce qui part seul : rien, les bons avis, ou tout.</li>
          </ul>
          {admin ? (
            <>
              <ConnectLink p="google_business" brand="google" label="Relier ma fiche Google" />
              <p className="mt-2 text-xs text-muted">Choisissez le compte Google propriétaire ou gestionnaire de la fiche.</p>
              <Pending p="google_business" />
            </>
          ) : <p className="text-sm text-muted">Demandez à la direction de relier la fiche de l&apos;entreprise.</p>}
        </Card>
      </>
    );

  const view = REVIEW_VIEWS.find((v) => v === sp.view) ?? "new";
  const page = Math.max(1, Number(sp.page) || 1);
  const [found, n] = await Promise.all([listReviews(ctx, view, page), reviewCounts(ctx)]);
  const cfg = setup.config;
  const followed = cfg.locations.filter((l) => cfg.selected.includes(l.name));
  const ai = aiConfigured();
  const write = can(ctx, "prospects.write");
  const signature = reviewSignature(cfg, ctx.companyName);
  return (
    <>
      <PageHeader title="Avis Google" subtitle={cfg.auto === "off" ? "Vous relisez chaque réponse avant publication." : cfg.auto === "good" ? "L'IA répond seule aux avis de 4 et 5 étoiles, vous validez les autres." : "L'IA répond seule à tous les avis, sauf les sujets délicats."} />
      {notice}
      {setup.status !== "connected" && (
        <div className="mb-4 rounded-lg border border-danger-line bg-danger-soft px-3 py-3 text-sm">
          <p className="mb-2 text-danger">Google ne nous laisse plus accéder à votre fiche : aucun avis n&apos;arrive et rien n&apos;est publié.</p>
          {admin && <ConnectLink p="google_business" brand="google" label="Relier à nouveau" />}
        </div>
      )}
      <div className="grid gap-4 *:min-w-0 lg:grid-cols-[1fr_360px]">
        <div className="space-y-4">
          <nav aria-label="Avis" className="flex flex-wrap gap-2">
            {REVIEW_VIEWS.map((v) => <Link key={v} href={v === "new" ? "/avis" : `/avis?view=${v}`} aria-current={v === view ? "page" : undefined} className={`rounded-lg px-3 py-1.5 text-sm ${v === view ? "bg-brand text-white" : "border border-line bg-paper hover:bg-soft"}`}>{VIEW[v]} ({n[v]})</Link>)}
          </nav>
          {!found.length && <Card><Empty>{!followed.length ? "Choisissez la fiche à suivre dans les réglages." : !setup.lastSyncAt ? "Première relève en cours." : EMPTY[view]}</Empty></Card>}
          {found.slice(0, PAGE_SIZE).map((r) => <ReviewCard key={r.id} r={r} place={followed.length > 1 ? (followed.find((l) => l.name === r.location)?.title ?? null) : null} signature={signature} write={write} send={can(ctx, "prospects.send")} ai={ai} />)}
          <Pager path="/avis" params={{ view: view === "new" ? undefined : view }} page={page} more={found.length > PAGE_SIZE} />
        </div>
        <div className="space-y-4">
          <Card title={followed.length > 1 ? "Vos fiches Google" : "Votre fiche Google"}>
            <ul className="space-y-4">
              {followed.map((l) => {
                const s = cfg.stats?.[l.name];
                return (
                  <li key={l.name} className="text-sm">
                    <p className="font-medium">{l.title}</p>
                    {l.address && <p className="text-xs text-muted">{l.address}</p>}
                    {s && s.total > 0 && s.average != null && <p className="mt-1.5 flex flex-wrap items-center gap-2"><span className="text-2xl font-semibold tabular-nums">{s.average.toLocaleString("fr-FR", { maximumFractionDigits: 1 })}</span><Stars n={Math.round(s.average)} /><span className="text-xs text-muted">{s.total} avis sur Google</span></p>}
                    {!l.verified && <p className="mt-1.5 text-xs text-warn">Fiche pas encore validée par Google : impossible de répondre pour l&apos;instant.</p>}
                    <div className="mt-2 flex flex-wrap items-center gap-2">
                      {l.reviewUrl && <CopyButton text={l.reviewUrl} label="Copier le lien pour demander un avis" />}
                      {l.mapsUrl && <a href={l.mapsUrl} target="_blank" rel="noreferrer" className="text-xs text-muted underline">Ouvrir dans Google Maps</a>}
                    </div>
                  </li>
                );
              })}
            </ul>
            <p className="mt-3 text-xs text-muted">Dernière relève : {setup.lastSyncAt ? dateTimeFr(setup.lastSyncAt) : "pas encore"}. Ensuite, toutes les 15 minutes environ.</p>
            {setup.lastError && <p className="mt-1 text-xs text-danger">{setup.lastError}</p>}
            {write && followed.length > 0 && setup.status === "connected" && <ActionForm action={syncReviewsAction} submit="Relever maintenant" variant="secondary" />}
          </Card>
          {admin && (
            <Card title="Réglages">
              <ReviewSettings key={JSON.stringify([cfg.selected, cfg.auto, cfg.consent, cfg.signature, cfg.guidance])} locations={cfg.locations} selected={cfg.selected} auto={cfg.auto} accepted={cfg.consent ?? null} signature={signature} guidance={cfg.guidance ?? ""} ai={ai} />
              {cfg.auto !== "off" && cfg.consent && <p className="mt-3 text-xs text-muted">Accord donné le {dateTimeFr(cfg.consent.at)}.</p>}
            </Card>
          )}
          {admin && (
            <details className="text-sm text-muted">
              <summary className="cursor-pointer">Débrancher la fiche</summary>
              <p className="mt-2">Effet immédiat : BTP IA perd l&apos;accès et efface les avis copiés ici. Les réponses déjà publiées restent sur Google.</p>
              <ActionForm action={disconnectAction} submit="Débrancher" variant="danger"><input type="hidden" name="provider" value="google_business" /></ActionForm>
            </details>
          )}
        </div>
      </div>
    </>
  );
}
