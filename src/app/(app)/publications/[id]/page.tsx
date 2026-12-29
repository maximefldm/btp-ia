import { requireCtx } from "@/server/auth/session";
import { orNotFound, requirePage } from "@/server/lib/page";
import { can } from "@/server/permissions";
import { getSocialPost, sharePaths, socialSetup } from "@/server/services/social";
import { ActionForm } from "@/components/action-form";
import { EmojiText } from "@/components/emoji";
import { SocialForm } from "@/components/social-form";
import { SocialTargets } from "@/components/social-targets";
import { Card, LinkButton, PageHeader } from "@/components/ui";
import { socialPostAction } from "@/app/_actions/social";
import { dateTimeFr } from "@/lib/format";
import { NEEDS_PERSON } from "@/lib/social";

export const metadata = { title: "Publication" };
// Publier maintenant ou rédiger avec l'IA peut prendre une à deux minutes.
export const maxDuration = 120;

const Do = ({ id, what, submit }: { id: string; what: string; submit: string }) => (
  <ActionForm action={socialPostAction} submit={submit} variant={what === "delete" ? "danger" : "secondary"}>
    <input type="hidden" name="id" value={id} />
    <input type="hidden" name="do" value={what} />
  </ActionForm>
);

export default async function SocialPostPage({ params }: { params: Promise<{ id: string }> }) {
  const ctx = await requireCtx();
  requirePage(ctx, "prospects.read");
  const { id } = await params;
  const [item, setup] = await Promise.all([orNotFound(getSocialPost(ctx, id)), socialSetup(ctx)]);
  const { post, targets } = item;
  const write = can(ctx, "prospects.write");
  const has = (...s: string[]) => targets.some((t) => s.includes(t.status));
  const draft = post.status === "draft", action = targets.some((t) => NEEDS_PERSON.includes(t.status));
  const editable = write && post.status !== "done" && !has("sending", "posting", "check");
  const form = editable && <SocialForm ctx={ctx} setup={setup} item={item} />;
  return (
    <>
      <PageHeader title={draft ? "Brouillon" : action ? "Publication à terminer" : post.status === "done" ? "Publication terminée" : "Publication programmée"} subtitle={!draft && post.scheduledAt ? `Prévue le ${dateTimeFr(post.scheduledAt)}` : undefined} actions={<LinkButton href="/publications">Réseaux sociaux</LinkButton>} />
      <div className="space-y-4">
        {!draft && <SocialTargets item={item} photos={sharePaths(ctx, post.photoIds)} linked={setup.accounts} write={write} send={can(ctx, "prospects.send")} />}
        {(!editable || action) && (
          <Card title="Contenu">
            <p className="text-sm whitespace-pre-line [overflow-wrap:anywhere]"><EmojiText>{post.body || "Photos sans texte"}</EmojiText></p>
            {/* eslint-disable-next-line @next/next/no-img-element -- fichier privé servi avec contrôle d'accès */}
            {post.photoIds.length > 0 && <div className="mt-3 flex flex-wrap gap-2">{post.photoIds.map((x, i) => <img key={x} src={`/api/documents/${x}?size=thumb`} alt={`Photo ${i + 1}`} className="h-24 w-28 rounded-lg border border-line object-cover" />)}</div>}
          </Card>
        )}
        {form && (action ? <details><summary className="mb-4 cursor-pointer text-sm font-medium">Modifier ou choisir une autre date</summary>{form}</details> : form)}
        {write && (
          <div className="flex flex-wrap gap-2">
            {post.status === "scheduled" && targets.every((t) => t.status === "waiting" && !t.tries) && <Do id={post.id} what="unschedule" submit="Annuler la programmation" />}
            {!has("sending", "posting", "published", "check") && <Do id={post.id} what="delete" submit="Supprimer" />}
          </div>
        )}
      </div>
    </>
  );
}
