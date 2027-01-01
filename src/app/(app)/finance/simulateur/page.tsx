import { notFound } from "next/navigation";
import { requireCtx } from "@/server/auth/session";
import { canSeeCash } from "@/server/services/cash";
import { financeBase } from "@/server/services/finance-sim";
import { FinanceSimulator } from "@/components/finance-simulator";
import { LinkButton, PageHeader } from "@/components/ui";

export const metadata = { title: "Simulateur financier" };

export default async function FinanceSimPage() {
  const ctx = await requireCtx();
  if (!canSeeCash(ctx)) notFound();
  const { base, risks, hireMonthlyCents, configured, assumptions } = await financeBase(ctx);
  return (
    <>
      <PageHeader title="Simulateur" subtitle="Vos vrais chiffres. Choisissez une question, bougez les curseurs, la courbe répond." actions={<><LinkButton href="/simulations">Simulations gardées</LinkButton><LinkButton href="/finance/cash">Trésorerie</LinkButton></>} />
      <FinanceSimulator base={base} risks={risks} hireMonthlyCents={hireMonthlyCents} configured={configured} assumptions={assumptions} />
    </>
  );
}
