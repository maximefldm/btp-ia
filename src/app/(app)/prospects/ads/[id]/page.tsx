import Link from "@/components/link";
import { notFound, redirect } from "next/navigation";
import { requireCtx } from "@/server/auth/session";
import { can } from "@/server/permissions";
import { adPhotos, getAd, isManual, type AdChannel } from "@/server/services/ads";
import { getConnection } from "@/server/integrations/connections";
import { leadPageUrl } from "@/server/services/leads";
import { AppError } from "@/server/lib/errors";
import { ActionForm } from "@/components/action-form";
import { AdFields } from "@/components/ad-fields";
import { CopyButton } from "@/components/copy-button";
import { Badge, Card, Field, LinkButton, PageHeader, Stat } from "@/components/ui";
import { deleteAdAction, launchAdAction, pauseAdAction, publishedAdAction, saveAdAction } from "@/app/_actions/ads";
import { AD_CHANNEL, AD_STATUS, dateFr, dateTimeFr, euros } from "@/lib/format";

export const metadata = { title: "Publicité" };
// La mise en ligne enchaîne plusieurs appels chez Meta ou Google.
export const maxDuration = 120;

export default async function AdPage({ params }: { params: Promise<{ id: string }> }) {
  const ctx = await requireCtx();
  if (ctx.role === "client") redirect("/portal");
  const { id } = await params;
  const a = await getAd(ctx, id).catch((e) => {
    if (e instanceof AppError) notFound();
    throw e;
  });
  const manual = isManual(a.channel);
  const draft = a.status === "draft";
  const edit = draft && can(ctx, "prospects.write");
  const conn = manual ? null : await getConnection(ctx.companyId, a.channel === "meta" ? "meta_ads" : "google_ads");
  const linked = conn?.status === "connected";
  const text = a.channel === "facebook_group" ? `${a.headline}\n\n${a.body}\n\nDemande de devis : ${leadPageUrl(ctx.companyId, { source: "facebook_group", adId: a.id })}` : a.body;
  return (
    <>
      <PageHeader title={a.name} subtitle={<><Link href="/prospects/ads" className="underline">Publicités</Link> · {AD_CHANNEL[a.channel]} · <Badge tone={AD_STATUS[a.status]?.tone}>{AD_STATUS[a.status]?.label}</Badge></>} />
      {a.lastError && <p role="alert" className="mb-4 rounded-lg border border-danger-line bg-danger-soft px-3 py-2 text-sm text-danger">{a.lastError}</p>}
      {!draft && (
        <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
          <Stat label="Demandes reçues" value={a.leads} hint={`${a.won} devenue(s) client`} />
          {!manual && <Stat label="Dépensé" value={euros(a.stats.spendCents ?? 0)} hint={`sur ${euros(a.budgetCents)}`} />}
          {!manual && <Stat label="Coût par demande" value={a.leads ? euros(Math.round((a.stats.spendCents ?? 0) / a.leads)) : "—"} />}
          {!manual && <Stat label="Clics" value={a.stats.clicks ?? 0} hint={`${(a.stats.impressions ?? 0).toLocaleString("fr-FR")} affichages`} />}
        </div>
      )}
      <div className="grid gap-4 lg:grid-cols-[1fr_380px]">
        <Card title={edit ? "Contenu" : "Contenu diffusé"}>
          {edit ? (
            <ActionForm action={saveAdAction}>
              <input type="hidden" name="id" value={a.id} />
              <AdFields channel={a.channel as AdChannel} a={a} photos={a.channel === "meta" ? await adPhotos(ctx, a.photoIds) : []} />
            </ActionForm>
          ) : (
            <div className="space-y-3 text-sm">
              {a.photoIds.length > 0 && (
                <div className="flex gap-2">
                  {a.photoIds.map((p, i) => (
                    // eslint-disable-next-line @next/next/no-img-element -- fichier privé servi avec contrôle d'accès
                    <img key={p} src={`/api/documents/${p}?size=thumb`} alt={a.photoIds.length > 1 ? (i ? "Après" : "Avant") : "Photo"} className="h-40 w-40 rounded-lg object-cover" />
                  ))}
                </div>
              )}
              <p className="whitespace-pre-wrap font-medium">{a.headline}</p>
              <p className="whitespace-pre-wrap">{a.body}</p>
              {a.keywords.length > 0 && <p className="text-muted">Recherches : {a.keywords.join(", ")}</p>}
              {!manual && <p className="text-muted">{a.city}, {a.radiusKm} km autour · {a.days} jours</p>}
            </div>
          )}
        </Card>
        <div className="space-y-4">
          {manual && (
            <Card title={draft ? "Déposer l'annonce" : "Annonce"}>
              <div className="space-y-3 text-sm">
                {a.channel === "leboncoin" && <div className="flex items-center justify-between gap-2"><span>1. Le titre</span><CopyButton text={a.headline} /></div>}
                <div className="flex items-center justify-between gap-2"><span>{a.channel === "leboncoin" ? "2. Le texte" : "1. Le message et votre lien"}</span><CopyButton text={text} /></div>
                <div className="flex items-center justify-between gap-2">
                  <span>{a.channel === "leboncoin" ? "3. Le dépôt" : "2. Le groupe"}</span>
                  <a className="press rounded-lg border border-line px-3 py-1.5" target="_blank" rel="noreferrer" href={a.channel === "leboncoin" ? "https://www.leboncoin.fr/deposer-une-annonce" : "https://www.facebook.com/groups/feed/"}>Ouvrir {a.channel === "leboncoin" ? "Leboncoin" : "Facebook"}</a>
                </div>
                {a.publishedUrl && <a href={a.publishedUrl} target="_blank" rel="noreferrer" className="block truncate underline">{a.publishedUrl}</a>}
              </div>
              {edit && (
                <ActionForm action={publishedAdAction} submit="C'est en ligne" className="mt-4 border-t border-line pt-4">
                  <input type="hidden" name="id" value={a.id} />
                  <Field label="Adresse de l'annonce (facultatif)" name="url" type="url" placeholder="https://" />
                </ActionForm>
              )}
            </Card>
          )}
          {!manual && draft && (
            <Card title="Mise en ligne">
              {!linked ? (
                <div className="space-y-3 text-sm">
                  <p className="text-muted">Reliez d&apos;abord votre compte {a.channel === "meta" ? "Facebook / Instagram" : "Google Ads"}.</p>
                  <LinkButton href="/prospects/channels">Relier le compte</LinkButton>
                </div>
              ) : can(ctx, "prospects.send") ? (
                <ActionForm action={launchAdAction} submit="Mettre en ligne">
                  <input type="hidden" name="id" value={a.id} />
                  <dl className="grid grid-cols-2 gap-y-1 text-sm">
                    <dt className="text-muted">Compte</dt><dd>{conn.label}</dd>
                    <dt className="text-muted">Zone</dt><dd>{a.city}, {a.radiusKm} km</dd>
                    <dt className="text-muted">Durée</dt><dd>{a.days} jours{a.channel === "google" ? ", dès demain" : ""}</dd>
                    <dt className="text-muted">Budget total</dt><dd className="font-semibold">{euros(a.budgetCents)}</dd>
                  </dl>
                  <label className="mt-3 flex items-start gap-2 text-sm">
                    <input type="checkbox" name="confirm" value="1" required className="mt-1" />
                    <span>J&apos;accepte de dépenser jusqu&apos;à {euros(a.budgetCents)}, facturés par {a.channel === "meta" ? "Meta" : "Google"} sur mon compte publicitaire.</span>
                  </label>
                  <p className="mt-2 text-xs text-muted">Enregistrez vos modifications avant. {a.channel === "meta" ? "Meta" : "Google"} vérifie la publicité avant de la diffuser.{a.channel === "google" ? " Les recherches d'emploi, de formation et de stage sont exclues." : ""}</p>
                </ActionForm>
              ) : (
                <p className="text-sm text-muted">Une personne autorisée à valider les campagnes doit la mettre en ligne.</p>
              )}
            </Card>
          )}
          {["active", "paused", "error"].includes(a.status) && can(ctx, "prospects.send") && (
            <Card title="Diffusion">
              <p className="text-sm text-muted">{a.launchedAt ? `En ligne depuis le ${dateFr(a.launchedAt)}` : ""}{a.endsAt ? `, fin le ${dateFr(a.endsAt)}` : ""}.{a.statsAt ? ` Chiffres du ${dateTimeFr(a.statsAt)}.` : ""}</p>
              <ActionForm action={pauseAdAction} submit={a.status === "paused" ? "Reprendre" : "Mettre en pause"} variant={a.status === "paused" ? "primary" : "danger"}>
                <input type="hidden" name="id" value={a.id} />
                <input type="hidden" name="on" value={a.status === "paused" ? "1" : "0"} />
              </ActionForm>
              {manual && <p className="mt-2 text-xs text-muted">Pour retirer l&apos;annonce elle-même, supprimez-la aussi sur {a.channel === "leboncoin" ? "Leboncoin" : "Facebook"}.</p>}
            </Card>
          )}
          {edit && (
            <Card title="Supprimer">
              <ActionForm action={deleteAdAction} submit="Supprimer le brouillon" variant="danger">
                <input type="hidden" name="id" value={a.id} />
              </ActionForm>
            </Card>
          )}
        </div>
      </div>
    </>
  );
}
