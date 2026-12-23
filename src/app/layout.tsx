import type { Metadata, Viewport } from "next";
import { headers } from "next/headers";
import localFont from "next/font/local";
import "./globals.css";
import { OfflineBoot } from "@/components/offline-boot";

// Police servie par l'application : aucun appel à un service extérieur.
const geist = localFont({ src: "../../node_modules/@fontsource-variable/geist/files/geist-latin-wght-normal.woff2", variable: "--font-geist", weight: "100 900", display: "swap" });

export const metadata: Metadata = {
  title: { default: "BTP Pro", template: "%s · BTP Pro" },
  description: "Le logiciel tout-en-un des entreprises du BTP, piloté par l'IA.",
  appleWebApp: { capable: true, title: "BTP Pro", statusBarStyle: "default" },
  icons: { icon: "/icon.svg", apple: "/icon.svg" },
};
export const viewport: Viewport = { themeColor: "#0b0b0c", width: "device-width", initialScale: 1 };

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  // Lecture des en-têtes : rendu dynamique, indispensable pour que Next applique le nonce CSP à ses scripts.
  await headers();
  return (
    <html lang="fr" className={`h-full antialiased ${geist.variable}`}>
      <body className="min-h-full">
        {children}
        <OfflineBoot />
      </body>
    </html>
  );
}
