import { redirect } from "next/navigation";
import { getSession } from "@/server/auth/session";
import { companiesOf } from "@/server/services/accounts";
import { logoutAction, switchCompanyAction } from "@/app/_actions/auth";

export const metadata = { title: "Compte suspendu" };

export default async function SuspendedPage() {
  const s = await getSession();
  if (!s) redirect("/login");
  const others = (await companiesOf(s.u.id)).filter((c) => c.id !== s.s.companyId);
  return (
    <>
      <h1 className="text-lg font-semibold">Compte entreprise suspendu</h1>
      <p className="mt-2 text-sm text-muted">L&apos;accès à cette entreprise est suspendu. Vos données sont conservées. Le patron de l&apos;entreprise peut contacter l&apos;équipe BTP IA pour rétablir l&apos;accès.</p>
      {others.length > 0 && (
        <form action={switchCompanyAction} className="mt-4 flex gap-2">
          <select name="companyId" aria-label="Autre entreprise" className="w-full rounded-lg border border-line bg-paper px-2 py-2 text-sm">
            {others.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
          <button className="press rounded-lg bg-brand px-3 text-sm text-white">Ouvrir</button>
        </form>
      )}
      <form action={logoutAction} className="mt-4">
        <button className="text-sm text-muted underline">Se déconnecter</button>
      </form>
    </>
  );
}
