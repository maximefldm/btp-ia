import { redirect } from "next/navigation";
import { requireCtx } from "@/server/auth/session";
import { requirePerm } from "@/server/permissions";
import { trustGroups } from "@/server/ai/executor";
import { speechConfigured } from "@/server/ai/speech";
import { listDevices } from "@/server/services/assistant-devices";
import { deleteMemoryAction } from "@/app/_actions/admin";
import { listMemories } from "@/server/services/ai-memory";
import { AddPanel } from "@/components/add-panel";
import { addDeviceAction, removeDeviceAction } from "@/app/_actions/ai";
import { ActionForm } from "@/components/action-form";
import { AssistantTrustForm } from "@/components/assistant-trust";
import { Card, Empty, Field, PageHeader } from "@/components/ui";
import { dateTimeFr } from "@/lib/format";

export const metadata = { title: "Mon assistant" };

const SCOPE: Record<string, string> = { site: "Chantier", owner_preference: "Préférence", company_rule: "Règle", observed_habit: "Habitude", one_off: "Ponctuel" };

export default async function AssistantSettingsPage() {
  const ctx = await requireCtx();
  if (ctx.role === "client") redirect("/portal");
  requirePerm(ctx, "ai.use");
  const [devices, memories] = await Promise.all([listDevices(ctx), listMemories(ctx)]);
  const url = `${process.env.APP_URL?.replace(/\/$/, "") ?? ""}/api/ai/device`;
  return (
    <>
      <PageHeader title="Mon assistant" subtitle="Ce qu'il fait seul pour vous, ce qu'il retient, et les appareils qui peuvent lui parler." />
      <div className="grid gap-4 lg:grid-cols-2">
        <Card title="Ce qu'il peut faire seul">
          <AssistantTrustForm groups={trustGroups(ctx)} trust={ctx.trust} />
          {ctx.settings.autonomy?.chat && ctx.settings.autonomy.chat < 3 ? <p className="mt-3 text-sm text-warn">Votre entreprise demande de tout valider : ce réglage l&apos;emporte sur le vôtre.</p> : null}
        </Card>
        <Card title="Ce qu'il a retenu" count={memories.length || undefined}>
          {memories.length ? (
            <ul className="divide-y divide-line">
              {memories.map((m) => (
                <li key={m.id} className={`py-3 text-sm first:pt-0 ${m.active ? "" : "opacity-60"}`}>
                  <p className="font-medium">{m.content}</p>
                  <p className="mt-0.5 text-[13px] text-ink-2">{SCOPE[m.scope] ?? m.scope}, {m.userId ? "pour vous seul" : "pour toute l'entreprise"}{m.active ? "" : ", mis de côté"}</p>
                  {m.editable && <div className="mt-2 flex gap-2">
                    <ActionForm action={deleteMemoryAction} hideSubmit className="[&>div]:mt-0"><input type="hidden" name="id" value={m.id} /><input type="hidden" name="active" value={m.active ? "0" : "1"} /><button className="press rounded-lg border border-line-2 px-3 py-1.5 text-[13px] font-medium">{m.active ? "Mettre de côté" : "Reprendre"}</button></ActionForm>
                    <ActionForm action={deleteMemoryAction} hideSubmit className="[&>div]:mt-0"><input type="hidden" name="id" value={m.id} /><button className="press rounded-lg border border-line-2 px-3 py-1.5 text-[13px] font-medium text-danger">Oublier</button></ActionForm>
                  </div>}
                </li>
              ))}
            </ul>
          ) : <Empty>Rien pour l&apos;instant. Dites-lui par exemple : « Retiens que ma marge cible est de 35 %. »</Empty>}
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
          <AddPanel label="Ajouter un appareil" variant="secondary" keepOpen>
            <ActionForm action={addDeviceAction} submit="Ajouter">
              <Field label="Nom de l'appareil" name="name" placeholder="Mon casque, mon iPhone…" required maxLength={80} />
            </ActionForm>
          </AddPanel>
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
