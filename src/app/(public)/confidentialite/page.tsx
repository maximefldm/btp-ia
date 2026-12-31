import { PublicPage, PublisherContact } from "@/components/public-page";
import { dataRecipients } from "@/server/services/privacy";
import { ERASE_NOTICE_DAYS } from "@/lib/terms";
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
          <li>Entreprise dont l&apos;accès est arrêté, sans demande de sa part : tout est effacé au bout de 12 mois, avec un email au patron au moins {ERASE_NOTICE_DAYS} jours avant.</li>
        </ul>
      </section>
      <section id="serveurs" className="scroll-mt-6">
        <h2>Pays des serveurs et autorités étrangères</h2>
        <p>La base de données, les fichiers et l&apos;application sont sur des serveurs situés aux endroits indiqués plus haut. Certains prestataires sont des sociétés américaines ou travaillent dans d&apos;autres pays : la loi de ces pays peut leur imposer de répondre à une autorité.</p>
        <p className="mt-2">Pour empêcher un accès contraire au droit européen :</p>
        <ul>
          <li>les échanges sont chiffrés, et chaque entreprise n&apos;accède qu&apos;à ses propres données ;</li>
          <li>chaque prestataire reçoit seulement les données utiles à son service ;</li>
          <li>l&apos;éditeur ne remet rien à une autorité d&apos;un pays hors de l&apos;Union européenne sans base légale reconnue en Europe. Il vérifie la demande, la conteste si elle n&apos;est pas valable, transmet le strict minimum et prévient l&apos;entreprise, sauf si la loi l&apos;interdit.</li>
        </ul>
      </section>
      <section id="reprendre" className="scroll-mt-6">
        <h2>Reprendre ses données</h2>
        <p>Le patron peut tout télécharger, même quand l&apos;accès est arrêté :</p>
        <ul>
          <li>toutes les données de l&apos;entreprise : un fichier JSON (texte structuré, en UTF-8), rangé par sujet ;</li>
          <li>journal des paiements : CSV. Écritures comptables : fichier texte ou CSV ;</li>
          <li>photos, plans et documents : dans leur format d&apos;origine. Factures et devis : PDF.</li>
        </ul>
        <p className="mt-2">Les fichiers se téléchargent un par un. Une archive complète est préparée sur demande. Il n&apos;y a pas d&apos;interface de programmation publique. Les mots de passe, clés et consignes internes de l&apos;IA ne sont pas fournis.</p>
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
