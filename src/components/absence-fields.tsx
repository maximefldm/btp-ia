"use client";

import { useState } from "react";
import { ABSENCE_TYPE } from "@/lib/format";
import { FileInput } from "./file-input";
import { dayChoices } from "@/lib/ask-quick";
import { Asks } from "./asks";
import { Field, Select } from "./ui";

export function ProofInput({ label = "Justificatif (photo ou PDF)", required }: { label?: string; required?: boolean }) {
  return <FileInput label={label} name="proof" required={required} />;
}

/** Champs d'une absence : un arrêt maladie demande un justificatif, jamais de motif. */
export function AbsenceFields({ mine, now }: { mine: boolean; now?: { type: string; startDate: string; endDate: string; reason: string | null } }) {
  const [type, setType] = useState(now?.type ?? "leave");
  const [from, setFrom] = useState(now?.startDate ?? "");
  const [to, setTo] = useState(now?.endDate ?? "");
  const days = from && to ? Math.round((Date.parse(to) - Date.parse(from)) / 86_400_000) + 1 : 0;
  const sick = type === "sick";
  return (
    <>
      <Select label="Type" name="type" value={type} onChange={(e) => setType(e.target.value)} options={Object.entries(ABSENCE_TYPE).filter(([v]) => !now || (v === "sick") === (now.type === "sick")).map(([value, label]) => ({ value, label }))} />
      <div className="grid grid-cols-2 gap-2">
        <Field label="Du" name="startDate" type="date" required value={from} onChange={(e) => { setFrom(e.target.value); if (to && to < e.target.value) setTo(e.target.value); }} />
        <Field label="Au" name="endDate" type="date" min={from || undefined} value={to} onChange={(e) => setTo(e.target.value)} />
      </div>
      {days > 0 && <p className="text-[13px] text-ink-2">{days === 1 ? "1 jour" : `${days} jours, week-ends compris`}</p>}
      {!sick && <Field label="Motif (facultatif)" name="reason" maxLength={500} defaultValue={now?.reason ?? ""} />}
      {sick && mine && <ProofInput label="Justificatif (photo ou PDF, sous 48 h)" />}
      {mine && <p className="text-xs text-muted">{sick ? "Votre responsable est prévenu tout de suite. N'indiquez pas la raison médicale." : "Votre responsable doit accepter votre demande."}</p>}
    </>
  );
}

function AbsenceDates() {
  const [from, setFrom] = useState(""), [to, setTo] = useState("");
  const days = from ? Math.round((Date.parse(to && to >= from ? to : from) - Date.parse(from)) / 86_400_000) + 1 : 0;
  return (
    <>
      <Field label="Du" name="startDate" type="date" required value={from} onChange={(e) => { setFrom(e.target.value); if (to && to < e.target.value) setTo(e.target.value); }} />
      <Field label="Au" name="endDate" type="date" min={from || undefined} value={to} onChange={(e) => setTo(e.target.value)} />
      {days > 0 && <p aria-live="polite" className="text-[15px] text-ink-2 sm:col-span-2">{days === 1 ? "1 jour" : `${days} jours, week-ends compris`}</p>}
    </>
  );
}

/** Nouvelle absence, une question à la fois. */
export function AbsenceAsks({ mine, people, me, submit }: { mine: boolean; people: { value: string; label: string }[]; me?: string; submit: string }) {
  const types = Object.entries(ABSENCE_TYPE).map(([value, label]) => ({ value, label }));
  return (
    <Asks submit={submit} asks={[
      ...(people.length ? [{ q: "Qui sera absent ?", bare: true, quick: [{ name: "workerId", options: people.slice(0, 8), only: people.length <= 8, go: true }], fields: <Select label="Intervenant" name="workerId" defaultValue={me} options={people} /> }] : []),
      { q: "Pour quelle raison ?", bare: true, quick: [{ name: "type", options: types, only: true, go: true }], fields: <Select label="Type" name="type" defaultValue="leave" options={types} /> },
      { q: "Du quand au quand ?", why: "Pour un seul jour, la première date suffit.", quick: [{ name: "startDate", options: dayChoices() }], fields: <AbsenceDates /> },
      { q: "Un mot à ajouter ?", why: mine ? "Votre responsable doit accepter votre demande." : "Rien n'est obligatoire.", bare: true, when: { name: "type", is: types.map((t) => t.value).filter((t) => t !== "sick") }, fields: <Field label="Motif (facultatif)" name="reason" maxLength={500} /> },
      ...(mine ? [{ q: "Avez-vous votre arrêt de travail ?", why: "Une photo suffit, sous 48 h. Votre responsable est prévenu tout de suite. N'indiquez pas la raison médicale.", bare: true, when: { name: "type", is: ["sick"] }, fields: <ProofInput label="Justificatif (photo ou PDF, sous 48 h)" /> }] : []),
    ]} />
  );
}
