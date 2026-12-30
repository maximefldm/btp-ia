import { Badge, Field } from "@/components/ui";
import { ActionForm } from "@/components/action-form";
import { BrandIcon } from "@/components/brand-icons";
import { SocialShare } from "@/components/social-share";
import { socialTargetAction } from "@/app/_actions/social";
import { dateTimeFr } from "@/lib/format";
import { NEEDS_PERSON, NETWORK_LABEL, NETWORK_SITE, type TargetStatus } from "@/lib/social";
import type { SocialItem, SocialTarget } from "@/server/services/social";

const TONE: Record<TargetStatus, "gray" | "green" | "amber" | "red" | "blue"> = { waiting: "blue", sending: "blue", posting: "blue", published: "green", todo: "amber", failed: "red", check: "amber", skipped: "gray" };
const label = (t: SocialTarget, draft: boolean) => {
  if (draft) return NETWORK_LABEL[t.network];
  const s = { waiting: t.retryAt ? "nouvel essai" : t.auto ? "part tout seul" : "rappel", sending: "envoi en cours", posting: "envoi en cours", published: "en ligne", todo: "à publier", failed: "pas parti", check: "à vérifier", skipped: "laissé" }[t.status];
  return `${NETWORK_LABEL[t.network]} : ${s}`;
};

export const TargetBadge = ({ t, draft = false }: { t: SocialTarget; draft?: boolean }) => <Badge tone={draft ? "gray" : TONE[t.status]}>{label(t, draft)}</Badge>;

const Do = ({ id, what, submit, variant }: { id: string; what: string; submit: string; variant?: "primary" | "secondary" }) => (
  <ActionForm action={socialTargetAction} submit={submit} variant={variant ?? "secondary"}>
    <input type="hidden" name="id" value={id} />
    <input type="hidden" name="do" value={what} />
  </ActionForm>
);

/** Où en est chaque réseau, et ce qu'il reste à faire à la main. */
export function SocialTargets({ item, photos, linked, write, send }: { item: SocialItem; photos: string[]; linked: Record<string, unknown>; write: boolean; send: boolean }) {
  return (
    <ul className="space-y-4">
      {item.targets.map((t) => {
        const name = NETWORK_LABEL[t.network], todo = NEEDS_PERSON.includes(t.status);
        return (
          <li key={t.id} className="card p-4">
            <div className="flex flex-wrap items-center gap-3">
              <BrandIcon brand={t.network} size={32} />
              <div className="min-w-0 flex-1"><p className="text-sm font-semibold">{name}</p><p className="truncate text-xs text-muted">{[t.accountName, t.publishedAt && `en ligne le ${dateTimeFr(t.publishedAt)}`].filter(Boolean).join(" · ") || (linked[t.network] ? "Compte relié depuis" : "Compte pas encore relié")}</p></div>
              <TargetBadge t={t} />
              {t.url && <a href={t.url} target="_blank" rel="noreferrer" className="text-sm underline">Voir la publication</a>}
            </div>
            {t.lastError && <p className="mt-3 rounded-lg bg-warn-soft px-3 py-2 text-sm text-warn">{t.lastError}</p>}
            {todo && write && (
              <div className="mt-4 space-y-4">
                {t.status !== "check" && <SocialShare text={t.body ?? item.post.body} photos={photos} site={NETWORK_SITE[t.network]} name={name} />}
                {t.status === "check" && <a href={NETWORK_SITE[t.network]} target="_blank" rel="noreferrer" className="text-sm underline">Ouvrir {name} pour vérifier</a>}
                <ActionForm action={socialTargetAction} submit="C'est publié" className="flex flex-wrap items-end gap-3">
                  <input type="hidden" name="id" value={t.id} />
                  <input type="hidden" name="do" value="published" />
                  <Field label="Lien de la publication (facultatif)" name="url" type="url" placeholder="https://" className="w-full sm:w-80" />
                </ActionForm>
                <div className="flex flex-wrap gap-2">
                  {send && !!linked[t.network] && <Do id={t.id} what="retry" submit={t.status === "check" ? "Elle n'y est pas, publier" : "Publier depuis BTP IA"} variant="primary" />}
                  <Do id={t.id} what="skip" submit={`Laisser ${name}`} />
                </div>
              </div>
            )}
          </li>
        );
      })}
    </ul>
  );
}
