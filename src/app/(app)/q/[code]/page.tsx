import { redirect } from "next/navigation";
import { requireCtx } from "@/server/auth/session";
import { can } from "@/server/permissions";
import { findByQr } from "@/server/services/stock";
import { LinkButton, PageHeader } from "@/components/ui";

export const metadata = { title: "Code QR" };

/** Point d'entrée des étiquettes QR : ouvre la fiche de l'équipement. */
export default async function QrPage({ params }: { params: Promise<{ code: string }> }) {
  const ctx = await requireCtx();
  const { code } = await params;
  if (!can(ctx, "stock.read")) return <PageHeader title="Code QR" subtitle="Vous n'avez pas accès au matériel." />;
  const id = await findByQr(ctx, decodeURIComponent(code));
  if (id) redirect(`/stock/${id}`);
  return (
    <>
      <PageHeader title="Code QR inconnu" subtitle={`Aucun équipement ne porte le code « ${decodeURIComponent(code).slice(0, 40)} ».`} />
      <LinkButton href="/stock/scan">Scanner un autre code</LinkButton>
    </>
  );
}
