"use client";
import { useEffect, useRef } from "react";
import { Sparkles } from "lucide-react";
import { ActionForm } from "./action-form";
import { saveAiConsentAction } from "@/app/_actions/ai";

/** Accord demandé avant le premier envoi de données à une IA extérieure (règle 5.1.2 d'Apple). */
export function AiConsent({ providers }: { providers: { name: string; use: string }[] }) {
  const box = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    // Page gardée hors ligne : la réponse ne pourrait pas être enregistrée, la question attend le réseau.
    if (navigator.onLine && !box.current?.open) box.current?.showModal();
  }, []);
  return (
    <dialog ref={box} aria-labelledby="ai-consent" onCancel={(e) => e.preventDefault()} className="m-auto w-[min(26rem,calc(100vw-2rem))] rounded-card border border-line-2 bg-paper p-5 text-ink backdrop:bg-black/70">
      <span aria-hidden className="tile inline-flex h-10 w-10 items-center justify-center rounded-lg"><Sparkles size={20} /></span>
      <h2 id="ai-consent" className="mt-3 text-lg font-semibold">Autoriser l&apos;assistant IA ?</h2>
      <p className="mt-2 text-sm">Pour vous répondre, il envoie votre demande et les données utiles (textes, photos, documents, voix) à :</p>
      <ul className="mt-2 list-disc space-y-1 pl-5 text-sm">{providers.map((p) => <li key={p.name}><b className="font-semibold">{p.name}</b> : {p.use}</li>)}</ul>
      <p className="mt-2 text-sm">Sans votre accord, le reste de l&apos;application marche normalement. Vous pouvez changer d&apos;avis dans Sécurité du compte. <a href="/confidentialite" className="text-accent underline">Confidentialité</a></p>
      <div className="mt-2 flex flex-wrap gap-2">
        <ActionForm action={saveAiConsentAction} submit="Autoriser"><input type="hidden" name="consent" value="yes" /></ActionForm>
        <ActionForm action={saveAiConsentAction} submit="Ne pas autoriser" variant="secondary"><input type="hidden" name="consent" value="no" /></ActionForm>
      </div>
    </dialog>
  );
}
