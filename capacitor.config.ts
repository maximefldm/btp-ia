import type { CapacitorConfig } from "@capacitor/cli";

/**
 * Application mobile (Android / iOS) : coque native qui charge BTP Pro depuis le serveur.
 * Le hors ligne repose sur le service worker et la file locale de l'espace Terrain (/field).
 * CAP_SERVER_URL : adresse HTTPS de production, obligatoire pour générer les applications.
 */
const url = process.env.CAP_SERVER_URL;

const config: CapacitorConfig = {
  appId: "fr.btppro.app",
  appName: "BTP Pro",
  webDir: "mobile/www",
  server: url
    ? {
        url: `${url.replace(/\/$/, "")}/field`,
        cleartext: false,
        allowNavigation: [new URL(url).host],
      }
    : undefined,
  android: { allowMixedContent: false },
};

export default config;
