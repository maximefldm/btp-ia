import { headers } from "next/headers";
import Link from "@/components/link";
import { getCtx, requireUser } from "@/server/auth/session";
import { onlyOwnerSomewhere } from "@/server/services/gdpr";
import { aiRecipients } from "@/server/services/privacy";
import { saveAiConsentAction } from "@/app/_actions/ai";
import { ActionForm } from "@/components/action-form";
import { Card, Field, PageHeader } from "@/components/ui";
import { QuickLoginSetup } from "@/components/quick-login-setup";
import { passkeyRemoveAction } from "@/app/_actions/passkeys";
import { listPasskeys, passkeysOn } from "@/server/services/passkeys";
import { sharedAccount } from "@/server/auth/session";
import { TotpSetup } from "@/components/totp-setup";
import { changePasswordAction, deleteAccountAction, logoutAction, disableTotpAction } from "@/app/_actions/auth";

export const metadata = { title: "Sécurité" };

export default async function SecurityPage({ searchParams }: { searchParams: Promise<{ setup2fa?: string }> }) {
  const s = await requireUser();
  const { setup2fa } = await searchParams;
  // Administration de BTP IA (/admin) : seul endroit où la double authentification est imposée.
  // Code juste confirmé : Next.js refait la page dans la réponse, elle doit rester en place jusqu'à l'ouverture de la suite (`useGo`).
  if (setup2fa && s.u.isPlatformAdmin && (!s.u.totpEnabled || (await headers()).has("next-action")))
    return (
      <div className="max-w-lg">
        <PageHeader back={false} title="Protégez votre compte" subtitle="Une minute, une seule fois. Obligatoire pour l'administration de BTP IA." />
        <Card>
          <ol className="mb-4 list-decimal space-y-1 pl-5 text-sm">
            <li>Installez une application de codes sur votre téléphone, par exemple Google Authenticator ou Microsoft Authenticator (gratuites).</li>
            <li>Appuyez sur le bouton ci-dessous et ajoutez BTP IA dans cette application.</li>
            <li>Recopiez le code à 6 chiffres qu&apos;elle affiche.</li>
          </ol>
          <TotpSetup next="/admin" />
        </Card>
        <p className="mt-3 text-sm text-muted">Ce code vous sera demandé à chaque connexion. Même avec votre mot de passe, personne d&apos;autre ne pourra entrer.</p>
        <form action={logoutAction} className="mt-4"><button className="press rounded-lg border border-line bg-paper px-3.5 py-2 text-sm">Se déconnecter</button></form>
      </div>
    );
  const [ctx, onlyOwner, quickHere, keys] = await Promise.all([getCtx({ evenLocked: true }), onlyOwnerSomewhere(s.u.id), passkeysOn(), listPasskeys(s.u.id)]);
  const quick = quickHere && !sharedAccount(s.u.email);
  return (
    <>
      <PageHeader title="Sécurité du compte" subtitle={s.u.email} />
      <div className="grid max-w-4xl gap-4 md:grid-cols-2">
        <Card title="Double authentification">
          {s.u.totpEnabled ? (
            <>
              <p className="text-sm text-ok">Active : un code de votre application est demandé à chaque connexion.</p>
              <ActionForm action={disableTotpAction} submit="La désactiver" variant="secondary" className="mt-3 space-y-2">
                <Field label="Mot de passe" name="password" type="password" autoComplete="current-password" required />
              </ActionForm>
            </>
          ) : (
            <>
              <p className="mb-3 text-sm">Facultative. À chaque connexion, un code s&apos;ajoute à votre mot de passe. Il faut une application de codes sur votre téléphone.</p>
              <TotpSetup />
            </>
          )}
        </Card>
        {(quick || keys.length > 0) && (
          <Card title="Entrer sans mot de passe">
            <p className="mb-3 text-sm">Avec votre visage, votre empreinte ou le code de votre appareil. Ils n&apos;en sortent jamais. Changer de mot de passe retire tous les appareils.</p>
            {keys.length > 0 && (
              <ul className="mb-3 divide-y divide-line border-y border-line">
                {keys.map((k) => (
                  <li key={k.id} className="flex items-center gap-3 py-2 text-sm">
                    <span className="min-w-0 flex-1"><span className="block font-medium">{k.device}</span><span className="text-muted">Activé le {k.createdAt.toLocaleDateString("fr-FR", { timeZone: "Europe/Paris" })}</span></span>
                    <ActionForm action={passkeyRemoveAction} submit="Retirer" variant="secondary"><input type="hidden" name="id" value={k.id} /></ActionForm>
                  </li>
                ))}
              </ul>
            )}
            {quick && <QuickLoginSetup />}
          </Card>
        )}
        <Card title="Mot de passe">
          <ActionForm action={changePasswordAction} submit="Modifier" className="space-y-2">
            <Field label="Mot de passe actuel" name="current" type="password" autoComplete="current-password" required />
            <Field label="Nouveau mot de passe" name="next" type="password" autoComplete="new-password" minLength={10} required />
          </ActionForm>
          <p className="mt-3 text-sm"><Link href="/login/oubli" className="text-accent">Mot de passe actuel oublié ?</Link></p>
        </Card>
        <Card title="Mes données">
          <p className="mb-3 text-sm text-muted">Téléchargez toutes les données personnelles liées à votre compte (profil, entreprises, pointages, messages, conversations avec l&apos;assistant, connexions).</p>
          <a href="/api/export/me" className="press inline-block rounded-lg border border-line bg-paper px-3.5 py-2 text-sm">Télécharger mes données</a>
          <p className="mt-3 text-sm"><Link href="/confidentialite" className="text-accent">Confidentialité</Link></p>
        </Card>
        {ctx?.aiConsent && aiRecipients().length > 0 && (
          <Card title="Assistant IA">
            <p className="text-sm">{ctx.aiConsent === "yes" ? "Vous autorisez l'envoi de vos demandes et des données utiles à :" : "Vous avez refusé : aucune de vos demandes n'est envoyée à :"} {aiRecipients().map((r) => r.name).join(", ")}.</p>
            <ActionForm action={saveAiConsentAction} submit={ctx.aiConsent === "yes" ? "Retirer mon accord" : "Autoriser l'assistant"} variant="secondary">
              <input type="hidden" name="consent" value={ctx.aiConsent === "yes" ? "no" : "yes"} />
            </ActionForm>
          </Card>
        )}
        <Card title="Supprimer mon compte">
          {onlyOwner ? (
            <>
              <p className="mb-3 text-sm">Vous êtes le seul patron de {onlyOwner} : votre compte est supprimé avec l&apos;entreprise. Une demande suffit, et vous pouvez l&apos;annuler pendant 30 jours.</p>
              <Link href={ctx?.locked ? "/essai-termine#fermer" : "/settings/privacy#fermer"} className="press inline-block rounded-lg border border-danger-line bg-paper px-3.5 py-2 text-sm font-medium text-danger">Supprimer mon compte et l&apos;entreprise</Link>
            </>
          ) : (
          <ActionForm action={deleteAccountAction} submit="Supprimer définitivement" variant="danger" className="space-y-2">
            <p className="text-sm text-muted">Votre compte est anonymisé et vous perdez l&apos;accès à toutes vos entreprises. Les documents comptables des entreprises restent conservés par elles, comme la loi l&apos;impose.</p>
            <Field label="Mot de passe" name="password" type="password" autoComplete="current-password" required />
            <Field label="Tapez SUPPRIMER" name="confirm" required autoComplete="off" />
          </ActionForm>
          )}
        </Card>
      </div>
    </>
  );
}
