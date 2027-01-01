import Link from "@/components/link";
import { PublicPage } from "@/components/public-page";
import { PrintButton } from "@/components/print-button";
import { contactEmail } from "@/server/services/contact-email";
import { publisher } from "@/lib/publisher";

export const metadata = { title: "Formulaire de rétractation" };
export const dynamic = "force-dynamic";

/** Modèle de l'annexe à l'article R221-1 du Code de la consommation, article 1.9 des conditions. */
export default async function WithdrawalPage() {
  const p = publisher(), email = (await contactEmail()) ?? "contact@btpia.eu";
  const to = [p.name ?? "BTP IA", p.address, email].filter(Boolean).join(", ");
  const lines = ["Je vous notifie par la présente ma rétractation du contrat portant sur la prestation de services ci-dessous :", "Commandé le :", "Entreprise et nom du client :", "Adresse du client :", "Date :"];
  return (
    <PublicPage title="Formulaire de rétractation" intro="À remplir et renvoyer seulement si vous voulez vous rétracter du contrat.">
      <section>
        <h2>Qui est concerné</h2>
        <p>L&apos;entreprise de cinq salariés au plus qui a signé en présence de l&apos;éditeur, hors de ses locaux, dans les conditions de l&apos;<Link href="/conditions#a1.9" className="text-accent underline">article 1.9</Link>. Le délai est de 14 jours après la signature. Aucun motif n&apos;est demandé.</p>
      </section>
      <section className="rounded-lg border border-line p-4">
        <p>À l&apos;attention de : {to}</p>
        {lines.map((l) => <p key={l} className="mt-4">{l}{l.endsWith(" :") && !l.startsWith("Je") && " ……………………………………"}</p>)}
        <p className="mt-4">Signature (uniquement si ce formulaire est envoyé sur papier) :</p>
      </section>
      <div className="flex flex-wrap items-center gap-4 print:hidden">
        <a href={`mailto:${email}?subject=${encodeURIComponent("Rétractation")}&body=${encodeURIComponent(lines.join("\n\n"))}`} className="press rounded-lg bg-brand px-3.5 py-2 text-white">Écrire l&apos;email</a>
        <PrintButton />
      </div>
    </PublicPage>
  );
}
