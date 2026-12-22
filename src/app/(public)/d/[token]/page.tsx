import { leadPageCompany } from "@/server/services/leads";
import { ActionForm } from "@/components/action-form";
import { Field, TextArea } from "@/components/ui";
import { submitLeadAction } from "@/app/_actions/ads";

export const metadata = { title: "Demande de devis", robots: { index: false } };

/** Page de demande de devis d'une entreprise : arrivée des publicités, lien à partager. Publique, sans compte. */
export default async function LeadPage({ params, searchParams }: { params: Promise<{ token: string }>; searchParams: Promise<{ s?: string; a?: string }> }) {
  const token = decodeURIComponent((await params).token);
  const sp = await searchParams;
  const c = await leadPageCompany(token);
  if (!c) return <main className="mx-auto max-w-md px-4 py-16 text-center text-sm">Ce lien n&apos;est plus valide.</main>;
  const name = c.legalName ?? c.name;
  return (
    <main className="mx-auto w-full max-w-lg px-4 py-10">
      <header className="mb-6">
        <p className="text-sm text-muted">{c.trades.length ? c.trades.join(", ") : "Travaux et rénovation"}</p>
        <h1 className="mt-1 text-2xl font-semibold">{c.name}</h1>
        <p className="mt-2 text-sm text-ink-2">Décrivez vos travaux, nous vous recontactons pour un devis.</p>
        {c.phone && <p className="mt-1 text-sm">Ou appelez le <a className="font-medium underline" href={`tel:${c.phone}`}>{c.phone}</a></p>}
      </header>
      <section className="rounded-[var(--radius-card)] border border-line bg-paper p-5">
        <ActionForm action={submitLeadAction} submit="Envoyer ma demande">
          <input type="hidden" name="token" value={token} />
          <input type="hidden" name="source" value={sp.s ?? "website"} />
          <input type="hidden" name="adId" value={sp.a ?? ""} />
          <div className="hidden" aria-hidden>
            <label>Ne pas remplir <input name="website" tabIndex={-1} autoComplete="off" /></label>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Nom et prénom" name="name" required maxLength={120} autoComplete="name" className="sm:col-span-2" />
            <Field label="Téléphone" name="phone" type="tel" maxLength={40} autoComplete="tel" />
            <Field label="Email" name="email" type="email" maxLength={200} autoComplete="email" />
            <Field label="Ville du chantier" name="city" maxLength={120} autoComplete="address-level2" className="sm:col-span-2" />
            <TextArea label="Vos travaux" name="message" rows={5} required maxLength={3000} placeholder="Ex. refaire une salle de bains de 6 m², remplacer la baignoire par une douche" className="sm:col-span-2" />
          </div>
          <p className="mt-2 text-xs text-muted">Indiquez au moins un téléphone ou un email.</p>
          <label className="mt-3 flex items-start gap-2 text-sm">
            <input type="checkbox" name="optIn" value="1" className="mt-1" />
            <span>J&apos;accepte aussi de recevoir les offres de {c.name} par email (facultatif).</span>
          </label>
        </ActionForm>
      </section>
      <section id="donnees" className="mt-6 text-xs leading-relaxed text-muted">
        <h2 className="mb-1 font-medium text-ink-2">Utilisation de vos données</h2>
        <p>
          {name}{c.address ? `, ${c.address}` : ""}{c.siret ? ` (SIRET ${c.siret})` : ""} utilise ces informations uniquement pour répondre à votre demande et établir un devis. Elles sont hébergées par BTP Pro, son logiciel de gestion, et ne sont ni vendues ni transmises à d&apos;autres entreprises. Sans suite, elles sont effacées après 3 ans.
          Vous pouvez demander à les consulter, les corriger ou les effacer{c.email ? <> à <a className="underline" href={`mailto:${c.email}`}>{c.email}</a></> : " auprès de l'entreprise"}, et saisir la CNIL.
        </p>
      </section>
    </main>
  );
}
