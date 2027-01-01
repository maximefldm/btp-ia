import "server-only";
import type { Availability } from "@/lib/connect-catalog";

/**
 * Où BTP IA achète chaque appareil, relevé à la main. Réservé au serveur : le fournisseur, le prix d'achat et la marge
 * ne sont jamais montrés aux entreprises. Se corrige dans Administration > Connect, sans toucher au code.
 */
export interface Supply { seller: string; url: string; priceCents: number | null; vat: "ttc" | "ht" | null; availability: Availability; checkedOn: string; /** Le fournisseur accepte que nous revendions. */ resaleOk: boolean; /** Marge propre au produit, en centièmes de pour cent. Vide : marge générale. */ marginBp: number | null }

const checkedOn = "2026-12-27", resaleOk = false, marginBp = null;
export const SUPPLIES: Record<string, Supply> = {
  "moa-patch": { seller: "MOA", url: "https://moainterfaces.com/", priceCents: null, vat: null, availability: "preorder", checkedOn, resaleOk, marginBp },
  "peltor-ws-alert-xpv": { seller: "OfficeEasy", url: "https://www.officeeasy.fr/3m-peltor-ws-alert-xpv.html", priceCents: 47990, vat: "ht", availability: "low", checkedOn: "2026-12-28", resaleOk, marginBp },
  "meta-quest-3s": { seller: "Fnac", url: "https://www.fnac.com/SearchResult/ResultList.aspx?Search=meta+quest+3s", priceCents: 35999, vat: "ttc", availability: "available", checkedOn: "2026-12-22", resaleOk, marginBp },
  "realwear-navigator-520": { seller: "Lunaar", url: "https://lunaar.com/en/rw-nav520/", priceCents: 265700, vat: "ht", availability: "available", checkedOn: "2026-12-28", resaleOk, marginBp },
  "meta-ray-ban-display": { seller: "Meta", url: "https://www.meta.com/fr/ai-glasses/", priceCents: 89900, vat: "ttc", availability: "available", checkedOn, resaleOk, marginBp },
  "leica-disto-x3": { seller: "Mesure Laser", url: "https://www.mesure-laser.com/telemetre-laser-exterieur/271-telemetre-laser-disto-x3-7640110697047.html", priceCents: 28000, vat: "ht", availability: "available", checkedOn: "2026-10-27", resaleOk, marginBp },
  "bosch-glm-50-27-cg": { seller: "Mesure Laser", url: "https://www.mesure-laser.com/telemetre-laser-profesionnel/1917-telemetre-laser-interieur-glm-50-27-cg-bosch-professional-4059952562964.html", priceCents: 22900, vat: "ht", availability: "available", checkedOn: "2026-12-28", resaleOk, marginBp },
  "milesight-at101": { seller: "Sparwan", url: "https://sparwan.com/en/products/at101-tracker-dactifs-exterieur-milesight", priceCents: 11900, vat: "ht", availability: "low", checkedOn: "2026-12-28", resaleOk, marginBp },
  "milesight-em300-th": { seller: "Sparwan", url: "https://sparwan.com/en/products/capteur-lorawan-capteur-environnement-em300-th-868m", priceCents: 4800, vat: "ht", availability: "available", checkedOn: "2026-12-28", resaleOk, marginBp },
  "milesight-ws302": { seller: "Sparwan", url: "https://sparwan.com/en/products/capteur-de-niveau-sonore-lorawan-ws302", priceCents: 5100, vat: "ht", availability: "low", checkedOn: "2026-12-28", resaleOk, marginBp },
  "milesight-am319": { seller: "Domadoo", url: "https://www.domadoo.fr/fr/eclairage-connecte/7238-milesight-capteur-lorawan-de-qualite-de-l-air-tvoc-co2-hcho-pm25-pm10-am319.html", priceCents: 42600, vat: "ttc", availability: "out", checkedOn, resaleOk, marginBp },
  "milesight-ug65": { seller: "Domadoo", url: "https://www.domadoo.fr/fr/gateways-lorawan/8595-milesight-passerelle-lora-4g-lte-avec-antenne-externe.html", priceCents: 47040, vat: "ttc", availability: "available", checkedOn, resaleOk, marginBp },
  "insta360-x5": { seller: "Insta360", url: "https://store.insta360.com/fr/product/x5", priceCents: 43900, vat: "ttc", availability: "available", checkedOn, resaleOk, marginBp },
  "flir-one-edge-pro": { seller: "Galaxus", url: "https://www.galaxus.fr/en/s4/product/flir-one-edge-pro-mobile-phone-thermal-imaging-camera-thermal-imaging-cameras-23949961", priceCents: 41748, vat: "ttc", availability: "available", checkedOn, resaleOk, marginBp },
  // Alternatives moins chères demandées par FLORENCE le 28/12 (D-045)
  "peltor-ws-alert-x": { seller: "OfficeEasy", url: "https://www.officeeasy.fr/3m-peltor-ws-alert-x.html", priceCents: 28490, vat: "ht", availability: "available", checkedOn: "2026-12-28", resaleOk, marginBp },
  "3m-worktunes-connect": { seller: "OfficeEasy", url: "https://www.officeeasy.fr/3m-worktunes-bluetooth-ii.html", priceCents: 7499, vat: "ht", availability: "available", checkedOn: "2026-12-28", resaleOk, marginBp },
  "vuzix-m400": { seller: "VR Experts", url: "https://vr-experts.fr/lunettes-de-realite-augmentee/acheter-vuzix-m400/", priceCents: 189000, vat: "ht", availability: "out", checkedOn: "2026-12-28", resaleOk, marginBp },
  "ray-ban-meta-gen-2": { seller: "Boulanger", url: "https://www.boulanger.com/ref/1229542", priceCents: 26425, vat: "ttc", availability: "available", checkedOn: "2026-12-26", resaleOk, marginBp },
  "leica-disto-d2": { seller: "Mesure Laser", url: "https://www.mesure-laser.com/telemetre-laser-interieur/1296-telemetre-laser-professionnel-leica-disto-d2-bluetooth-7640110696347.html", priceCents: 16500, vat: "ht", availability: "available", checkedOn: "2026-12-28", resaleOk, marginBp },
  "bosch-glm-50-27-c": { seller: "Mesure Laser", url: "https://www.mesure-laser.com/telemetre-laser-profesionnel/1916-telemetre-laser-interieur-connecte-glm-50-27-c-bosch-professional-4059952518824.html", priceCents: 18500, vat: "ht", availability: "available", checkedOn: "2026-12-28", resaleOk, marginBp },
  "milesight-am308l": { seller: "Sparwan", url: "https://sparwan.com/en/products/capteur-de-qai-9-en-1-co2-tvoc-am308l-868m", priceCents: 29100, vat: "ht", availability: "low", checkedOn: "2026-12-28", resaleOk, marginBp },
  "milesight-ug56": { seller: "Sparwan", url: "https://sparwan.com/en/products/passerelle-lora-4g-milesight-ug56-l08eu", priceCents: 26000, vat: "ht", availability: "available", checkedOn: "2026-12-28", resaleOk, marginBp },
  "insta360-x4-air": { seller: "Insta360", url: "https://store.insta360.com/fr/product/x4-air", priceCents: 39900, vat: "ttc", availability: "available", checkedOn: "2026-12-28", resaleOk, marginBp },
  "hikmicro-mini2-plus-v2": { seller: "ProMesures", url: "https://promesures-online.com/cameras-thermiques/24153-hikmicro-mini2plus-v2.html", priceCents: 21000, vat: "ht", availability: "available", checkedOn: "2026-12-28", resaleOk, marginBp },
};
