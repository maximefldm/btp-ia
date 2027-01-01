import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { SignupCode } from "@/components/signup-code";
import { requireUser } from "@/server/auth/session";
import { CODE_MINUTES, emailBlocked } from "@/server/services/email-confirm";
import { safeNext } from "@/lib/forms";

export const metadata = { title: "Votre code" };

/** Vérification de l'adresse email, à l'inscription ou à une connexion suivante. */
export default async function CodePage({ searchParams }: { searchParams: Promise<{ next?: string }> }) {
  const { u } = await requireUser();
  const next = safeNext((await searchParams).next ?? null);
  // Pendant l'action, la page est refaite avec le code déjà validé : `useGo` ouvre la suite.
  if (!emailBlocked(u) && !(await headers()).has("next-action")) redirect(next);
  return <SignupCode email={u.email} next={next} minutes={CODE_MINUTES} />;
}
