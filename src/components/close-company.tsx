import { requestClosureAction } from "@/app/_actions/privacy";
import { ActionForm } from "@/components/action-form";
import { Card, Field } from "@/components/ui";
import { CLOSURE_DAYS } from "@/lib/privacy";

/** Effacement de l'entreprise : dans Données personnelles, et sur la page de fin d'essai. */
export function CloseCompany({ name, className }: { name: string; className?: string }) {
  return (
    <Card title="Fermer l'entreprise" className={className}>
      <span id="fermer" className="block scroll-mt-20" />
      <p className="mb-3 text-sm">Toutes les données sont effacées {CLOSURE_DAYS} jours après votre demande, que vous pouvez annuler d&apos;ici là. Avant cela, <a href="/api/export/company" className="underline">exportez vos données</a> et téléchargez vos factures, vos documents et le journal des paiements : vous devez garder vos factures 10 ans et vos paiements 6 ans. Votre compte et ceux de vos équipes sont supprimés en même temps.</p>
      <ActionForm action={requestClosureAction} submit="Demander la fermeture" variant="danger" className="grid gap-3 sm:grid-cols-2">
        <Field label={`Recopiez « ${name} »`} name="confirm" required autoComplete="off" />
        <Field label="Votre mot de passe" name="password" type="password" required autoComplete="current-password" />
      </ActionForm>
    </Card>
  );
}
