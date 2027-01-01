"use client";
import { ActionForm } from "./action-form";
import { saveTrustAction } from "@/app/_actions/ai";
import { TRUST_LABELS, type AssistantTrust, type TrustKey } from "@/lib/assistant-trust";

/** Première ouverture de l'assistant, puis Paramètres : ce qu'il fait seul et ce qu'il fait valider. */
export function AssistantTrustForm({ groups, trust, onSaved, submit = "Enregistrer" }: { groups: TrustKey[]; trust?: AssistantTrust; onSaved?: () => void; submit?: string }) {
  return (
    <ActionForm
      submit={submit}
      action={async (prev, fd) => {
        const res = await saveTrustAction(prev, fd);
        if (!res?.error) onSaved?.();
        return res;
      }}
    >
      <div className="space-y-3">
        {groups.map((k) => (
          <fieldset key={k} className="rounded-xl border border-line p-3">
            <legend className="sr-only">{TRUST_LABELS[k].label}</legend>
            <div className="text-base font-semibold" aria-hidden>{TRUST_LABELS[k].label}</div>
            <div className="text-sm text-ink-2">{TRUST_LABELS[k].hint}</div>
            <div className="mt-2 grid grid-cols-2 gap-2 text-sm font-medium">
              {([["auto", "Le fait tout de suite"], ["ask", "Me demande avant"]] as const).map(([v, label]) => (
                <label key={v} className="flex min-h-12 cursor-pointer items-center justify-center rounded-lg border border-line-2 px-2 text-center has-checked:border-brand has-checked:bg-brand has-checked:text-white has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-accent">
                  <input type="radio" name={k} value={v} defaultChecked={(trust?.[k] ?? TRUST_LABELS[k].preset) === v} className="sr-only" />
                  {label}
                </label>
              ))}
            </div>
          </fieldset>
        ))}
      </div>
      <p className="mt-3 text-sm text-ink-2">Il vous demande toujours avant de supprimer, d&apos;écrire à un client, d&apos;envoyer un devis ou une facture, ou d&apos;enregistrer un paiement.</p>
    </ActionForm>
  );
}
