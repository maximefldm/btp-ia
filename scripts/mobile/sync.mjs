/**
 * Prépare les projets iPhone et Android pour une adresse de serveur : npm run mobile:sync
 * Demande Node 24 et CAP_SERVER_URL (voir BTP_Project/MAGASINS.md).
 */
import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";

const url = process.env.CAP_SERVER_URL?.replace(/\/$/, "");
if (!url) throw new Error("CAP_SERVER_URL manque : adresse de production de BTP IA");

mkdirSync("mobile/dist", { recursive: true });
writeFileSync("mobile/dist/index.html", readFileSync("mobile/www/index.html", "utf8").replace("__SERVER__", new URL(url).href));

// iPhone : sans son domaine ici, WebKit coupe le mode hors ligne. Dix domaines au plus.
const plist = "ios/App/App/Info.plist";
const before = readFileSync(plist, "utf8");
const domains = [...new Set([new URL(url).hostname, "localhost"])].map((d) => `\t\t<string>${d}</string>\n`).join("");
const after = before.replace(/(<key>WKAppBoundDomains<\/key>\s*<array>\n)[\s\S]*?(\t<\/array>)/, `$1${domains}$2`);
if (!after.includes(domains)) throw new Error("WKAppBoundDomains introuvable dans Info.plist");
if (after !== before) writeFileSync(plist, after);

await import("./camera.mjs");

const only = process.argv[2]; // ios, android ou rien pour les deux
execFileSync("npx", ["cap", "sync", ...(only ? [only] : [])], { stdio: "inherit" });
