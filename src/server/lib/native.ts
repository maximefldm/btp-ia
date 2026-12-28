import "server-only";
import { cache } from "react";
import { headers } from "next/headers";

/**
 * Page affichée dans l'application iPhone ou Android (marque ajoutée par capacitor.config.ts).
 * Sert à respecter les règles des magasins : pas d'abonnement vendu dans l'application, pas de fonction encore fermée.
 * Ce n'est pas un contrôle d'accès : l'en-tête vient de l'appareil.
 */
export const nativeApp = cache(async () => /\bBTPIA-App\//.test((await headers()).get("user-agent") ?? ""));
