import { NextResponse, type NextRequest } from "next/server";

/**
 * Content Security Policy stricte avec nonce par requête : seuls les scripts émis par l'application
 * s'exécutent (protection XSS), aucune intégration dans un site tiers, formulaires vers l'application seulement.
 */
export function proxy(request: NextRequest) {
  const nonce = Buffer.from(crypto.randomUUID()).toString("base64");
  // Envoi direct des gros fichiers vers le stockage S3.
  const uploads = process.env.STORAGE_DRIVER === "s3" && process.env.S3_ENDPOINT && URL.canParse(process.env.S3_ENDPOINT) ? ` ${new URL(process.env.S3_ENDPOINT).origin}` : "";
  const dev = process.env.NODE_ENV === "development";
  const csp = [
    "default-src 'self'",
    // wasm-unsafe-eval : lecture des maquettes IFC et des nuages LAZ (WebAssembly servi par l'application).
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic' 'wasm-unsafe-eval'${dev ? " 'unsafe-eval'" : ""}`,
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' blob: data:",
    // Vidéo choisie sur l'appareil, lue ici pour en tirer des images.
    "media-src 'self' blob:",
    "font-src 'self'",
    `connect-src 'self' blob:${uploads}`,
    "worker-src 'self'",
    "manifest-src 'self'",
    "frame-src 'self'",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
    ...(process.env.APP_URL?.startsWith("https:") ? ["upgrade-insecure-requests"] : []),
  ].join("; ");
  const headers = new Headers(request.headers);
  headers.set("x-nonce", nonce);
  // Chemin demandé, pour revenir sur la page après connexion (ex. scan d'une étiquette QR).
  headers.set("x-path", request.nextUrl.pathname + request.nextUrl.search);
  headers.set("Content-Security-Policy", csp);
  const res = NextResponse.next({ request: { headers } });
  res.headers.set("Content-Security-Policy", csp);
  return res;
}

export const config = {
  matcher: [
    {
      source: "/((?!api/|_next/static|_next/image|favicon.ico|sw.js|manifest.webmanifest|.*\\.(?:svg|png|jpg|webp|glb|html)$).*)",
      missing: [
        { type: "header", key: "next-router-prefetch" },
        { type: "header", key: "purpose", value: "prefetch" },
      ],
    },
  ],
};
