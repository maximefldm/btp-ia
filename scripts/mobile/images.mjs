/** Écrit les images des essais dans le journal, en JPEG, sans aucune perte pour celles des fiches (1-accueil…) : node scripts/mobile/images.mjs essais/android */
import { globSync } from "node:fs";
import { basename } from "node:path";
import sharp from "sharp";

const dir = process.argv[2];
for (const file of globSync(`${dir}/**/*.png`)) {
  const img = await (/^\d-/.test(basename(file)) ? sharp(file).webp({ lossless: true }) : sharp(file).jpeg({ quality: 82 })).toBuffer();
  console.log(`IMAGE ${basename(dir)}/${file.slice(dir.length + 1).replace(/\s/g, "_")} ${img.toString("base64")}`);
}
