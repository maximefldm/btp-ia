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
  "realwear-navigator-520": { seller: "Galaxus", url: "https://www.galaxus.fr/en/s1/product/realwear-navigator-520-ar-glasses-24935232", priceCents: 430900, vat: "ttc", availability: "low", checkedOn, resaleOk, marginBp },
  "meta-ray-ban-display": { seller: "Meta", url: "https://www.meta.com/fr/ai-glasses/", priceCents: 89900, vat: "ttc", availability: "available", checkedOn, resaleOk, marginBp },
  "leica-disto-x3": { seller: "Leica Geosystems", url: "https://shop.leica-geosystems.com/", priceCents: null, vat: null, availability: "available", checkedOn, resaleOk, marginBp },
  "bosch-glm-50-27-cg": { seller: "Hoffmann Group", url: "https://www.hoffmann-group.com/FR/fr/hof/p/0601072U01-", priceCents: null, vat: null, availability: "out", checkedOn, resaleOk, marginBp },
  "milesight-at101": { seller: "Domadoo", url: "https://www.domadoo.fr/fr/tracker-gps-lorawan/8596-milesight-tracker-gps-exterieur-at101-lorawan.html", priceCents: 15000, vat: "ttc", availability: "low", checkedOn, resaleOk, marginBp },
  "milesight-em300-th": { seller: "Domadoo", url: "https://www.domadoo.fr/fr/chauffage-connecte/7275-milesight-capteur-de-temperature-et-d-humidite-lorawan-em300-th-6974225035595.html", priceCents: 7800, vat: "ttc", availability: "available", checkedOn, resaleOk, marginBp },
  "milesight-ws302": { seller: "Domadoo", url: "https://www.domadoo.fr/fr/produits-de-domotique/8694-milesight-capteur-de-niveau-sonore-lorawan.html", priceCents: 7680, vat: "ttc", availability: "out", checkedOn, resaleOk, marginBp },
  "milesight-am319": { seller: "Domadoo", url: "https://www.domadoo.fr/fr/eclairage-connecte/7238-milesight-capteur-lorawan-de-qualite-de-l-air-tvoc-co2-hcho-pm25-pm10-am319.html", priceCents: 42600, vat: "ttc", availability: "out", checkedOn, resaleOk, marginBp },
  "milesight-ug65": { seller: "Domadoo", url: "https://www.domadoo.fr/fr/gateways-lorawan/8595-milesight-passerelle-lora-4g-lte-avec-antenne-externe.html", priceCents: 47040, vat: "ttc", availability: "available", checkedOn, resaleOk, marginBp },
  "insta360-x5": { seller: "Insta360", url: "https://store.insta360.com/fr/product/x5", priceCents: 43900, vat: "ttc", availability: "available", checkedOn, resaleOk, marginBp },
  "flir-one-edge-pro": { seller: "Galaxus", url: "https://www.galaxus.fr/en/s4/product/flir-one-edge-pro-mobile-phone-thermal-imaging-camera-thermal-imaging-cameras-23949961", priceCents: 41748, vat: "ttc", availability: "available", checkedOn, resaleOk, marginBp },
};
