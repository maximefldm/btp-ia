import "server-only";
import { cache } from "react";
import { cookies, headers } from "next/headers";
import { APP_COOKIE, APP_MARK } from "@/lib/app-mark";

/**
 * Page affichée dans l'application iPhone ou Android (marque ajoutée par capacitor.config.ts).
 * Sert à respecter les règles des magasins : pas d'abonnement vendu dans l'application, pas de fonction encore fermée.
 * Le service worker ne transmet pas la marque : après la première ouverture, c'est le cookie posé par src/proxy.ts qui la remplace.
 * Ce n'est pas un contrôle d'accès : les deux viennent de l'appareil.
 */
export const nativeApp = cache(async () => {
  try {
    return APP_MARK.test((await headers()).get("user-agent") ?? "") || (await cookies()).has(APP_COOKIE);
  } catch (e) {
    // Programme de fond (scripts/worker.ts) : pas de page ouverte, donc pas d'application. Toute autre erreur suit son cours.
    if (e instanceof Error && e.message.includes("outside a request scope")) return false;
    throw e;
  }
});
