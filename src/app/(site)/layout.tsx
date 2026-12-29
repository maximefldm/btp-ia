import { siteFont } from "@/components/artisan-site/font";

/** Sites des artisans : ni menu, ni style de l'application autour. */
export default function SiteLayout({ children }: { children: React.ReactNode }) {
  return <div className={siteFont.variable}>{children}</div>;
}
