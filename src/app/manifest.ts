import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "BTP IA",
    short_name: "BTP IA",
    description: "Gestion de chantiers, équipes, devis et factures",
    start_url: "/field",
    scope: "/",
    display: "standalone",
    background_color: "#080c18",
    theme_color: "#080c18",
    lang: "fr",
    icons: [
      { src: "/icon.svg", sizes: "any", type: "image/svg+xml", purpose: "any" },
      { src: "/icon-maskable.svg", sizes: "any", type: "image/svg+xml", purpose: "maskable" },
    ],
  };
}
