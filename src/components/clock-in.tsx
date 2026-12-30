"use client";
import type { ActionState } from "@/lib/forms";
import { ActionForm } from "./action-form";
import { Select } from "./ui";

/** Démarrage du pointage : le chantier et l'heure, jamais la position. */
export function ClockInForm({ action, sites }: { action: (p: ActionState, fd: FormData) => Promise<ActionState>; sites: { id: string; name: string }[] }) {
  if (!sites.length) return <p className="text-sm text-muted">Aucun chantier ne vous est affecté pour pointer.</p>;
  return (
    <ActionForm action={action} submit="Commencer">
      <Select label="Chantier" name="siteId" required options={sites.map((s) => ({ value: s.id, label: s.name }))} />
    </ActionForm>
  );
}
