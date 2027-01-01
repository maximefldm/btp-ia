"use client";
import { useState } from "react";
import { saveReviewSettingsAction } from "@/app/_actions/reviews";
import { ActionForm } from "./action-form";
import { Field, TextArea } from "./ui";

type Mode = "off" | "good" | "all";
const MODES: { value: Mode; label: string; detail: string }[] = [
  { value: "good", label: "Répondre seul aux bons avis", detail: "4 et 5 étoiles : publié sans vous demander. 3 étoiles et moins : vous validez." },
  { value: "off", label: "Je relis tout", detail: "L'IA prépare chaque réponse, vous la publiez." },
  { value: "all", label: "Répondre seul à tous les avis", detail: "Même aux mauvais. Une réponse maladroite reste visible de tous." },
];
const SCOPE: Record<Mode, string> = { off: "", good: "aux avis de 4 et 5 étoiles", all: "à tous les avis, y compris négatifs" };

export function ReviewSettings({ locations, selected, auto, accepted, signature, guidance, ai }: { locations: { name: string; title: string; address: string | null; verified: boolean }[]; selected: string[]; auto: Mode; accepted: { mode: Mode; locations: string[] } | null; signature: string; guidance: string; ai: boolean }) {
  const [mode, setMode] = useState<Mode>(auto);
  const [picked, setPicked] = useState(selected);
  const rank = { off: 0, good: 1, all: 2 };
  const covered = !!accepted && rank[accepted.mode] >= rank[mode] && picked.every((p) => accepted.locations.includes(p));
  const names = locations.filter((l) => picked.includes(l.name)).map((l) => l.title);
  return (
    <ActionForm action={saveReviewSettingsAction} className="space-y-4">
      {locations.length > 1 ? (
        <fieldset>
          <legend className="mb-1.5 text-xs font-medium text-ink-2">Fiches à suivre</legend>
          <div className="max-h-60 space-y-2 overflow-y-auto">
            {locations.map((l) => (
              <label key={l.name} className="flex items-start gap-2 text-sm">
                <input type="checkbox" name="selected" value={l.name} checked={picked.includes(l.name)} onChange={(e) => setPicked(e.target.checked ? [...picked, l.name] : picked.filter((x) => x !== l.name))} className="mt-1" />
                <span className="min-w-0">{l.title}<span className="block text-xs text-muted">{[l.address, !l.verified && "pas encore validée par Google"].filter(Boolean).join(" · ")}</span></span>
              </label>
            ))}
          </div>
        </fieldset>
      ) : locations.map((l) => <input key={l.name} type="hidden" name="selected" value={l.name} />)}
      <fieldset>
        <legend className="mb-1.5 text-xs font-medium text-ink-2">Qui publie les réponses ?</legend>
        <div className="space-y-2">
          {MODES.map((m) => (
            <label key={m.value} className={`flex items-start gap-2 text-sm ${!ai && m.value !== "off" ? "opacity-50" : ""}`}>
              <input type="radio" name="auto" value={m.value} checked={mode === m.value} disabled={!ai && m.value !== "off"} onChange={() => setMode(m.value)} className="mt-1" />
              <span>{m.label}<span className="block text-xs text-muted">{m.detail}</span></span>
            </label>
          ))}
        </div>
        {!ai && <p className="mt-2 text-xs text-muted">Les réponses automatiques s&apos;ouvriront avec l&apos;activation de l&apos;assistant IA.</p>}
      </fieldset>
      {mode !== "off" && !covered && (
        <label className="flex items-start gap-2 rounded-lg border border-line bg-soft p-3 text-sm">
          <input type="checkbox" name="consent" value="1" required className="mt-1" />
          <span>J&apos;autorise BTP IA à publier en mon nom, sans me demander à chaque fois, des réponses rédigées par l&apos;IA {SCOPE[mode]} de {names.length ? names.join(", ") : "la fiche choisie"}. Je peux arrêter à tout moment.</span>
        </label>
      )}
      {mode !== "off" && <p className="text-xs text-muted">Seulement pour les avis reçus après votre accord. Litige, danger, argent à rendre : l&apos;IA vous laisse toujours la main.</p>}
      <Field label="Signature des réponses" name="signature" defaultValue={signature} maxLength={120} placeholder="Marc, Toitures Durand" />
      <TextArea label="Consignes pour l'IA (facultatif)" name="guidance" rows={3} defaultValue={guidance} maxLength={1000} placeholder="Avis négatif : proposer de me rappeler au 06…" />
    </ActionForm>
  );
}
