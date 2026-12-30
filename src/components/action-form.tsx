import * as React from "react";
import type { ActionState } from "@/lib/forms";
import { offlineName } from "@/app/_actions/offline";
import { ActionFormClient, type OfflineForm } from "./action-form-client";

export type { OfflineForm };
export interface ActionFormProps {
  action: (prev: ActionState, fd: FormData) => Promise<ActionState>;
  children?: React.ReactNode;
  className?: string;
  submit?: string;
  variant?: "primary" | "secondary" | "danger";
  hideSubmit?: boolean;
  offline?: OfflineForm;
}

/** Heure du serveur au moment où il écrit la page. Dans un composant client, celle de la page suffit (`seenAt`). */
const written = () => ("useState" in React ? undefined : new Date().toISOString());

/**
 * Formulaire relié à une Server Action. Si l'action peut attendre le réseau (`_actions/offline.ts`), la saisie passe
 * toute seule par la file de l'appareil : rien à écrire dans la page.
 * Ce fichier n'est volontairement pas un composant client : l'action se reconnaît ici, avant de partir vers le navigateur.
 */
export function ActionForm(props: ActionFormProps) {
  return <ActionFormClient {...props} name={props.offline ? undefined : offlineName(props.action)} writtenAt={written()} />;
}
