import Link from "@/components/link";
import { ActionForm } from "@/components/action-form";
import { Field } from "@/components/ui";
import { acceptInviteAction, registerInvitedAction } from "@/app/_actions/auth";
import { getInvitation } from "@/server/services/accounts";
import { getSession } from "@/server/auth/session";
import { ROLE_LABELS, type Role } from "@/server/permissions/catalog";

export const metadata = { title: "Invitation" };

export default async function InvitePage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const inv = await getInvitation(token);
  if (!inv) return <p className="text-sm">Cette invitation est invalide ou a expiré.</p>;
  const session = await getSession();
  return (
    <>
      <h1 className="mb-1 text-lg font-semibold">Rejoindre {inv.companyName}</h1>
      <p className="mb-4 text-sm text-muted">
        Invitation pour {inv.inv.email} en tant que {ROLE_LABELS[inv.inv.role as Role]}.
      </p>
      {session ? (
        <ActionForm action={acceptInviteAction} submit="Accepter l'invitation">
          <input type="hidden" name="token" value={token} />
          <p className="text-sm">Connecté en tant que {session.u.email}.</p>
        </ActionForm>
      ) : (
        <>
          <ActionForm action={registerInvitedAction} submit="Créer mon compte et rejoindre" className="space-y-3">
            <input type="hidden" name="token" value={token} />
            <Field label="Votre nom" name="name" required />
            <Field label="Mot de passe" name="password" type="password" minLength={10} required />
          </ActionForm>
          <p className="mt-4 text-sm text-muted">
            Vous avez déjà un compte BTP IA ? <Link className="text-accent" href={`/login?next=/invite/${token}`}>Connectez-vous</Link>, il sera rattaché à cette entreprise.
          </p>
        </>
      )}
    </>
  );
}
