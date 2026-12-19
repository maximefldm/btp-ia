import type { Metadata, Viewport } from "next";
import "./globals.css";
import { OfflineBoot } from "@/components/offline-boot";

export const metadata: Metadata = {
  title: { default: "BTP Pro", template: "%s · BTP Pro" },
  description: "Le logiciel tout-en-un des entreprises du BTP, piloté par l'IA.",
  appleWebApp: { capable: true, title: "BTP Pro", statusBarStyle: "default" },
  icons: { icon: "/icon.svg", apple: "/icon.svg" },
};
export const viewport: Viewport = { themeColor: "#0b0b0c", width: "device-width", initialScale: 1 };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="fr" className="h-full antialiased">
      <body className="min-h-full">
        {children}
        <OfflineBoot />
      </body>
    </html>
  );
}
