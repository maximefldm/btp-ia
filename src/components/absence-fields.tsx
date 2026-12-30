"use client";

import { useState } from "react";
import { ABSENCE_TYPE } from "@/lib/format";
import { FileInput } from "./file-input";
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
