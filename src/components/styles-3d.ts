import type { Matter, Model } from "./furniture-3d";
import type { StyleKind } from "@/lib/furniture";

/** Couleur : hexadécimale, ou multiplicateur linéaire r, g, b (au-delà de 1, la photo de la matière est éclaircie). */
export type Tone = string | [number, number, number];

/** Un style remplace des meubles par d'autres vrais produits (render/meubles.py) et reteinte bois, tissus et façades. Ce qui n'est pas cité reste contemporain. */
export const STYLE_3D: Record<StyleKind, { models: Partial<Record<Model, string>>; tones: Partial<Record<Matter, Tone>> }> = {
  modern: { models: {}, tones: {} },
  wood: {
    models: {
      "canape-angle": "canape-angle-bois", "canape-3": "canape-3-bois", fauteuil: "fauteuil-bois", lounge: "lounge-bois", chaise: "chaise-bois", tabouret: "tabouret-bois", "table-repas": "table-repas-bois", "table-basse": "table-basse-bois",
      "meuble-tv": "meuble-tv-bois", buffet: "buffet-bois", "lit-160": "lit-160-bois", "linge-160": "linge-160-bois", chevet: "chevet-bois", commode: "buffet-bois", "commode-haute": "buffet-bois", bureau: "bureau-bois",
      "lampe-bureau": "lampe-bureau-bois", lampadaire: "lampadaire-bois", "coussin-sable": "coussin-bois", "vase-gres": "vase-bois", vases: "vases-bois", tableau: "tableau-bois", "tableau-large": "tableau-large-bois",
    },
    tones: { parquet: [1.35, 1.55, 1.9], oak: [1.4, 1.55, 1.8], walnut: [1.4, 1.45, 1.55], lacquer: "#f1efea", worktop: "#d9d4ca", sofa: "#d3cdc3", accent: "#7f969b", duvet: "#ece8e0", curtain: "#f7f4ee", rug: "#f6f2ea", pot: "#e3d6c4", frame: "#3a3c3e" },
  },
  metal: {
    models: {
      "canape-angle": "canape-angle-metal", "canape-3": "canape-3-metal", "canape-2": "canape-2-metal", fauteuil: "fauteuil-metal", lounge: "lounge-metal", chaise: "chaise-metal", tabouret: "tabouret-metal", "table-repas": "table-repas-metal", "table-basse": "table-basse-metal",
      "meuble-tv": "meuble-tv-metal", buffet: "buffet-metal", "lit-160": "lit-160-metal", "linge-160": "linge-160-metal", chevet: "chevet-metal", commode: "buffet-metal", "commode-haute": "buffet-metal", bureau: "bureau-metal",
      "lampe-chevet": "lampe-chevet-metal", "lampe-bureau": "lampe-bureau-metal", lampadaire: "lampadaire-metal", suspension: "suspension-metal", "suspension-dome": "suspension-dome-metal", "coussin-sable": "coussin-metal", tableau: "tableau-metal", "tableau-large": "tableau-large-metal", paniers: "paniers-metal", pouf: "pouf-metal",
    },
    tones: { parquet: [0.72, 0.64, 0.58], oak: [0.6, 0.5, 0.42], walnut: [0.42, 0.34, 0.28], lacquer: "#2b2c2e", worktop: "#1f2022", frame: "#161719", sofa: "#8a5b40", accent: "#4a4d50", duvet: "#b4b1ab", curtain: "#c3bdb2", rug: "#8f8b85", pot: "#3b3a39", faience: "#ffffff" },
  },
};

/** Partie lumineuse d'un luminaire, dans le repère du modèle à taille réelle : centre au sol, y vers le haut, face vers +z. `y` : milieu d'un globe, bas des autres formes. */
export interface Bulb { shape: "globe" | "drum" | "dome" | "disc"; x: number; y: number; z: number; r: number; h: number; /** Puissance, en équivalent watts de lumière. */ power: number }
const bulb = (shape: Bulb["shape"], x: number, y: number, z: number, r: number, h: number, power: number): Bulb => ({ shape, x, y, z, r, h, power });
export const BULBS: Record<string, Bulb[]> = {
  "lampe-chevet": [bulb("drum", 0, 0.279, 0, 0.1165, 0.192, 5)],
  "lampe-chevet-metal": [bulb("globe", 0, 0.4, 0.059, 0.1, 0, 5)],
  "lampe-bureau": [bulb("disc", 0, 0.384, 0.2, 0.055, 0, 4)],
  "lampe-bureau-bois": [bulb("globe", 0.101, 0.19, 0, 0.0645, 0, 4)],
  "lampe-bureau-metal": [bulb("disc", 0.034, 0.345, 0.11, 0.055, 0, 4)],
  lampadaire: [bulb("disc", 0, 1.302, 0, 0.14, 0, 12)],
  "lampadaire-bois": [bulb("dome", 0, 1.3, 0, 0.1665, 0.172, 12)],
  "lampadaire-metal": [bulb("drum", 0.041, 1.335, 0.027, 0.2185, 0.285, 12)],
  suspension: [bulb("globe", 0, 0.155, 0, 0.07, 0, 10)],
  "suspension-dome": [bulb("disc", 0, -0.004, 0, 0.12, 0, 7)],
  "suspension-metal": [[0.003, 0.098, -0.002], [-0.15, 0.38, 0.022], [0.026, 0.294, 0.147], [0.15, 0.608, -0.029], [-0.024, 0.519, -0.147]].map(([x, y, z]) => bulb("globe", x, y, z, 0.0975, 0, 2.4)),
  "suspension-dome-metal": [bulb("disc", 0, 0.02, 0, 0.22, 0, 7)],
};
