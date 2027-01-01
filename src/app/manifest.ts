import type { MetadataRoute } from "next";

/** Application installée depuis le navigateur ou le Microsoft Store (BTP_Project/MAGASINS.md). */
export default function manifest(): MetadataRoute.Manifest {
  return {
    // Identité de l'application installée : ne jamais la changer, sinon Windows et Android y voient une autre application.
    id: "/field",
    name: "BTP IA",
    short_name: "BTP IA",
    description: "Gestion de chantiers, équipes, devis et factures",
    start_url: "/",
    scope: "/",
    display: "standalone",
    background_color: "#080c18",
    theme_color: "#080c18",
    lang: "fr",
    dir: "ltr",
    categories: ["business", "productivity"],
    // PNG d'abord : la barre des tâches de Windows et le Microsoft Store ne prennent pas le SVG. Refaire : node scripts/mobile/icons.mjs
    icons: [
      { src: "/icone-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/icone-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "/icone-pleine-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
      { src: "/icon.svg", sizes: "any", type: "image/svg+xml", purpose: "any" },
      { src: "/icon-maskable.svg", sizes: "any", type: "image/svg+xml", purpose: "maskable" },
    ],
    // Clic droit sur l'icône de la barre des tâches.
    shortcuts: [
      { name: "Chantiers", url: "/sites" },
      { name: "Planning", url: "/planning" },
      { name: "Messages", url: "/messages" },
      { name: "Devis", url: "/quotes" },
    ],
    screenshots: [
      { src: "/captures/accueil.jpg", sizes: "1366x768", type: "image/jpeg", form_factor: "wide", label: "L'accueil" },
      { src: "/captures/planning.jpg", sizes: "1366x768", type: "image/jpeg", form_factor: "wide", label: "Le planning" },
      { src: "/captures/devis.jpg", sizes: "1366x768", type: "image/jpeg", form_factor: "wide", label: "Les devis" },
      { src: "/captures/telephone.jpg", sizes: "780x1688", type: "image/jpeg", form_factor: "narrow", label: "Sur le téléphone" },
    ],
  };
}
