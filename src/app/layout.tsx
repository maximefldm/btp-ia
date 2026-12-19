import type { Metadata, Viewport } from "next";
import { headers } from "next/headers";
import "./globals.css";
import { OfflineBoot } from "@/components/offline-boot";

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
    <html lang="fr" className="h-full antialiased">
      <body className="min-h-full">
        {children}
        <OfflineBoot />
      </body>
    </html>
  );
}
