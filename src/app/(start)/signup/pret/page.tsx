import { redirect } from "next/navigation";
import { SignupWelcome } from "@/components/signup-welcome";
import { requireCtx } from "@/server/auth/session";
import { can } from "@/server/permissions";
import { PROFILE, readProfile } from "@/lib/signup";

export const metadata = { title: "Votre assistant" };

/** Suite de l'inscription : l'assistant cerne l'entreprise. La découverte et les réglages suivent dans la conversation (accueil). */
export default async function ReadyPage() {
  const ctx = await requireCtx();
  const saved = readProfile(ctx.settings.onboarding?.answers);
  if (!can(ctx, "admin.settings") || PROFILE.every((q) => saved[q.key])) redirect("/");
  return <SignupWelcome name={ctx.userName.split(" ")[0]} saved={saved} />;
}
