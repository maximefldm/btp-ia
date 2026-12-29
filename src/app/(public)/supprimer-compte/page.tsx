import Link from "@/components/link";
import { PublicPage, PublisherContact } from "@/components/public-page";
import { CLOSURE_DAYS } from "@/lib/privacy";

export const metadata = { title: "Supprimer mon compte" };
export const dynamic = "force-dynamic";

export default function DeleteAccountPage() {
  return (
    <PublicPage title="Supprimer mon compte BTP IA" intro="La suppression se fait dans l'application ou ici, sans la réinstaller.">
      <section>
        <h2>Vous êtes salarié, client ou sous-traitant</h2>
        <ol className="list-decimal space-y-1 pl-5">
          <li>Connectez-vous et ouvrez la page <Link href="/settings/security" className="text-accent underline">Sécurité du compte</Link>.</li>
          <li>Dans « Supprimer mon compte », tapez votre mot de passe et SUPPRIMER.</li>
        </ol>
        <p className="mt-2">C&apos;est immédiat : votre nom, votre email, votre téléphone, vos connexions et vos notifications sont effacés.</p>
      </section>
      <section>
        <h2>Vous êtes le seul patron de l&apos;entreprise</h2>
        <p>Votre compte disparaît avec l&apos;entreprise. Ouvrez <Link href="/settings/privacy#fermer" className="text-accent underline">Fermer l&apos;entreprise</Link> et confirmez. Tout est effacé {CLOSURE_DAYS} jours plus tard, y compris votre compte. Vous pouvez annuler d&apos;ici là. Si un abonnement est en cours, résiliez-le avant depuis un ordinateur.</p>
      </section>
      <section>
        <h2>Ce qui reste</h2>
        <p>L&apos;entreprise garde ses factures et ses heures validées, que la loi l&apos;oblige à conserver. Votre nom de compte n&apos;y figure plus. Les autres données suivent les durées de la page <Link href="/confidentialite" className="text-accent underline">Confidentialité</Link>.</p>
      </section>
      <section>
        <h2>Vous n&apos;arrivez plus à vous connecter</h2>
        <p>Demandez la suppression par écrit, depuis l&apos;adresse email du compte.</p>
        <PublisherContact />
      </section>
    </PublicPage>
  );
}
