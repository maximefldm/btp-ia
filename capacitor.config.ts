import { existsSync } from "node:fs";
import type { CapacitorConfig } from "@capacitor/cli";
import { SystemBarsStyle } from "@capacitor/core";

/**
 * Applications iPhone et Android : elles affichent BTP IA depuis le serveur et y ajoutent le téléphone
 * (lecteur de QR code, notifications, ouverture des fichiers, réalité augmentée). Hors ligne : BTP_Project/OFFLINE_SYNC.md.
 * CAP_SERVER_URL : adresse HTTPS de production, obligatoire. Mode d'emploi : BTP_Project/MAGASINS.md.
 */
const url = process.env.CAP_SERVER_URL?.replace(/\/$/, "");
if (!url) throw new Error("CAP_SERVER_URL manque : adresse de production de BTP IA");
const local = /^http:\/\/(localhost|10\.0\.2\.2)(:|$)/.test(url);
if (!url.startsWith("https://") && !local) throw new Error("CAP_SERVER_URL doit être en https");

// Android sans google-services.json : demander une notification fermerait l'application. Le site lit cette marque.
const push = process.env.CAP_PUSH === "1" ? " push" : "";
if (push && !existsSync("android/app/google-services.json")) console.warn("Notifications : android/app/google-services.json absent, Android n'en recevra pas");
const mark = (on: string) => `BTPIA-App/1.0${on}`;

const config: CapacitorConfig = {
  appId: "fr.btpia.app",
  appName: "BTP IA",
  webDir: "mobile/dist",
  backgroundColor: "#080c18",
  loggingBehavior: "debug",
  server: { url, cleartext: local, errorPath: "index.html" },
  ios: {
    appendUserAgent: mark(push),
    // Indispensable au mode hors ligne sur iPhone, avec WKAppBoundDomains dans Info.plist.
    limitsNavigationsToAppBoundDomains: true,
    preferredContentMode: "mobile",
  },
  android: {
    appendUserAgent: mark(existsSync("android/app/google-services.json") ? push : ""),
    allowMixedContent: false,
    // Le service worker parle directement au serveur : passé par Capacitor, il perd les cookies et la marque.
    resolveServiceWorkerRequests: false,
  },
  // Barres du téléphone sombres comme l'application : écritures blanches.
  plugins: { SystemBars: { style: SystemBarsStyle.Dark }, SplashScreen: { launchAutoHide: true, launchShowDuration: 800, backgroundColor: "#080c18", showSpinner: false } },
};

export default config;
