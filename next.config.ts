import type { NextConfig } from "next";

// cacheComponents désactivé : application SaaS authentifiée, quasi tout est dynamique (voir BTP_Project/DECISIONS.md D-003).
// Sur Vercel, APP_URL prend par défaut l'adresse de production du projet si elle n'est pas fournie.
const vercelUrl = process.env.VERCEL_PROJECT_PRODUCTION_URL;
const appUrl = process.env.APP_URL || (vercelUrl ? `https://${vercelUrl}` : undefined);

const nextConfig: NextConfig = {
  poweredByHeader: false,
  ...(appUrl ? { env: { APP_URL: appUrl } } : {}),
  serverExternalPackages: ["@node-rs/argon2", "pg"],
  // Upload de documents et photos par server action (25 Mo par fichier, contrôlé dans le service).
  experimental: { serverActions: { bodySizeLimit: "26mb" } },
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
