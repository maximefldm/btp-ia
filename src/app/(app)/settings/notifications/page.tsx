import { requireCtx } from "@/server/auth/session";
import { getPreferences } from "@/server/services/notification-prefs";
import { ActionForm } from "@/components/action-form";
import { Card, PageHeader } from "@/components/ui";
import { savePreferencesAction } from "@/app/_actions/notifications";
import { nativePushReady, vapidPublicKey } from "@/server/services/push";
import { PushToggle } from "@/components/push-toggle";

export const metadata = { title: "Notifications" };

const HOURS = Array.from({ length: 24 }, (_, h) => h);

export default async function NotificationSettingsPage() {
  const ctx = await requireCtx();
  const p = await getPreferences(ctx);
  const emailReady = !!process.env.EMAIL_PROVIDER;
  return (
    <>
      <PageHeader title="Mes notifications" subtitle={`Pour ${ctx.companyName}. Les alertes urgentes s'affichent toujours dans l'application.`} />
      <Card className="max-w-2xl">
        <ActionForm action={savePreferencesAction}>
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-xs text-muted">
                <th className="py-2 font-medium">Catégorie</th>
                <th className="w-28 py-2 text-center font-medium">Application</th>
                <th className="w-28 py-2 text-center font-medium">Email</th>
                <th className="w-28 py-2 text-center font-medium">Téléphone</th>
              </tr>
            </thead>
            <tbody>
              {p.categories.map((c) => (
                <tr key={c.key} className="border-t border-line">
                  <td className="py-2.5">{c.label}</td>
                  <td className="text-center"><input type="checkbox" name={`app:${c.key}`} value="1" defaultChecked={c.inApp} aria-label={`${c.label} dans l'application`} /></td>
                  <td className="text-center"><input type="checkbox" name={`email:${c.key}`} value="1" defaultChecked={c.email} aria-label={`${c.label} par email`} /></td>
                  <td className="text-center"><input type="checkbox" name={`push:${c.key}`} value="1" defaultChecked={c.push} aria-label={`${c.label} en notification sur le téléphone`} /></td>
                </tr>
              ))}
            </tbody>
          </table>
          <fieldset className="mt-4">
            <legend className="mb-1 text-xs font-medium text-ink-2">Pas d&apos;email ni de notification sur le téléphone entre (sauf urgence)</legend>
            <div className="flex items-center gap-2 text-sm">
              <select name="quietFrom" defaultValue={p.quietFrom ?? ""} aria-label="Début de la plage sans email" className="rounded-md border border-line bg-paper px-2 py-1">
                <option value="">—</option>
                {HOURS.map((h) => <option key={h} value={h}>{h} h</option>)}
              </select>
              et
              <select name="quietTo" defaultValue={p.quietTo ?? ""} aria-label="Fin de la plage sans email" className="rounded-md border border-line bg-paper px-2 py-1">
                <option value="">—</option>
                {HOURS.map((h) => <option key={h} value={h}>{h} h</option>)}
              </select>
            </div>
          </fieldset>
          {!emailReady && <p className="mt-3 text-xs text-muted">L&apos;envoi d&apos;emails n&apos;est pas encore configuré sur ce serveur : vos choix seront appliqués dès qu&apos;il le sera.</p>}
        </ActionForm>
      </Card>
      <Card title="Notifications sur cet appareil" className="mt-4 max-w-2xl">
        <PushToggle publicKey={vapidPublicKey()} native={nativePushReady()} />
      </Card>
    </>
  );
}
