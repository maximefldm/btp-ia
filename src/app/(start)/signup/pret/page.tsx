import { redirect } from "next/navigation";
import { SignupWelcome } from "@/components/signup-welcome";
import { getProvider } from "@/server/ai/providers";
import { trustGroups } from "@/server/ai/executor";
import { requireCtx } from "@/server/auth/session";
import { vapidPublicKey } from "@/server/services/push";
import { can } from "@/server/permissions";
import { aiRecipients } from "@/server/services/privacy";
import { onboardingStatus } from "@/server/services/onboarding";
import { readProfile } from "@/lib/signup";

export const metadata = { title: "Votre assistant" };

/** Suite de l'inscription : l'assistant cerne l'entreprise, demande ses autorisations, puis part de ce que la personne veut faire. */
export default async function ReadyPage() {
  const ctx = await requireCtx();
  if (!can(ctx, "admin.settings")) redirect("/");
  const answers = ctx.settings.onboarding?.answers;
  if (!answers) redirect("/setup");
  const ai = can(ctx, "ai.use");
  return (
    <SignupWelcome
      name={ctx.userName.split(" ")[0]}
      company={ctx.companyName}
      trades={(await onboardingStatus(ctx)).trades}
      size={typeof answers.teamSize === "string" ? answers.teamSize : ""}
      saved={readProfile(answers)}
      trust={ai && !ctx.trust ? trustGroups(ctx) : []}
      providers={ai && !ctx.aiConsent ? aiRecipients() : []}
      ready={ai && !!getProvider()}
      pushKey={vapidPublicKey()}
    />
  );
}
