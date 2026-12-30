import { PublicPage, PublisherContact } from "@/components/public-page";

export const metadata = { title: "Assistance" };
export const dynamic = "force-dynamic";

export default function HelpPage() {
  return (
    <PublicPage title="Assistance BTP IA" intro="BTP IA est l'outil de travail des entreprises du bâtiment : chantiers, équipes, devis et factures.">
      <section>
        <h2>Nous écrire</h2>
        <p>Dans l&apos;application, ouvrez le menu puis Aide et contact. Toute l&apos;équipe peut poser une question ou signaler un problème, photo à l&apos;appui, et suivre la réponse au même endroit.</p>
        <PublisherContact />
      </section>
      <section>
        <h2>Je n&apos;arrive pas à me connecter</h2>
        <p>Patron : créez le compte de votre entreprise depuis la page de connexion. Salarié : demandez une invitation à votre patron. Après plusieurs essais, le compte se bloque 15 minutes, puis se rouvre seul.</p>
      </section>
      <section>
        <h2>Pas de réseau sur le chantier</h2>
        <p>Ouvrez l&apos;espace Terrain. Pointages, tâches, photos et messages sont gardés sur le téléphone, puis envoyés au retour du réseau.</p>
      </section>
      <section>
        <h2>L&apos;appareil photo, le micro ou la position ne marchent pas</h2>
        <p>Ouvrez les réglages du téléphone, cherchez BTP IA, puis autorisez ce qui manque. La position sert seulement au pointage, et elle est facultative.</p>
      </section>
    </PublicPage>
  );
}
