/**
 * Images des fiches App Store et Google Play, à partir des images des essais (1-accueil, 2-chantiers…).
 * NODE_PATH=$(npm root -g) node scripts/mobile/fiches.mjs <dossier des essais> <iphone|ipad|android> <dossier de sortie>
 * Demande Playwright, qui n'est pas une dépendance du projet.
 */
import { createRequire } from "node:module";
import { mkdirSync, readFileSync, readdirSync } from "node:fs";
import sharp from "sharp";

const { chromium } = createRequire(import.meta.url)("playwright");
const [from, device, to] = process.argv.slice(2);
// Tailles demandées : iPhone 6,9 pouces, iPad 13 pouces, téléphone Android en 9:16 (Google refuse plus allongé que 2:1).
const { w, h, top } = { iphone: { w: 1320, h: 2868, top: 0 }, ipad: { w: 2064, h: 2752, top: 0 }, android: { w: 1440, h: 2560, top: 171 } }[device];
const SHOTS = [
  ["1-accueil", "Votre entreprise en un coup d'œil"],
  ["3-chantier", "Avancement, heures et coûts de chaque chantier"],
  ["4-planning", "Le planning de toute l'équipe"],
  ["6-devis", "Vos devis, du brouillon à l'accord"],
  ["8-terrain", "Pointage et photos, même sans réseau"],
  ["9-assistant", "Demandez, l'assistant s'en charge"],
  ["2-chantiers", "Tous vos chantiers en photos"],
  ["5-messages", "Emails, WhatsApp, SMS et appels au même endroit"],
];
const font = readFileSync("node_modules/@fontsource-variable/geist/files/geist-latin-wght-normal.woff2").toString("base64");
const head = Math.round(h * 0.17);
const screen = Math.round(w * 0.84);

mkdirSync(to, { recursive: true });
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: w, height: h }, deviceScaleFactor: 1 });
for (const [i, [name, title]] of SHOTS.entries()) {
  const file = readdirSync(from).find((f) => f.includes(name));
  if (!file) throw new Error(`Image manquante : ${name}`);
  // L'heure et la batterie de l'appareil d'essai Android ne sont pas montrées.
  const { width, height } = await sharp(`${from}/${file}`).metadata();
  const img = (await sharp(`${from}/${file}`).extract({ left: 0, top, width, height: height - top }).png().toBuffer()).toString("base64");
  await page.setContent(`<style>
    @font-face { font-family: G; src: url(data:font/woff2;base64,${font}); font-weight: 100 900 }
    body { margin: 0; width: ${w}px; height: ${h}px; overflow: hidden; background: radial-gradient(90% 45% at 80% 0, #26347a, transparent), #080c18; font-family: G }
    h1 { height: ${head}px; margin: 0; padding: 0 ${w * 0.08}px; display: grid; place-content: center; text-align: center; text-wrap: balance; color: #fff; font-size: ${Math.round(w * (device === "ipad" ? 0.05 : 0.071))}px; line-height: 1.12; letter-spacing: -.02em; font-weight: 650 }
    img { display: block; margin: auto; width: ${screen}px; border-radius: ${w * (device === "ipad" ? 0.025 : 0.055)}px; border: ${w * 0.006}px solid #39436b; box-shadow: 0 ${w * 0.02}px ${w * 0.1}px #000a }
  </style><h1>${title}</h1><img src="data:image/png;base64,${img}">`);
  await page.evaluate(() => document.fonts.ready);
  // PNG sans transparence, comme les deux magasins le demandent : aucune perte.
  await sharp(await page.screenshot()).removeAlpha().png().toFile(`${to}/${i + 1}-${name.slice(2)}.png`);
}
await browser.close();
