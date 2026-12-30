import type { NextConfig } from "next";
import { createHmac } from "node:crypto";
import { readdirSync } from "node:fs";

// Même clé d'une mise en ligne à l'autre : un formulaire ouvert avant reste accepté après. Sans elle, il est refusé.
if (!process.env.NEXT_SERVER_ACTIONS_ENCRYPTION_KEY && process.env.APP_SECRET)
  process.env.NEXT_SERVER_ACTIONS_ENCRYPTION_KEY = createHmac("sha256", process.env.APP_SECRET).update("server-actions").digest("base64");

// cacheComponents désactivé : application SaaS authentifiée, quasi tout est dynamique (voir BTP_Project/DECISIONS.md D-003).
// Sur Vercel, APP_URL prend par défaut l'adresse de production du projet si elle n'est pas fournie.
const vercelUrl = process.env.VERCEL_PROJECT_PRODUCTION_URL;
const appUrl = process.env.APP_URL || (vercelUrl ? `https://${vercelUrl}` : undefined);

const nextConfig: NextConfig = {
  poweredByHeader: false,
  // Meubles et matières de la 3D : l'appareil les garde d'avance pour le hors ligne (lib/offline/prepare.ts).
  env: { ...(appUrl ? { APP_URL: appUrl } : {}), MODELS_3D: readdirSync("public/3d").filter((f) => /\.(glb|webp)$/.test(f)).join(",") },
  serverExternalPackages: ["@node-rs/argon2", "pg"],
  // Upload de documents et photos par server action (25 Mo par fichier, contrôlé dans le service).
  experimental: {
    serverActions: { bodySizeLimit: "26mb" },
    // Page revue dans les 30 secondes, ou préparée au survol : affichée tout de suite. Toute action la remet à jour.
    staleTimes: { dynamic: 30, static: 30 },
  },
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
  async headers() {
    return [
      {
        // Les documents (PDF) s'affichent dans l'application : même origine autorisée, tout le reste refusé.
        source: "/((?!api/documents/).*)",
        headers: [{ key: "X-Frame-Options", value: "DENY" }],
      },
      {
        source: "/api/documents/:id",
        headers: [{ key: "X-Frame-Options", value: "SAMEORIGIN" }],
      },
      {
        // Dessins des emojis : ils ne changent jamais sous le même nom.
        source: "/emojis/:file",
        headers: [{ key: "Cache-Control", value: "public, max-age=31536000, immutable" }],
      },
      {
        // Photos et meubles fournis avec l'application : gardés un jour, puis revérifiés sans faire attendre.
        source: "/:dir(3d|site-artisan|connect|captures)/:file(.+\\.(?:webp|glb|png|jpg))",
        headers: [{ key: "Cache-Control", value: "public, max-age=86400, stale-while-revalidate=2592000" }],
      },
      {
        // Le service worker doit être revalidé à chaque visite pour que les mises à jour arrivent.
        source: "/sw.js",
        headers: [{ key: "Cache-Control", value: "no-cache, no-store, must-revalidate" }],
      },
      {
        source: "/:path*",
        headers: [
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          { key: "Permissions-Policy", value: "camera=(self), microphone=(self), geolocation=(self)" },
        ],
      },
    ];
  },
};

export default nextConfig;
