import Link from "@/components/link";
import { ActionForm } from "@/components/action-form";
import { Field } from "@/components/ui";
import { acceptInviteAction, registerInvitedAction } from "@/app/_actions/auth";
import { getInvitation } from "@/server/services/accounts";
import { getSession } from "@/server/auth/session";
import { headers } from "next/headers";
import { rateLimit } from "@/server/lib/rate-limit";
import { ROLE_LABELS, type Role } from "@/server/permissions/catalog";

export const metadata = { title: "Invitation" };

export default async function InvitePage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const ip = (await headers()).get("x-forwarded-for")?.split(",")[0] ?? "local";
  const inv = (await rateLimit(`invite:${ip}`, 30, 10 * 60_000)) ? await getInvitation(decodeURIComponent(token)) : null;
  if (!inv)
    return (
      <>
        <h1 className="mb-2 text-3xl font-semibold leading-tight tracking-[-0.02em] text-balance">Invitation introuvable</h1>
        <p className="text-sm text-ink-2">Le code est mal recopié, déjà utilisé, ou il a plus de 7 jours. Vérifiez-le, ou demandez-en un nouveau à votre patron.</p>
      </>
    );
  const session = await getSession();
  return (
    <>
      <h1 className="mb-2 text-3xl font-semibold leading-tight tracking-[-0.02em] text-balance">Rejoindre {inv.companyName}</h1>
      <p className="mb-4 text-sm text-muted">
        {inv.inv.email ? `Invitation pour ${inv.inv.email}, ` : "Invitation "}en tant que {ROLE_LABELS[inv.inv.role as Role].toLowerCase()}.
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
            {!inv.inv.email && <Field label="Votre email" name="email" type="email" autoComplete="email" required hint="Elle vous servira à vous connecter." />}
            <Field label="Mot de passe" name="password" type="password" autoComplete="new-password" minLength={10} required hint="10 caractères au minimum" />
          </ActionForm>
          <p className="mt-4 text-sm text-muted">
            Vous avez déjà un compte BTP IA ? <Link className="text-accent" href={`/login?next=/invite/${token}`}>Connectez-vous</Link>, il sera rattaché à cette entreprise.
          </p>
        </>
      )}
    </>
  );
}
