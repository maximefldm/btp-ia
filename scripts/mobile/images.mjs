/** Écrit les images des essais dans le journal, en JPEG : node scripts/mobile/images.mjs essais/android */
import { globSync } from "node:fs";
import sharp from "sharp";

const dir = process.argv[2];
for (const file of globSync(`${dir}/**/*.png`)) {
  const jpg = await sharp(file).jpeg({ quality: 82 }).toBuffer();
  console.log(`IMAGE ${file.slice(dir.length + 1).replace(/\s/g, "_")} ${jpg.toString("base64")}`);
}
