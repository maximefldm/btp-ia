"use client";
import { useState, useTransition } from "react";
import type { SigningView } from "@/server/services/signing";
import { refuseQuoteAction, renewQuoteAction, sendCodeAction, signQuoteAction, withdrawQuoteAction } from "@/app/_actions/signing";
import type { ActionState } from "@/lib/forms";
import { dateFr, dateTimeFr, euros } from "@/lib/format";
import { payDepositAction } from "@/app/_actions/payments";
import { ActionForm } from "./action-form";
import { SignaturePad } from "./signature-pad";
import { Button, Card, Field, TextArea } from "./ui";

const LABEL: Record<string, string> = { email: "par email", sms: "par SMS" };

/** Réponse du client à un devis : signer, refuser, demander une mise à jour, se rétracter. Lien personnel et espace client. */
export function QuoteSigning({ view: v, token }: { view: SigningView; token: string }) {
  const hidden = <input type="hidden" name="token" value={token} />;
  const contact = [v.company.phone, v.company.email].filter(Boolean).join(" ou ");
  if (v.late)
    return (
      <Card title="Ce devis n'est plus valable">
        <p className="text-sm">Sa date de validité est passée le {dateFr(v.quote.validUntil)}. L&apos;entreprise peut le mettre à jour, avec les mêmes prix ou des prix révisés.</p>
        {v.asked ? <p className="mt-3 text-sm font-medium text-ok">Votre demande est transmise à l&apos;entreprise.</p> : <ActionForm action={renewQuoteAction} submit="Demander une mise à jour">{hidden}</ActionForm>}
      </Card>
    );
  if (v.quote.status === "sent") {
    const blocked = !v.channels.length && !v.account;
    return (
      <>
        <Card title="Signer le devis">
          {blocked ? (
            <p className="text-sm">La signature en ligne n&apos;est pas encore activée par l&apos;entreprise. {contact ? `Contactez-la : ${contact}.` : "Contactez-la directement."}</p>
          ) : (
            <ActionForm action={signQuoteAction} submit={v.consumer ? "Signer, avec obligation de paiement" : "Signer le devis"} className="space-y-4">
              {hidden}
              <input type="hidden" name="sha256" value={v.sha256 ?? ""} />
              <Field label="Nom et prénom" name="name" required minLength={3} maxLength={120} autoComplete="name" />
              <SignaturePad />
              {v.channels.length > 0 && <Code channels={v.channels} token={token} />}
              <div className="space-y-3 text-sm">
                <label className="flex items-start gap-2">
                  <input type="checkbox" name="consent" value="1" required className="mt-1 shrink-0" />
                  <span>Bon pour accord : j&apos;accepte ce devis de {euros(v.quote.totalTtcCents)}{v.vatExempt ? "" : " TTC"} et ses conditions.</span>
                </label>
                {v.consumer && (
                  <>
                    <label className="flex items-start gap-2">
                      <input type="checkbox" name="earlyStart" value="1" className="mt-1 shrink-0" />
                      <span>Je demande que les travaux puissent commencer avant la fin du délai de rétractation (facultatif). Si je change d&apos;avis, je paierai la partie déjà faite.</span>
                    </label>
                    <p>Vous avez 14 jours pour changer d&apos;avis, sans donner de raison. Les règles et le formulaire sont à la fin du devis.</p>
                  </>
                )}
              </div>
              <p className="text-xs text-muted">Votre nom, votre signature, la date, votre adresse IP et votre appareil sont enregistrés comme preuve, et transmis à {v.company.name}.</p>
            </ActionForm>
          )}
        </Card>
        <Card title="Refuser">
          <ActionForm action={refuseQuoteAction} submit="Refuser le devis" variant="danger">
            {hidden}
            <TextArea label="Motif (facultatif)" name="reason" rows={2} maxLength={1000} />
          </ActionForm>
        </Card>
      </>
    );
  }
  const s = v.signed, d = v.deposit;
  const deposit = d && (
    <Card title={d.paid ? "Acompte réglé" : `Acompte de ${d.percent} %`}>
      {d.paid ? <p className="text-sm">Merci, votre acompte de <strong>{euros(d.cents)}</strong> est bien reçu.</p> : (
        <>
          <p className="text-3xl font-semibold tabular-nums">{euros(d.cents)}</p>
          {d.from ? <p className="mt-2 text-sm">À payer à partir du <strong>{dateFr(d.from)}</strong>. La loi vous laisse 7 jours avant tout paiement : vous recevrez le lien par email ce jour-là.</p>
            : <ActionForm action={payDepositAction} submit={`Payer ${euros(d.cents)}`} className="mt-3">{hidden}<p className="text-sm">Par carte ou par virement, sans frais en plus. La facture d&apos;acompte vous est remise.</p></ActionForm>}
        </>
      )}
    </Card>
  );
  if (s?.status === "withdrawn")
    return (
      <Card title="Contrat annulé">
        <p className="text-sm">Votre rétractation a été enregistrée le <strong>{dateTimeFr(s.withdrawnAt)}</strong>. L&apos;entreprise est prévenue. Les sommes déjà versées doivent vous être remboursées au plus tard dans les 14 jours.</p>
        <p className="mt-2 text-sm">{s.ackSent ? "Un accusé de réception vous a été envoyé par email." : "L'accusé de réception n'a pas pu partir par email : gardez une capture de cette page."}</p>
      </Card>
    );
  if (s && v.quote.status === "accepted")
    return (
      <>
        <Card title="Devis signé">
          <p className="text-sm">Signé le <strong>{dateTimeFr(s.at)}</strong> par <strong>{s.name}</strong>. L&apos;entreprise est prévenue.{s.copySent && " Votre exemplaire vous a été envoyé par email."}</p>
          <a href={`/api/devis/${token}?download=1`} className="press mt-3 inline-block rounded-lg bg-brand px-3.5 py-2 text-sm font-medium text-white">Télécharger mon exemplaire</a>
        </Card>
        {deposit}
        {s.withdrawalUntil && (
          <Card title="Changer d'avis">
            {s.canWithdraw ? (
              <>
                <p className="text-sm">Vous pouvez renoncer à ce contrat jusqu&apos;au <strong>{dateFr(s.withdrawalUntil)}</strong> inclus, sans donner de raison.</p>
                <details className="mt-3 rounded-lg border border-line-2 p-3">
                  <summary className="cursor-pointer text-sm font-medium">Renoncer au contrat ici</summary>
                  <ActionForm action={withdrawQuoteAction} submit="Confirmer la rétractation" variant="danger" className="mt-3 space-y-3">
                    {hidden}
                    <p className="text-sm">Je notifie ma rétractation du contrat portant sur le devis {v.quote.number}, « {v.quote.title} », signé le {dateFr(s.at)}.</p>
                    <Field label="Nom et prénom" name="name" required maxLength={120} defaultValue={s.name} autoComplete="name" />
                    <Field label="Email pour l'accusé de réception" name="email" type="email" required maxLength={200} autoComplete="email" />
                  </ActionForm>
                </details>
              </>
            ) : (
              <p className="text-sm">Le délai de 14 jours est passé depuis le {dateFr(s.withdrawalUntil)}. {contact && `Une question ? Contactez l'entreprise : ${contact}.`}</p>
            )}
          </Card>
        )}
      </>
    );
  return (
    <>
    <Card>
      <p className="text-sm">
        {v.quote.status === "accepted" ? `Devis accepté le ${dateTimeFr(v.quote.acceptedAt)}.` : v.quote.status === "refused" ? `Devis refusé le ${dateTimeFr(v.quote.refusedAt)}.` : "Ce devis n'attend plus de réponse."}
        {contact && ` Une question ? Contactez l'entreprise : ${contact}.`}
      </p>
    </Card>
    {deposit}
    </>
  );
}

function Code({ channels, token }: { channels: SigningView["channels"]; token: string }) {
  const [state, setState] = useState<ActionState>(null);
  const [sent, setSent] = useState(false);
  const [pending, start] = useTransition();
  const ask = (channel: string) =>
    start(async () => {
      const r = await sendCodeAction(token, channel).catch(() => ({ error: "Connexion perdue. Réessayez." }));
      setState(r);
      if (r && !r.error) setSent(true);
    });
  return (
    <fieldset className="min-w-0 rounded-lg border border-line-2 p-3">
      <legend className="px-1 text-xs font-medium text-ink-2">Code de confirmation</legend>
      <div className="flex flex-wrap gap-2">
        {channels.map((c) => (
          <Button key={c.channel} type="button" disabled={pending} onClick={() => ask(c.channel)}>
            {pending ? "Envoi…" : `${sent ? "Renvoyer un code" : "Recevoir mon code"} ${channels.length > 1 || sent ? LABEL[c.channel] : `${LABEL[c.channel]} (${c.to})`}`}
          </Button>
        ))}
      </div>
      <p role="status" className="mt-2 text-sm text-ok empty:hidden">{state?.error ? "" : state?.ok}</p>
      {state?.error && <p role="alert" className="mt-2 text-sm text-danger">{state.error}</p>}
      <Field label="Code à 6 chiffres" name="code" required inputMode="numeric" autoComplete="one-time-code" pattern="[0-9 ]{6,7}" maxLength={7} className="mt-3 max-w-44" />
    </fieldset>
  );
}

/** Contrôle d'un exemplaire reçu : son empreinte est calculée dans le navigateur, le fichier n'est envoyé nulle part. */
export function CheckSigned({ sha256 }: { sha256: string }) {
  const [ok, setOk] = useState<boolean | null>(null);
  return (
    <div>
      <label className="block text-sm">
        <span className="mb-1 block text-xs font-medium text-ink-2">Vérifier un exemplaire reçu</span>
        <input
          type="file"
          accept="application/pdf"
          className="block w-full text-sm"
          onChange={async (e) => {
            const f = e.target.files?.[0];
            if (!f) return setOk(null);
            const h = new Uint8Array(await crypto.subtle.digest("SHA-256", await f.arrayBuffer()));
            setOk([...h].map((b) => b.toString(16).padStart(2, "0")).join("") === sha256);
          }}
        />
      </label>
      <p role="status" className={ok ? "mt-2 text-sm text-ok" : "mt-2 text-sm text-danger empty:hidden"}>{ok === null ? null : ok ? "Identique au devis signé : rien n'a été modifié." : "Différent du devis signé : ce fichier n'est pas l'exemplaire d'origine."}</p>
    </div>
  );
}
