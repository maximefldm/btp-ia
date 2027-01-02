import { NextResponse, type NextRequest } from "next/server";
import { APP_COOKIE, APP_MARK } from "@/lib/app-mark";
import { isOwnDomain } from "@/lib/own-domain";

/** Nom de domaine qui n'est ni celui de BTP IA, ni une adresse technique de l'hébergeur. */
function artisanDomain(host: string | null) {
  const app = process.env.APP_URL;
  if (!host || !app?.startsWith("https:")) return null;
  const name = host.toLowerCase().replace(/:\d+$/, "").replace(/^www\./, "");
  if (!/^(?:[a-z0-9-]+\.)+[a-z]{2,}$/.test(name) || name === new URL(app).hostname.replace(/^www\./, "") || isOwnDomain(name) || name.endsWith(".vercel.app")) return null;
  return name;
}

/**
 * Content Security Policy stricte avec nonce par requête : seuls les scripts émis par l'application
 * s'exécutent (protection XSS), aucune intégration dans un site tiers, formulaires vers l'application seulement.
 */
export function proxy(request: NextRequest) {
  const nonce = Buffer.from(crypto.randomUUID()).toString("base64");
  // Envoi direct des gros fichiers vers le stockage S3.
  const uploads = process.env.STORAGE_DRIVER === "s3" && process.env.S3_ENDPOINT && URL.canParse(process.env.S3_ENDPOINT) ? ` ${new URL(process.env.S3_ENDPOINT).origin}` : "";
  const dev = process.env.NODE_ENV === "development";
  // Écrans du compte de paiement : fournis par Stripe, sur cette seule page.
  const pay = request.nextUrl.pathname === "/settings/payments/compte" ? " https://connect-js.stripe.com https://js.stripe.com" : "";
  const csp = [
    "default-src 'self'",
    // wasm-unsafe-eval : lecture des maquettes IFC et des nuages LAZ (WebAssembly servi par l'application).
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic' 'wasm-unsafe-eval'${pay}${dev ? " 'unsafe-eval'" : ""}`,
    "style-src 'self' 'unsafe-inline'",
    `img-src 'self' blob: data:${pay && " https://*.stripe.com"}`,
    // Vidéo choisie sur l'appareil, lue ici pour en tirer des images.
    "media-src 'self' blob:",
    "font-src 'self'",
    `connect-src 'self' blob:${uploads}`,
    "worker-src 'self'",
    "manifest-src 'self'",
    `frame-src 'self'${pay}`,
    "object-src 'none'",
    "base-uri 'self'",
    // Stripe : un bouton de paiement touché avant la fin du chargement part en formulaire, redirigé vers sa page.
    "form-action 'self' https://checkout.stripe.com https://billing.stripe.com https://connect.stripe.com",
    // L'assistant affiche les pages de l'application dans la conversation : même origine seulement.
    "frame-ancestors 'self'",
    ...(process.env.APP_URL?.startsWith("https:") ? ["upgrade-insecure-requests"] : []),
  ].join("; ");
  const headers = new Headers(request.headers);
  headers.set("x-nonce", nonce);
  // Chemin demandé, pour revenir sur la page après connexion (ex. scan d'une étiquette QR).
  headers.set("x-path", request.nextUrl.pathname + request.nextUrl.search);
  headers.set("Content-Security-Policy", csp);
  // Adresse achetée pour un artisan : elle montre son site, et rien d'autre de l'application.
  const domain = artisanDomain(request.headers.get("host"));
  if (domain && request.nextUrl.pathname !== "/") return NextResponse.redirect(`https://${domain}/`);
  const res = domain ? NextResponse.rewrite(new URL(`/s/${domain}`, request.url), { request: { headers } }) : NextResponse.next({ request: { headers } });
  res.headers.set("Content-Security-Policy", csp);
  // Les demandes faites par le service worker perdent la marque de l'application : le cookie prend le relais.
  if (APP_MARK.test(request.headers.get("user-agent") ?? "") || request.cookies.has(APP_COOKIE))
    res.cookies.set(APP_COOKIE, "1", { httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "lax", path: "/", maxAge: 60 * 60 * 24 * 365 });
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
