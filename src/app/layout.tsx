import type { Metadata, Viewport } from "next";
import { cookies } from "next/headers";
import localFont from "next/font/local";
import "./globals.css";
import { THEME_COLOR, THEME_COOKIE, asTheme } from "@/lib/theme";
import { nativeApp } from "@/server/lib/native";
import { NativeShell } from "@/components/native-shell";
import { Pickers } from "@/components/pickers";
import { Trail } from "@/components/back";
import { OfflineBoot } from "@/components/offline-boot";

// Police servie par l'application : aucun appel à un service extérieur.
const geist = localFont({ src: "../../node_modules/@fontsource-variable/geist/files/geist-latin-wght-normal.woff2", variable: "--font-geist", weight: "100 900", display: "swap" });

export const metadata: Metadata = {
  title: { default: "BTP IA", template: "%s · BTP IA" },
  description: "Le logiciel tout-en-un des entreprises du BTP, piloté par l'IA.",
  appleWebApp: { capable: true, title: "BTP IA", statusBarStyle: "black" },
  icons: { icon: "/icon.svg", apple: "/icon.svg" },
};
const theme = async () => asTheme((await cookies()).get(THEME_COOKIE)?.value);
export const generateViewport = async (): Promise<Viewport> => ({ themeColor: THEME_COLOR[await theme()], width: "device-width", initialScale: 1, ...((await nativeApp()) ? { viewportFit: "cover" as const, maximumScale: 1 } : {}) });

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="fr" data-app={(await nativeApp()) ? "" : undefined} data-theme={/* Lecture du cookie : rendu dynamique, indispensable aussi pour que Next applique le nonce CSP à ses scripts. */ await theme()} className={`h-full antialiased ${geist.variable}`}>
      <body className="min-h-full">
        {children}
        <OfflineBoot />
        <Trail />
        <Pickers />
        <NativeShell />
      </body>
    </html>
  );
}
