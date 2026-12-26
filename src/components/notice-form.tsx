"use client";
import { useState } from "react";
import { sendNoticeAction } from "@/app/_actions/billing";
import { ActionForm } from "./action-form";
import { Field } from "./ui";

/** Réglages de la lettre, aperçu, puis envoi. L'aperçu et l'envoi utilisent les mêmes valeurs. */
export function NoticeForm({ id, pro, deadline, email, canEmail, today }: { id: string; pro: boolean; deadline: number; email: string; canEmail: boolean; today: string }) {
  const [days, setDays] = useState(String(deadline));
  const [penalties, setPenalties] = useState(true);
  const [extra, setExtra] = useState("");
  const [channel, setChannel] = useState<"registered" | "email" | "hand">("registered");
  const url = `/api/invoices/${id}/notice?${new URLSearchParams({ deadlineDays: days, penalties: penalties ? "1" : "0", extra, channel })}`;
  const field = "mt-1 w-full rounded-lg border border-line-2 bg-paper px-3 py-2 text-sm";
  return (
    <ActionForm action={sendNoticeAction} submit={channel === "email" ? "Envoyer la mise en demeure" : "Enregistrer l'envoi"} className="space-y-5">
      <input type="hidden" name="id" value={id} />
      <fieldset className="space-y-3">
        <legend className="mb-2 text-sm font-semibold">1. Relire la lettre</legend>
        <label className="block text-sm font-medium">Délai laissé au client (jours)<input name="deadlineDays" type="number" min={8} max={60} required value={days} onChange={(e) => setDays(e.target.value)} className={field} /></label>
        {pro && <label className="flex items-start gap-2 text-sm"><input type="checkbox" name="penalties" value="1" checked={penalties} onChange={(e) => setPenalties(e.target.checked)} className="mt-0.5" /> Réclamer aussi les pénalités de retard et les 40 €</label>}
        <label className="block text-sm font-medium">Ajouter une précision (facultatif)<textarea name="extra" rows={3} maxLength={1500} value={extra} onChange={(e) => setExtra(e.target.value)} className={field} /></label>
        <div className="flex flex-wrap gap-2">
          <a href={url} target="_blank" rel="noopener" className="press rounded-lg border border-line-2 bg-paper px-3.5 py-2 text-sm font-medium">Voir la lettre</a>
          <a href={`${url}&download=1`} className="press rounded-lg border border-line-2 bg-paper px-3.5 py-2 text-sm">Télécharger pour imprimer</a>
        </div>
      </fieldset>
      <fieldset className="space-y-3">
        <legend className="mb-2 text-sm font-semibold">2. L&apos;envoyer</legend>
        {([["registered", "Recommandé avec accusé de réception", "La preuve la plus solide. Imprimez la lettre, signez-la, postez-la, puis notez l'envoi ici."], ["email", "Email", canEmail ? "Part tout de suite de votre boîte mail. Preuve plus fragile." : "Reliez d'abord votre boîte mail dans les paramètres."], ["hand", "Remise en main propre", "Faites signer et dater un double par le client."]] as const).map(([v, l, h]) => (
          <label key={v} className="flex items-start gap-2 text-sm"><input type="radio" name="channel" value={v} checked={channel === v} disabled={v === "email" && !canEmail} onChange={() => setChannel(v)} className="mt-0.5" /><span><span className="font-medium">{l}</span><span className="block text-muted">{h}</span></span></label>
        ))}
        {channel === "email" ? <Field label="Email du client" name="to" type="email" required defaultValue={email} /> : <Field label={channel === "registered" ? "Date d'envoi" : "Date de remise"} name="sentOn" type="date" max={today} defaultValue={today} required />}
        {channel === "registered" && <Field label="Numéro de suivi" name="trackingNumber" maxLength={40} />}
        <label className="flex items-start gap-2 text-sm"><input type="checkbox" required className="mt-0.5" /> {channel === "email" ? "J'ai relu la lettre et je confirme l'envoi" : "J'ai relu la lettre et elle est bien partie"}</label>
      </fieldset>
    </ActionForm>
  );
}
