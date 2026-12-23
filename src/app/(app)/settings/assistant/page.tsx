import { redirect } from "next/navigation";
import { requireCtx } from "@/server/auth/session";
import { requirePerm } from "@/server/permissions";
import { trustGroups } from "@/server/ai/executor";
import { speechConfigured } from "@/server/ai/speech";
import { listDevices } from "@/server/services/assistant-devices";
import { addDeviceAction, removeDeviceAction } from "@/app/_actions/ai";
import { ActionForm } from "@/components/action-form";
import { AssistantTrustForm } from "@/components/assistant-trust";
import { Card, Field, PageHeader } from "@/components/ui";
import { dateTimeFr } from "@/lib/format";

export const metadata = { title: "Mon assistant" };

export default async function AssistantSettingsPage() {
  const ctx = await requireCtx();
  if (ctx.role === "client") redirect("/portal");
  requirePerm(ctx, "ai.use");
  const devices = await listDevices(ctx);
  const url = `${process.env.APP_URL?.replace(/\/$/, "") ?? ""}/api/ai/device`;
  return (
    <>
      <PageHeader title="Mon assistant" subtitle="Ce qu'il fait seul pour vous, et les appareils qui peuvent lui parler." />
      <div className="grid gap-4 lg:grid-cols-2">
        <Card title="Ce qu'il peut faire seul">
          <AssistantTrustForm groups={trustGroups(ctx)} trust={ctx.trust} />
          {ctx.settings.autonomy?.chat && ctx.settings.autonomy.chat < 3 ? <p className="mt-3 text-sm text-warn">Votre entreprise demande de tout valider : ce réglage l&apos;emporte sur le vôtre.</p> : null}
        </Card>
        <Card title="Appareils">
          <p className="mb-3 text-sm">Un raccourci du téléphone, un casque ou une puce peut envoyer vos phrases à l&apos;assistant sans ouvrir l&apos;application. L&apos;appareil a les mêmes droits que vous. S&apos;il est perdu, retirez-le ici.</p>
          {devices.length > 0 && (
            <ul className="mb-4 divide-y divide-line">
              {devices.map((d) => (
                <li key={d.id} className="flex items-center gap-3 py-2 text-sm">
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-semibold">{d.name}</span>
                    <span className="text-xs text-muted">{d.lastUsedAt ? `Utilisé le ${dateTimeFr(d.lastUsedAt)}` : "Jamais utilisé"}</span>
                  </span>
                  <ActionForm action={removeDeviceAction} hideSubmit>
                    <input type="hidden" name="id" value={d.id} />
                    <button className="press rounded-lg border border-line px-3 py-1.5 text-sm text-danger">Retirer</button>
                  </ActionForm>
                </li>
              ))}
            </ul>
          )}
          <ActionForm action={addDeviceAction} submit="Ajouter un appareil" variant="secondary">
            <Field label="Nom de l'appareil" name="name" placeholder="Mon casque, mon iPhone…" required maxLength={80} />
          </ActionForm>
          <details className="mt-4 text-sm">
            <summary className="cursor-pointer text-muted">Pour la personne qui branche l&apos;appareil</summary>
            <div className="mt-2 space-y-2">
              <p>Envoyer en POST à <code className="break-all">{url}</code>, avec l&apos;en-tête <code>Authorization: Bearer</code> suivi du jeton.</p>
              <p>Texte : du JSON avec le champ <code>text</code>. {speechConfigured() ? <>Son : un formulaire avec le fichier <code>audio</code>, 2 minutes au plus.</> : "L'envoi de son attend l'activation de la transcription."}</p>
              <p>Le champ facultatif <code>id</code>, différent à chaque phrase, évite de l&apos;exécuter deux fois. La réponse à lire est dans <code>reply</code>.</p>
            </div>
          </details>
        </Card>
      </div>
    </>
  );
}
