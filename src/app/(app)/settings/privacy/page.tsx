import { requireCtx } from "@/server/auth/session";
import { can } from "@/server/permissions";
import { dataRecipients } from "@/server/services/privacy";
import { CloseCompany } from "@/components/close-company";
import { ActionForm } from "@/components/action-form";
import { Badge, Card, Field, PageHeader, Table, Td } from "@/components/ui";
import { callNotesSettingAction } from "@/app/_actions/call-notes";
import { cancelClosureAction, saveRetentionAction } from "@/app/_actions/privacy";
import { RETENTION, RETENTION_KEYS, duration, registry, retentionDays } from "@/lib/privacy";
import { dateFr } from "@/lib/format";
import { APP_VERSION, licenseOf } from "@/lib/version";
import { lastTerms } from "@/server/services/terms";
import Link from "@/components/link";

export const metadata = { title: "Données personnelles" };

export default async function PrivacyPage() {
  const ctx = await requireCtx();
  if (!can(ctx, "admin.settings")) return <PageHeader title="Données personnelles" subtitle="Cette page est réservée au patron et aux administrateurs. Vos propres données se téléchargent dans Sécurité du compte." />;
  const s = ctx.settings, terms = await lastTerms(ctx);
  const isOwner = ctx.role === "owner";
  const aiOff = ctx.disabledModules.has("ai");
  return (
    <>
      <PageHeader title="Données personnelles" subtitle="Votre entreprise est responsable des données de ses clients et salariés. BTP IA les traite pour vous, selon vos réglages." />
      {s.closure && (
        <Card title={`Fermeture prévue le ${dateFr(s.closure.eraseOn)}`} className="mb-4">
          <p className="text-sm">Ce jour-là, toutes les données de l&apos;entreprise seront effacées, factures et documents compris. Téléchargez avant ce que vous devez conserver.</p>
          {isOwner && <ActionForm action={cancelClosureAction} submit="Annuler la fermeture" variant="secondary" />}
        </Card>
      )}
      <div className="grid gap-4 lg:grid-cols-2">
        <Card title="Vos conditions et votre contrat de données" className="min-w-0 lg:col-span-2">
          <p className="text-sm">{terms ? `Acceptés le ${dateFr(terms.createdAt)} par ${terms.signer}, version du ${dateFr(terms.version)}.` : "Aucune acceptation enregistrée : elle sera demandée avant tout paiement."} <Link href="/conditions" className="underline">Lire la version actuelle</Link></p>
          <p className="mt-2 text-sm">BTP IA version {APP_VERSION}. Votre numéro de licence : <span className="tabular-nums">{licenseOf(ctx.companyId)}</span></p>
        </Card>
        <Card title="Où vont vos données" className="min-w-0 lg:col-span-2">
          <Table head={["Prestataire", "À quoi il sert", "Ce qu'il reçoit", "Où", ""]}>
            {dataRecipients().map((r) => (
              <tr key={r.role}>
                <Td className="font-medium">{r.name}</Td>
                <Td>{r.role}</Td>
                <Td>{r.data}</Td>
                <Td>{r.place}</Td>
                <Td><Badge tone={r.active ? "blue" : "gray"}>{r.active ? "Branché" : "Non branché"}</Badge></Td>
              </tr>
            ))}
          </Table>
          <p className="mt-3 text-xs text-muted">
            S&apos;y ajoutent les comptes que vous connectez vous-même (Gmail, Outlook, WhatsApp, publicités, plateforme de facturation).{" "}
            {aiOff ? "L'assistant IA est désactivé : rien n'est envoyé à un fournisseur d'IA." : "Pour ne rien envoyer à un fournisseur d'IA, décochez « Assistant IA » dans Paramètres > Modules utilisés."}
          </p>
        </Card>

        <Card title="Durées de conservation">
          <ActionForm action={saveRetentionAction} className="space-y-3">
            {RETENTION_KEYS.map((k) => (
              <Field key={k} label={`${RETENTION[k].label} (jours)`} name={k} type="number" required min={RETENTION[k].min} max={RETENTION[k].max} defaultValue={String(retentionDays(s, k))} hint={RETENTION[k].note} />
            ))}
          </ActionForm>
          <p className="mt-3 text-xs text-muted">Passé ce délai, l&apos;effacement est automatique et définitif.</p>
        </Card>

        <div className="space-y-4">
          <Card title="Appels entre collègues mis par écrit">
            <p className="text-sm">{s.callNotes === false ? "Coupé : aucun appel ne peut être écrit." : "Autorisé : à chaque appel, les deux personnes doivent dire oui. Le texte n'est lu que par elles, vous n'y avez pas accès. Ne vous en servez pas pour évaluer quelqu'un."}</p>
            <p className="mt-2 text-xs text-muted">Informez vos salariés avant (modèle ci-dessous). À partir de 50 salariés, consultez d&apos;abord votre CSE.</p>
            <ActionForm action={callNotesSettingAction} submit={s.callNotes === false ? "Autoriser" : "Couper pour toute l'entreprise"} variant="secondary"><input type="hidden" name="on" value={s.callNotes === false ? "yes" : "no"} /></ActionForm>
          </Card>
          <Card title="Quand une personne vous écrit">
            <ul className="list-disc space-y-1.5 pl-4 text-sm">
              <li>Vous avez un mois pour répondre à une demande d&apos;accès, de correction ou d&apos;effacement.</li>
              <li>Client : ouvrez sa fiche, puis « Effacer ce client ».</li>
              <li>Ancien salarié : ouvrez sa fiche dans Équipes, puis « Effacer ses coordonnées ».</li>
              <li>Salarié ou client avec un compte : il télécharge ses données dans Sécurité du compte.</li>
            </ul>
          </Card>
          <Card title="En cas de fuite de données">
            <p className="text-sm">Un téléphone volé, un compte piraté ou un fichier envoyé à la mauvaise personne peut être une fuite. Changez les mots de passe, désactivez le compte touché et prévenez le support. S&apos;il y a un risque pour les personnes, vous avez 72 heures pour le déclarer à la CNIL.</p>
            <a href="https://www.cnil.fr/fr/services-en-ligne/notifier-une-violation-de-donnees-personnelles" target="_blank" rel="noreferrer" className="mt-2 inline-block text-sm underline">Déclarer une fuite à la CNIL</a>
          </Card>
          <Card title="À remettre à vos salariés">
            <p className="whitespace-pre-line rounded-lg bg-soft p-3 text-sm">{`${ctx.companyName} utilise BTP IA pour organiser les chantiers, compter les heures et échanger des documents. L'application enregistre votre nom, vos coordonnées, vos affectations, vos heures et vos absences. Le motif d'un arrêt maladie n'est pas enregistré.\n\nVotre position n'est pas enregistrée quand vous pointez, et vous n'êtes jamais suivi en continu.\n\n${aiOff ? "" : "Un assistant IA peut lire ces informations pour aider à l'organisation. Les décisions importantes qui vous concernent restent prises par une personne.\n\n"}${aiOff || s.callNotes === false ? "" : `Un appel entre collègues peut être mis par écrit et résumé, seulement si les deux personnes sont d'accord au moment de l'appel. Vous pouvez refuser sans vous justifier, et arrêter quand vous voulez. Le son n'est pas gardé. Le texte est effacé au bout de ${duration(retentionDays(s, "calls"))}, le résumé au bout d'un an. Vous deux seulement y avez accès, et il ne sert pas à vous évaluer.\n\n`}Vous pouvez demander à voir, corriger ou effacer vos données auprès de votre employeur, ou saisir la CNIL.`}</p>
            <p className="mt-2 text-xs text-muted">Modèle à relire et à adapter. S&apos;il y a un CSE, consultez-le avant la mise en service.</p>
          </Card>
        </div>

        <Card title="Registre des traitements" className="min-w-0 lg:col-span-2" actions={<a href="/api/export/registry" className="press rounded-lg border border-line bg-paper px-3 py-1.5 text-sm">Télécharger (Excel)</a>}>
          <Table head={["Traitement", "Finalité", "Base légale", "Données", "Conservation"]}>
            {registry(s).map((r) => (
              <tr key={r.name}>
                <Td className="font-medium">{r.name}<div className="text-xs font-normal text-muted">{r.people}</div></Td>
                <Td>{r.purpose}</Td>
                <Td>{r.basis}</Td>
                <Td>{r.data}</Td>
                <Td>{r.keep}</Td>
              </tr>
            ))}
          </Table>
          <p className="mt-3 text-xs text-muted">Prérempli avec ce que fait BTP IA. Relisez-le et ajoutez vos autres traitements (paie, vidéosurveillance…).</p>
        </Card>

        {isOwner && !s.closure && (
          <CloseCompany name={ctx.companyName} className="lg:col-span-2" />
        )}
      </div>
    </>
  );
}
