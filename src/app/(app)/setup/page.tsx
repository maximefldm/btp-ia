import Link from "@/components/link";
import { redirect } from "next/navigation";
import { Check } from "lucide-react";
import { requireCtx } from "@/server/auth/session";
import { can } from "@/server/permissions";
import { onboardingStatus } from "@/server/services/onboarding";
import { ActionForm } from "@/components/action-form";
import { SetupGuide, type SetupKey } from "@/components/setup-guide";
import { ChatPanel } from "@/components/chat-panel";
import { Card, Field, PageHeader } from "@/components/ui";
import { completeOnboardingAction, importCsvAction, saveTradesAction } from "@/app/_actions/onboarding";

export const metadata = { title: "Configuration" };

export default async function SetupPage({ searchParams }: { searchParams: Promise<{ vue?: string }> }) {
  const ctx = await requireCtx();
  if (ctx.role === "client") redirect("/portal");
  if (!can(ctx, "admin.settings")) redirect("/");
  const st = await onboardingStatus(ctx);
  if ((await searchParams).vue !== "liste") {
    const c = st.company, l = ctx.settings.legal ?? {}, alone = ctx.settings.onboarding?.answers?.teamSize === "Juste moi", left = (k: string) => !st.steps.find((x) => x.key === k)?.done;
    const todo = ([
      (!c.siret || !c.address) && "identity", (!c.phone || !c.email) && "contact", !(l.legalForm || l.rcs) && "form", !l.insurer && "insurance", !l.iban && "iban",
      !ctx.settings.laborHourlyCostCents && "cost", !alone && left("team") && can(ctx, "team.write") && "team", left("clients") && can(ctx, "clients.write") && "clients", left("prices") && can(ctx, "quotes.write") && "prices",
    ] as (SetupKey | false)[]).filter((k): k is SetupKey => !!k);
    const known = [{ label: "Métiers", value: st.trades.join(", ") }, { label: "SIRET", value: c.siret ?? "" }, { label: "Adresse", value: c.address ?? "" }, { label: "Décennale", value: l.insurer ?? "" }].filter((k) => k.value);
    return <SetupGuide name={ctx.userName.split(" ")[0]} company={ctx.companyName} todo={todo} known={known} />;
  }
  const next = st.steps.filter((s) => !s.done);
  return (
    <>
      <PageHeader
        title="Configurer BTP IA"
        subtitle={`${st.done} étapes sur ${st.total}. Rien n'est obligatoire.`}
      />
      <div className="grid gap-4 lg:grid-cols-[1fr_420px]">
        <div className="space-y-4">
          <Card title="Commencer tout de suite">
            <p className="mb-3 text-sm text-muted">Le plus rapide pour découvrir BTP IA : faites un vrai devis. Le client se crée en même temps.</p>
            <div className="flex flex-wrap gap-2">
              <Link href="/quotes/new" className="press rounded-lg bg-brand px-3.5 py-2 text-sm font-medium text-white">Faire mon premier devis</Link>
              <Link href="/sites/new" className="press rounded-lg border border-line bg-paper px-3.5 py-2 text-sm">Ajouter un chantier</Link>
              <Link href="/" className="press rounded-lg border border-line bg-paper px-3.5 py-2 text-sm">Voir l&apos;accueil</Link>
            </div>
          </Card>
          <Card title="Votre progression">
            <ol className="divide-y divide-line">
              {st.steps.map((s) => (
                <li key={s.key} className="flex items-center gap-3 py-2.5">
                  <span className={`flex size-6 shrink-0 items-center justify-center rounded-full border ${s.done ? "border-brand bg-brand text-white" : "border-line"}`} aria-hidden>
                    {s.done && <Check size={14} />}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block text-sm font-medium">{s.label}</span>
                    <span className="block text-xs text-muted">{s.detail}</span>
                  </span>
                  <span className="sr-only">{s.done ? "fait" : "à faire"}</span>
                  <Link href={s.href} className="text-sm text-accent hover:underline">
                    {s.done ? "Modifier" : "Compléter"}
                  </Link>
                </li>
              ))}
            </ol>
          </Card>

          <Card title="Activité et métiers">
            <ActionForm action={saveTradesAction}>
              <Field label="Métiers de l'entreprise (séparés par des virgules)" name="trades" defaultValue={st.trades.join(", ")} placeholder="Plomberie, carrelage, peinture" maxLength={1000} />
            </ActionForm>
          </Card>

          <div id="import" className="grid gap-4 sm:grid-cols-2">
            {(
              [
                ["clients", "Importer des clients", "Colonnes reconnues : Nom, Contact, Email, Téléphone, Adresse, Code postal, Ville, Type."],
                ["workers", "Importer salariés et sous-traitants", "Colonnes reconnues : Prénom, Nom, Poste, Métier, Email, Téléphone, Coût horaire, Type, Entreprise."],
              ] as const
            ).map(([kind, title, hint]) => (
              <Card key={kind} title={title}>
                <ActionForm action={importCsvAction} submit="Importer">
                  <input type="hidden" name="kind" value={kind} />
                  <input type="file" name="file" accept=".csv,text/csv" required aria-label={title} className="block w-full text-sm file:mr-3 file:rounded-lg file:border file:border-line file:bg-paper file:px-3 file:py-1.5 file:text-sm" />
                  <p className="mt-2 text-xs text-muted">Fichier CSV (export Excel « CSV séparateur point-virgule »). {hint} Les doublons sont ignorés.</p>
                </ActionForm>
              </Card>
            ))}
          </div>

          <Card title="Récapitulatif">
            <p className="mb-3 text-sm">
              {next.length
                ? `Reste à compléter : ${next.map((s) => s.label.toLowerCase()).join(", ")}.`
                : "Tout est configuré. L'assistant continuera de vous poser les bonnes questions à chaque nouveau chantier."}
            </p>
            <ActionForm action={completeOnboardingAction} submit={st.completed ? "Rouvrir la configuration" : "Terminer la configuration"} variant="secondary">
              <input type="hidden" name="completed" value={st.completed ? "0" : "1"} />
            </ActionForm>
          </Card>
        </div>
        {can(ctx, "ai.use") && (
          <ChatPanel
            inline
            intro="Je vous pose les questions une par une et je remplis l'application avec vos réponses. Je ne redemande pas ce qui est déjà renseigné."
            starters={[next[0] ? "Commençons la configuration : pose-moi les questions sur ce qui manque, une à la fois." : "Tout est configuré ? Vérifie avec moi.", ...next.slice(0, 2).map((s) => s.ask)]}
          />
        )}
      </div>
    </>
  );
}
