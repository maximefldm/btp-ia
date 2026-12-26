"use client";

import { useState } from "react";
import { ABSENCE_TYPE } from "@/lib/format";
import { FileInput } from "./file-input";
import { Field, Select } from "./ui";

export function ProofInput({ label = "Justificatif (photo ou PDF)", required }: { label?: string; required?: boolean }) {
  return <FileInput label={label} name="proof" required={required} />;
}

/** Champs d'une absence : un arrêt maladie demande un justificatif, jamais de motif. */
export function AbsenceFields({ mine }: { mine: boolean }) {
  const [type, setType] = useState("leave");
  const sick = type === "sick";
  return (
    <>
      <Select label="Type" name="type" value={type} onChange={(e) => setType(e.target.value)} options={Object.entries(ABSENCE_TYPE).map(([value, label]) => ({ value, label }))} />
      <div className="grid grid-cols-2 gap-2">
        <Field label="Du" name="startDate" type="date" required />
        <Field label="Au" name="endDate" type="date" />
      </div>
      {!sick && <Field label="Motif (facultatif)" name="reason" maxLength={500} />}
      {sick && mine && <ProofInput label="Justificatif (photo ou PDF, sous 48 h)" />}
      {mine && <p className="text-xs text-muted">{sick ? "Votre responsable est prévenu tout de suite. N'indiquez pas la raison médicale." : "Votre responsable doit accepter votre demande."}</p>}
    </>
  );
}
