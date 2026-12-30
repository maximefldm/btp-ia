import Link from "@/components/link";
import { requireCtx } from "@/server/auth/session";
import { requirePage } from "@/server/lib/page";
import { requirePerm } from "@/server/permissions";
import { listConnections } from "@/server/services/connections";
import { providerReady, type Provider } from "@/server/integrations/connections";
import { forwardingCodes } from "@/server/integrations/phone";
import { ActionForm } from "@/components/action-form";
import { ConnectLink, Pending, WhatsappLink } from "@/components/provider-link";
import { BrandIcon, type Brand } from "@/components/brand-icons";
import { Badge, Card, Field, PageHeader, Select } from "@/components/ui";
import { dateTimeFr, intFr } from "@/lib/format";
import { phoneDefaults } from "@/server/services/phone";
import { whatsappUsage } from "@/server/services/inbox";
import { attachPhoneAction, checkWhatsappAction, connectEInvoiceAction, connectImapAction, disconnectAction, requestPhoneAction, saveVoiceAction } from "@/app/_actions/connections";

export const metadata = { title: "Connexions" };

const NAMES: Partial<Record<Provider, string>> = { gmail: "Gmail", outlook: "Outlook / Microsoft 365", imap: "Autre boîte mail (IMAP)", whatsapp: "WhatsApp Business", phone: "Numéro de téléphone", einvoice: "Facture électronique" };

type Row = Awaited<ReturnType<typeof listConnections>>[number];

function Status({ c }: { c?: Row }) {
  if (!c || c.status === "disconnected") return <Badge>Non connecté</Badge>;
  if (c.status === "pending" && !c.lastError) return <Badge tone="amber">En cours</Badge>;
  if (c.status === "error" || c.lastError) return <Badge tone="red">À reconnecter</Badge>;
  return <Badge tone="green">Connecté</Badge>;
}

function Disconnect({ p }: { p: Provider }) {
  return (
    <ActionForm action={disconnectAction} submit="Déconnecter" variant="danger">
      <input type="hidden" name="provider" value={p} />
    </ActionForm>
  );
}

export default async function ConnectionsPage({ searchParams }: { searchParams: Promise<{ ok?: string; error?: string }> }) {
  const ctx = await requireCtx();
  requirePage(ctx, "admin.settings");
  requirePerm(ctx, "admin.settings");
  const sp = await searchParams;
  const rows = await listConnections(ctx);
  const get = (p: Provider) => rows.find((r) => r.provider === p && r.status !== "disconnected");
  const mail = get("gmail") ?? get("outlook") ?? get("imap");
  const wa = get("whatsapp");
  const waUse = wa?.status === "connected" ? await whatsappUsage(ctx.companyId) : null;
  const tel = get("phone");
  const telOn = tel?.status === "connected";
  const telWait = tel?.status === "pending" && !tel.lastError;
  const phoneReady = providerReady("phone").ok;
  const ask = telOn || telWait ? null : await phoneDefaults(ctx);
  const einv = get("einvoice");
  const reviews = get("google_business");
  const meta = get("meta_social"), linkedin = get("linkedin");
  const telCfg = (tel?.config ?? {}) as { greeting?: string | null; voiceAgent?: boolean };

  return (
    <>
      <PageHeader title="Connexions" subtitle="Vos propres comptes : BTP IA lit et envoie à votre place, depuis votre adresse et votre numéro." actions={<><Link href="/prospects/channels" className="press rounded-lg border border-line bg-paper px-3.5 py-2 text-sm">Publicités et Leboncoin</Link><Link href="/settings" className="press rounded-lg border border-line bg-paper px-3.5 py-2 text-sm">Paramètres</Link></>} />
      {sp.ok && <p className="mb-4 rounded-lg border border-ok-line bg-ok-soft px-3 py-2 text-sm text-ok">{NAMES[sp.ok as Provider] ?? "Compte"} connecté.</p>}
      {sp.error && <p className="mb-4 rounded-lg border border-danger-line bg-danger-soft px-3 py-2 text-sm text-danger">{sp.error}</p>}
      <div className="grid gap-4 lg:grid-cols-2">
        <Card title={<span className="flex items-center gap-2"><BrandIcon brand={mail ? (mail.provider as Brand) : "email"} size={22} /> Boîte mail</span>} actions={<Status c={mail} />}>
          {mail ? (
            <div className="space-y-2 text-sm">
              <p>
                <span className="font-medium">{mail.label}</span> <span className="text-muted">via {NAMES[mail.provider as Provider]}</span>
              </p>
              <p className="text-xs text-muted">Dernière relève : {mail.lastSyncAt ? dateTimeFr(mail.lastSyncAt) : "pas encore"}{mail.lastError ? ` · ${mail.lastError}` : ""}</p>
              <p className="text-xs text-muted">Les emails reçus arrivent dans la boîte de réception. Relances, commandes fournisseurs et campagnes partent de cette adresse.</p>
              <Disconnect p={mail.provider as Provider} />
            </div>
          ) : (
            <div className="space-y-3">
              <div className="flex flex-wrap gap-2">
                <ConnectLink p="gmail" brand="gmail" label="Connecter Gmail" />
                <ConnectLink p="outlook" brand="outlook" label="Connecter Outlook" />
              </div>
              <Pending p="gmail" />
              <details className="rounded-lg border border-line p-3">
                <summary className="cursor-pointer text-sm font-medium">Autre fournisseur (OVH, Orange, Free, Ionos…)</summary>
                <p className="mt-2 text-xs text-muted">Utilisez un mot de passe d&apos;application créé dans l&apos;espace client de votre messagerie, pas votre mot de passe habituel.</p>
                <ActionForm action={connectImapAction} submit="Vérifier et connecter" className="mt-3 grid gap-3 sm:grid-cols-2">
                  <Field label="Adresse email" name="user" type="email" required autoComplete="off" className="sm:col-span-2" />
                  <Field label="Mot de passe d'application" name="password" type="password" required autoComplete="new-password" className="sm:col-span-2" />
                  <Field label="Serveur de réception (IMAP)" name="imapHost" placeholder="ssl0.ovh.net" required />
                  <Field label="Port IMAP" name="imapPort" type="number" defaultValue="993" />
                  <Field label="Serveur d'envoi (SMTP)" name="smtpHost" placeholder="ssl0.ovh.net" required />
                  <Field label="Port SMTP" name="smtpPort" type="number" defaultValue="465" />
                </ActionForm>
              </details>
            </div>
          )}
        </Card>

        <Card title={<span className="flex items-center gap-2"><BrandIcon brand="whatsapp" size={22} /> WhatsApp Business</span>} actions={<Status c={wa} />}>
          {wa?.status === "pending" && !wa.lastError ? (
            <div className="space-y-2 text-sm">
              {wa.label && <p className="font-medium">{wa.label}</p>}
              <p className="text-xs text-muted">{wa.label ? "WhatsApp copie vos conversations, cela peut prendre quelques heures. Gardez l'application ouverte sur votre téléphone." : "Terminez sur la page WhatsApp ouverte dans l'autre onglet, puis revenez ici."}</p>
              <div className="flex flex-wrap items-center gap-2">
                <ActionForm action={checkWhatsappAction} submit="Vérifier maintenant" />
                {!wa.label && <WhatsappLink label="Rouvrir la page WhatsApp" />}
              </div>
            </div>
          ) : wa?.status === "connected" ? (
            <div className="space-y-2 text-sm">
              <p className="font-medium">{wa.label}</p>
              <p className="text-xs text-muted">Messages reçus ici et sur votre téléphone. Réponse possible dans les 24 h suivant le dernier message du client (règle WhatsApp).</p>
              {waUse && <p className={`text-xs ${waUse.used >= waUse.max * 0.8 ? "text-warn" : "text-muted"}`}>Ce mois-ci : {intFr(waUse.used)} messages sur {intFr(waUse.max)}, reçus et envoyés. Ceux écrits depuis votre téléphone ne comptent pas.</p>}
              <p className="text-xs text-muted">Pour arrêter, débranchez aussi dans WhatsApp Business : Paramètres, Compte, Plateforme professionnelle, Déconnecter.</p>
              <Disconnect p="whatsapp" />
            </div>
          ) : (
            <div className="space-y-2">
              {wa?.lastError && <p className="text-sm text-danger">{wa.lastError}</p>}
              <p className="text-sm text-muted">Reliez votre numéro WhatsApp Business avec votre compte Facebook. Vous gardez l&apos;application et vos conversations sur votre téléphone.</p>
              <WhatsappLink label={wa ? "Relier à nouveau" : "Connecter WhatsApp"} />
              <Pending p="whatsapp" />
            </div>
          )}
        </Card>

        <Card title={<span className="flex items-center gap-2"><BrandIcon brand="call" size={22} /> Téléphone et agent vocal</span>} actions={<Status c={tel} />}>
          {telWait ? (
            <div className="space-y-2 text-sm">
              <p className="font-semibold tabular-nums">{tel.label}</p>
              <p className="text-xs text-muted">L&apos;opérateur vérifie vos documents. Vous serez prévenu dès que ce numéro est prêt. Ne le communiquez pas encore.</p>
              <Disconnect p="phone" />
            </div>
          ) : telOn ? (
            <div className="space-y-3 text-sm">
              <p>
                Numéro de l&apos;entreprise : <span className="font-semibold tabular-nums">{tel.label}</span>
              </p>
              <div>
                <p className="mb-1 text-xs font-medium text-ink-2">Renvoyer votre portable vers ce numéro (tapez le code puis appelez) :</p>
                <ul className="space-y-1">
                  {forwardingCodes(tel.label ?? "").map((f) => (
                    <li key={f.code} className="flex items-center justify-between gap-2 rounded-md bg-soft px-2 py-1 text-xs">
                      <span>{f.label}</span>
                      <code className="font-mono">{f.code}</code>
                    </li>
                  ))}
                </ul>
              </div>
              <ActionForm action={saveVoiceAction} className="space-y-2">
                <Field label="Message d'accueil (facultatif)" name="greeting" defaultValue={telCfg.greeting ?? ""} maxLength={300} placeholder="Bonjour, vous êtes bien chez…" />
                <label className="flex items-center gap-2 text-sm">
                  <input type="checkbox" name="voiceAgent" value="1" defaultChecked={telCfg.voiceAgent !== false} /> L&apos;agent vocal pose les questions utiles (nom, objet, adresse, urgence)
                </label>
              </ActionForm>
              <Disconnect p="phone" />
            </div>
          ) : (
            <div className="space-y-3">
              {tel?.lastError && <p className="rounded-lg bg-danger-soft px-3 py-2 text-xs text-danger">{tel.lastError}</p>}
              <p className="text-sm text-muted">BTP IA vous attribue un numéro. Renvoyez votre portable dessus quand vous ne pouvez pas décrocher : l&apos;agent vocal parle avec l&apos;appelant, prend le message et le range dans la boîte de réception. Les SMS y arrivent aussi.</p>
              <Pending p="phone" />
              {phoneReady && <>
              <details className="rounded-lg border border-line p-3">
                <summary className="cursor-pointer text-sm font-medium">Demander mon numéro</summary>
                <p className="mt-2 text-xs text-muted">La loi demande à l&apos;opérateur (Telnyx) de vérifier qui utilise un numéro français. Vos documents lui sont transmis et ne sont pas gardés dans BTP IA.</p>
                <ActionForm action={requestPhoneAction} submit="Envoyer ma demande" className="mt-3">
                  <div className="grid gap-3 sm:grid-cols-2">
                    <Field label="Prénom du dirigeant" name="firstName" autoComplete="given-name" required />
                    <Field label="Nom du dirigeant" name="lastName" autoComplete="family-name" required />
                    <Field label="Raison sociale" name="company" defaultValue={ask?.company} required />
                    <Field label="Nom commercial" name="tradeName" defaultValue={ask?.tradeName} required />
                    <Field label="SIRET" name="siret" defaultValue={ask?.siret} inputMode="numeric" required />
                    <Field label="Code NAF (APE)" name="naf" placeholder="43.22A" required />
                    <Field label="Rue et numéro" name="street" defaultValue={ask?.street} className="sm:col-span-2" required />
                    <Field label="Code postal" name="postalCode" defaultValue={ask?.postalCode} inputMode="numeric" required />
                    <Field label="Ville" name="city" defaultValue={ask?.city} required />
                    <Field label="Téléphone" name="phone" type="tel" defaultValue={ask?.phone} required />
                    <Field label="Email" name="email" type="email" defaultValue={ask?.email} required />
                    <Field label="Extrait Kbis ou avis de situation" name="kbis" type="file" accept="application/pdf,image/jpeg,image/png" required />
                    <Field label="Justificatif d'adresse de moins de 3 mois" name="proof" type="file" accept="application/pdf,image/jpeg,image/png" hint="PDF, JPG ou PNG, 4 Mo au total" required />
                  </div>
                </ActionForm>
              </details>
              <details className="rounded-lg border border-line p-3">
                <summary className="cursor-pointer text-sm font-medium">J&apos;ai déjà un numéro réservé par BTP IA</summary>
                <ActionForm action={attachPhoneAction} submit="Relier ce numéro" className="mt-3">
                  <Field label="Numéro" name="number" type="tel" placeholder="+33…" required />
                </ActionForm>
              </details>
              </>}
            </div>
          )}
        </Card>

        <Card title={<span className="flex items-center gap-2"><BrandIcon brand="google" size={22} /> Avis Google</span>} actions={<Status c={reviews} />}>
          {reviews ? (
            <div className="space-y-2 text-sm">
              <p className="font-medium">{reviews.label}</p>
              <p className="text-xs text-muted">Dernière relève : {reviews.lastSyncAt ? dateTimeFr(reviews.lastSyncAt) : "pas encore"}{reviews.lastError ? ` · ${reviews.lastError}` : ""}</p>
              <p><Link href="/avis" className="underline">Voir les avis et les réglages</Link></p>
              <Disconnect p="google_business" />
            </div>
          ) : (
            <div className="space-y-2">
              <p className="text-sm text-muted">Reliez la fiche de l&apos;entreprise sur Google Maps : les avis arrivent dans BTP IA et l&apos;IA prépare vos réponses.</p>
              <ConnectLink p="google_business" brand="google" label="Relier ma fiche Google" />
              <Pending p="google_business" />
            </div>
          )}
        </Card>

        <Card title={<span className="flex items-center gap-2"><BrandIcon brand="facebook" size={22} /><BrandIcon brand="instagram" size={22} /><BrandIcon brand="linkedin" size={22} /> Réseaux sociaux</span>} actions={<Badge tone={meta?.status === "error" || linkedin?.status === "error" ? "red" : meta || linkedin ? "green" : "gray"}>{meta?.status === "error" || linkedin?.status === "error" ? "À reconnecter" : meta && linkedin ? "Connectés" : meta ? "Facebook connecté" : linkedin ? "LinkedIn connecté" : "Non connecté"}</Badge>}>
          <div className="space-y-2 text-sm">
            <p className="text-muted">Vos publications préparées à l&apos;avance avec les photos de chantier. Reliez vos pages pour qu&apos;elles partent toutes seules à l&apos;heure choisie.</p>
            <p><Link href="/publications" className="underline">Relier mes pages et voir mes publications</Link></p>
          </div>
        </Card>

        <Card title={<span className="flex items-center gap-2"><BrandIcon brand="einvoice" size={22} /> Facture électronique</span>} actions={<Status c={einv} />}>
          {einv ? (
            <div className="space-y-2 text-sm">
              <p>
                Plateforme agréée : <span className="font-medium">{einv.label}</span>
              </p>
              <p className="text-xs text-muted">Bouton « Déposer sur la plateforme » sur chaque facture émise. Le suivi (reçue, acceptée, refusée, payée) se met à jour tout seul.</p>
              <Disconnect p="einvoice" />
            </div>
          ) : (
            <details>
              <summary className="cursor-pointer text-sm text-muted">Renseignez les accès API fournis par votre plateforme agréée (norme AFNOR XP Z12-013).</summary>
              <ActionForm action={connectEInvoiceAction} submit="Tester et connecter" className="mt-3 grid gap-3 sm:grid-cols-2">
                <Field label="Nom de la plateforme" name="platform" required className="sm:col-span-2" />
                <Field label="Adresse de l'API" name="baseUrl" type="url" placeholder="https://api.plateforme.fr" required className="sm:col-span-2" />
                <Field label="Adresse du jeton (OAuth2)" name="tokenUrl" type="url" required className="sm:col-span-2" />
                <Field label="Identifiant client" name="clientId" required autoComplete="off" />
                <Field label="Secret client" name="clientSecret" type="password" required autoComplete="new-password" />
                <Field label="Chemin des flux" name="flowsPath" placeholder="/v1/flows" />
                <Field label="Portée (scope)" name="scope" />
              </ActionForm>
            </details>
          )}
        </Card>
      </div>
    </>
  );
}
