"use client";
import { useState } from "react";
import { Field, Select } from "@/components/ui";

/** Choix du client, ou création de sa fiche sans quitter le devis. */
export function ClientPicker({ clients, defaultValue, canCreate }: { clients: { id: string; name: string }[]; defaultValue?: string; canCreate: boolean }) {
  const [value, setValue] = useState(defaultValue ?? (canCreate && !clients.length ? "new" : ""));
  return (
    <>
      <Select
        label="Client"
        name="clientId"
        value={value}
        onChange={(e) => setValue(e.target.value)}
        required
        options={[{ value: "", label: "Choisir…" }, ...(canCreate ? [{ value: "new", label: "+ Nouveau client" }] : []), ...clients.map((c) => ({ value: c.id, label: c.name }))]}
      />
      {value === "new" && (
        <fieldset className="order-last grid gap-3 rounded-lg border border-line bg-soft p-3 sm:col-span-full sm:grid-cols-2">
          <legend className="sr-only">Nouveau client</legend>
          <Field label="Nom du client" name="newName" required maxLength={200} />
          <Field label="Téléphone" name="newPhone" type="tel" maxLength={40} />
          <Field label="Email" name="newEmail" type="email" maxLength={200} />
          <Field label="Adresse" name="newAddress" maxLength={300} />
          <Field label="Code postal" name="newPostalCode" inputMode="numeric" maxLength={12} />
          <Field label="Ville" name="newCity" maxLength={120} />
        </fieldset>
      )}
    </>
  );
}
