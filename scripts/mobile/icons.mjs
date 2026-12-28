/** Icônes et écran d'ouverture des applications, tirés du logo de public/icon.svg : node scripts/mobile/icons.mjs */
import sharp from "sharp";

const BLUE = "#5468f0";
const NIGHT = "#080c18";
const RES = "android/app/src/main/res";
/** Logo « BTP » : `scale` = taille du texte par rapport au logo d'origine, `shape` = fond carré, rond, arrondi ou aucun. */
const logo = (shape, scale = 1, bg = BLUE) => {
  const back = { square: `<rect width="512" height="512" fill="${bg}"/>`, round: `<circle cx="256" cy="256" r="256" fill="${bg}"/>`, soft: `<rect width="512" height="512" rx="112" fill="${bg}"/>`, none: "" }[shape];
  return Buffer.from(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512" width="1024" height="1024">${back}<text x="256" y="${256 + 52 * scale}" font-family="Helvetica,Arial,Liberation Sans,sans-serif" font-size="${150 * scale}" font-weight="700" fill="#fff" text-anchor="middle">BTP</text></svg>`,
  );
};
const png = (svg, size, file, flat) => {
  const img = sharp(svg).resize(size, size);
  return (flat ? img.flatten({ background: flat }).removeAlpha() : img).png().toFile(file);
};

const jobs = [
  // Apple refuse une icône avec transparence.
  png(logo("square", 1.2), 1024, "ios/App/App/Assets.xcassets/AppIcon.appiconset/AppIcon-512@2x.png", BLUE),
  png(logo("square", 1.2), 512, "mobile/store/icone-google-play-512.png", BLUE),
  sharp({ create: { width: 2732, height: 2732, channels: 3, background: NIGHT } })
    .composite([{ input: await sharp(logo("soft")).resize(420, 420).png().toBuffer(), gravity: "center" }])
    .png()
    .toFile("ios/App/App/Assets.xcassets/Splash.imageset/splash-2732x2732.png"),
];
for (const [dir, px] of Object.entries({ mdpi: 48, hdpi: 72, xhdpi: 96, xxhdpi: 144, xxxhdpi: 192 })) {
  jobs.push(
    png(logo("soft", 1.2), px, `${RES}/mipmap-${dir}/ic_launcher.png`),
    png(logo("round", 1.1), px, `${RES}/mipmap-${dir}/ic_launcher_round.png`),
    // Icône adaptative : 108 dp dont seuls les 66 du centre sont toujours visibles.
    png(logo("none", 0.85), (px * 108) / 48, `${RES}/mipmap-${dir}/ic_launcher_foreground.png`),
  );
}
await Promise.all(jobs);
console.log(`${jobs.length} images écrites`);
