"use client";
import { useActionState } from "react";
import { sharePassportAction, type ShareState } from "@/app/_actions/twin";
import { Check } from "./check";
import { CopyButton } from "./copy-button";
import { Field } from "./ui";

/** Lien du passeport : montré une seule fois, avec un QR code à coller dans le tableau électrique ou le local technique. */
export function SharePassport({ id, linked, sharedWith, content }: { id: string; linked: boolean; sharedWith: string | null; content: { works: string[]; equipment: number; events: number; documents: string[] } }) {
  const [state, action, pending] = useActionState<ShareState, FormData>(sharePassportAction, null);
  const nothing = !content.works.length && !content.equipment && !content.events;
  return (
    <div className="space-y-3 text-sm">
      {state?.url && (
        <div role="status" className="rounded-lg border border-ok-line bg-ok-soft p-3">
          <p className="mb-2 font-semibold">Lien prêt, affiché une seule fois</p>
          <p className="mb-2 break-all">{state.url}</p>
          <div className="flex flex-wrap items-center gap-3">
            <CopyButton text={state.url} label="Copier le lien" />
            <a href={state.qr} download="passeport-qr.png" className="press rounded-lg border border-line bg-paper px-3 py-1.5">Télécharger le QR code</a>
          </div>
          {/* eslint-disable-next-line @next/next/no-img-element -- image fabriquée à l'instant */}
          <img src={state.qr} alt="QR code du passeport" width={160} height={160} className="mt-3 rounded-lg bg-white p-1" />
        </div>
      )}
      <details>
        <summary className="cursor-pointer font-medium text-accent">Ce que la personne verra</summary>
        <ul className="mt-2 list-disc space-y-0.5 pl-5">
          <li>{content.works.length ? `Chantiers terminés ou reçus : ${content.works.join(", ")}` : "Aucun chantier terminé pour le moment"}</li>
          <li>{content.equipment} équipement(s) et {content.events} ligne(s) de la vie du bâtiment</li>
          <li>{content.documents.length ? `Documents déjà remis : ${content.documents.join(", ")}` : "Aucun document : seuls ceux d'un dossier de fin de chantier déjà remis sont transmis"}</li>
          <li>Jamais de prix, de marge ni de note interne</li>
        </ul>
      </details>
      <form action={action} className="space-y-2">
        <input type="hidden" name="id" value={id} />
        <Field label="Remis à" name="sharedWith" required maxLength={200} defaultValue={sharedWith ?? ""} />
        <Check name="confirm" label="J'ai relu ce que la personne verra." />
        <button name="action" value="share" disabled={pending || nothing} className="press rounded-lg bg-brand px-3.5 py-2 font-medium text-white disabled:opacity-50">{pending ? "Un instant…" : linked ? "Créer un nouveau lien" : "Créer le lien"}</button>
        {nothing && <p>Rien à transmettre pour le moment.</p>}
        {linked && <p className="text-[13px] text-ink-2">Le lien actuel sera coupé.</p>}
      </form>
      {linked && <form action={action}><input type="hidden" name="id" value={id} /><button name="action" value="revoke" disabled={pending} className="press rounded-lg border border-danger-line px-3.5 py-2 font-medium text-danger">Couper le lien</button></form>}
      {state?.error && <p role="alert" className="text-danger">{state.error}</p>}
      {state?.ok && <p role="status" className="text-ok">{state.ok}</p>}
      <p className="text-[13px] text-ink-2">Lien valable un an, à transmettre vous-même. Toute personne qui l&apos;a peut lire le passeport.</p>
    </div>
  );
}
