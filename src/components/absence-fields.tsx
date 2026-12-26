"use client";

import { useState } from "react";
import { ABSENCE_TYPE } from "@/lib/format";
import { Field, Select } from "./ui";

/** Une photo de téléphone dépasse souvent la taille acceptée par l'hébergeur : elle est réduite avant l'envoi, en restant lisible. */
async function shrink(input: HTMLInputElement) {
  const f = input.files?.[0];
  if (!f || !f.type.startsWith("image/") || f.size < 1_500_000) return;
  try {
    const img = await createImageBitmap(f);
    const k = Math.min(1, 2200 / Math.max(img.width, img.height));
    const cv = document.createElement("canvas");
    cv.width = Math.round(img.width * k);
    cv.height = Math.round(img.height * k);
    cv.getContext("2d")!.drawImage(img, 0, 0, cv.width, cv.height);
    const blob = await new Promise<Blob | null>((done) => cv.toBlob(done, "image/jpeg", 0.85));
    if (!blob || input.files?.[0] !== f) return;
    const dt = new DataTransfer();
    dt.items.add(new File([blob], "justificatif.jpg", { type: "image/jpeg" }));
    input.files = dt.files;
  } catch {
    // Format non lu par le navigateur : le fichier part tel quel.
  }
}

export function ProofInput({ label = "Justificatif (photo ou PDF)", required }: { label?: string; required?: boolean }) {
  return (
    <label className="block text-sm">
      <span className="mb-1 block text-xs font-medium text-muted">{label}</span>
      <input type="file" name="proof" required={required} accept="image/*,application/pdf" onChange={(e) => void shrink(e.currentTarget)} className="block w-full text-sm file:mr-3 file:rounded-lg file:border file:border-line file:bg-paper file:px-3 file:py-1.5 file:text-sm" />
    </label>
  );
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
