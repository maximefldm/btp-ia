import { verifyUnsubscribe } from "@/server/services/prospects";
import { ActionForm } from "@/components/action-form";
import { unsubscribeAction } from "@/app/_actions/prospects";

export const metadata = { title: "Ne plus être contacté", robots: { index: false } };

/** Lien d'opposition des emails de prospection : public, signé, sans compte. */
export default async function UnsubscribePage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const v = await verifyUnsubscribe(decodeURIComponent(token)).catch(() => null);
  if (!v) return <p className="text-sm">Ce lien n&apos;est pas valide.</p>;
  return (
    <>
      <h1 className="text-lg font-semibold">Ne plus être contacté</h1>
      {v.already ? (
        <p className="mt-2 text-sm text-muted">Votre demande est déjà enregistrée : {v.companyName} ne vous contactera plus.</p>
      ) : (
        <ActionForm action={unsubscribeAction} submit="Confirmer">
          <input type="hidden" name="token" value={decodeURIComponent(token)} />
          <p className="mt-2 text-sm text-muted">Confirmez pour ne plus recevoir de messages commerciaux de {v.companyName}.</p>
        </ActionForm>
      )}
    </>
  );
}
