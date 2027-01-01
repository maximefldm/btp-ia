import { requireCtx } from "@/server/auth/session";
import { can } from "@/server/permissions";
import { PageHeader } from "@/components/ui";
import { QrScanner } from "@/components/qr-scanner";

export const metadata = { title: "Scanner un équipement" };

export default async function ScanPage() {
  const ctx = await requireCtx();
  if (!can(ctx, "stock.read")) return <PageHeader title="Scanner" subtitle="Vous n'avez pas accès au matériel." />;
  return (
    <>
      <PageHeader title="Scanner un équipement" subtitle="Visez l'étiquette QR collée sur le matériel pour ouvrir sa fiche et le déplacer." />
      <QrScanner />
    </>
  );
}
