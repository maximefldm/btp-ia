import { PublicPage, PublisherContact } from "@/components/public-page";
import { dataRecipients } from "@/server/services/privacy";
import { CLOSURE_DAYS, RETENTION, RETENTION_KEYS, duration } from "@/lib/privacy";

export const metadata = { title: "Confidentialité" };
// La liste des prestataires suit les services réellement branchés.
export const dynamic = "force-dynamic";

export default function PrivacyPolicyPage() {
  return (
    <PublicPage title="Confidentialité" intro="Ce que BTP IA enregistre, pourquoi, qui le reçoit et comment l'effacer.">
      <section>
        <h2>Qui est responsable</h2>
        <p>L&apos;entreprise qui utilise BTP IA décide de ce qu&apos;elle y enregistre sur ses clients, ses salariés et ses chantiers. L&apos;éditeur de BTP IA traite ces données pour elle. Il est responsable des comptes et des abonnements.</p>
        <PublisherContact />
      </section>
      <section>
        <h2>Ce qui est enregistré</h2>
        <ul>
          <li>Votre compte : nom, email, téléphone si vous le donnez, mot de passe chiffré, connexions (date, adresse IP, appareil).</li>
          <li>Le travail de l&apos;entreprise : clients, chantiers, tâches, devis, factures, dépenses, heures, absences, messages, documents.</li>
          <li>Les photos, vidéos et sons que vous choisissez d&apos;envoyer ou d&apos;enregistrer.</li>
          <li>Vos appels entre collègues : qui a appelé qui, la date et la durée, gardés un an. Le son n&apos;est jamais gardé.</li>
          <li>Si vous et votre collègue êtes tous les deux d&apos;accord, un appel peut être mis par écrit : le texte, gardé six mois au plus, et un résumé, gardé un an. Vous deux seulement pouvez les lire et les effacer. Vous pouvez refuser, ou arrêter pendant l&apos;appel.</li>
          <li>Votre position n&apos;est pas enregistrée quand vous pointez vos heures, et vous n&apos;êtes jamais suivi.</li>
          <li>L&apos;adresse technique de votre téléphone, si vous activez les notifications.</li>
        </ul>
        <p className="mt-2">Ces données servent à faire fonctionner l&apos;application et à la protéger. Elles ne sont ni vendues, ni utilisées pour de la publicité. L&apos;application ne vous suit pas dans d&apos;autres applications ou sites.</p>
      </section>
      <section>
        <h2>L&apos;assistant IA</h2>
        <p>Quand vous utilisez une fonction d&apos;IA, votre demande et les données utiles pour y répondre (textes, photos ou documents concernés) partent chez un fournisseur d&apos;IA indiqué ci-dessous. Dans l&apos;application du téléphone, votre accord est demandé avant le premier envoi. Vous le retirez quand vous voulez dans Sécurité du compte. Le patron peut aussi couper l&apos;IA pour toute l&apos;entreprise.</p>
      </section>
      <section>
        <h2>Qui reçoit des données</h2>
        <ul>
          {dataRecipients().filter((r) => r.active).map((r) => <li key={r.role}><b className="font-semibold">{r.name}</b> ({r.role.toLowerCase()}) : {r.data.replace(/^./, (l) => l.toLowerCase())}. {r.place}.</li>)}
        </ul>
        <p className="mt-2">S&apos;y ajoutent les comptes que l&apos;entreprise relie elle-même, par exemple sa boîte mail. Chaque prestataire doit protéger les données et ne s&apos;en servir que pour ce service.</p>
      </section>
      <section>
        <h2>Combien de temps</h2>
        <ul>
          {RETENTION_KEYS.map((k) => <li key={k}>{RETENTION[k].label} : {duration(RETENTION[k].days)}, sauf autre réglage de l&apos;entreprise.</li>)}
          <li>Factures et pièces comptables : 10 ans, comme la loi l&apos;impose.</li>
          <li>Entreprise fermée : tout est effacé {CLOSURE_DAYS} jours après la demande.</li>
        </ul>
      </section>
      <section>
        <h2>Vos droits</h2>
        <p>Vous pouvez consulter, corriger, télécharger et effacer vos données, ou vous opposer à leur usage. Le téléchargement et la suppression du compte se trouvent dans Sécurité du compte. Pour les données gérées par une entreprise, adressez-vous d&apos;abord à elle. Vous pouvez aussi saisir la CNIL (cnil.fr).</p>
      </section>
      <section>
        <h2>Sécurité</h2>
        <p>Les échanges sont chiffrés, les données de chaque entreprise sont séparées, et chacun ne voit que ce que son rôle permet.</p>
      </section>
    </PublicPage>
  );
}
