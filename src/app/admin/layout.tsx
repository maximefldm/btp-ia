import Link from "@/components/link";
import { requirePlatformAdmin } from "@/server/auth/session";
import { logoutAction } from "@/app/_actions/auth";

export const metadata = { title: { default: "Administration", template: "%s · Administration BTP IA" }, robots: { index: false } };

/** Administration SaaS : espace séparé de l'application des entreprises. */
export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  const admin = await requirePlatformAdmin();
  return (
    <div className="min-h-screen">
      <header className="sticky top-0 z-20 border-b border-line bg-side">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center gap-x-6 gap-y-2 px-4 py-3 md:px-8">
          <span className="text-sm font-semibold">BTP IA · Administration</span>
          <nav aria-label="Administration" className="flex gap-4 text-sm text-ink-2">
            <Link href="/admin" className="hover:text-ink">Entreprises</Link>
            <Link href="/admin/tickets" className="hover:text-ink">Support</Link>
            <Link href="/admin/plans" className="hover:text-ink">Formules</Link>
            <Link href="/admin/connect" className="hover:text-ink">Connect</Link>
            <Link href="/admin/sites" className="hover:text-ink">Sites web</Link>
          </nav>
          <div className="ml-auto flex items-center gap-4 text-xs text-ink-2">
            <span>{admin.name}</span>
            <form action={logoutAction}>
              <button className="hover:text-ink">Se déconnecter</button>
            </form>
          </div>
        </div>
      </header>
      <main className="mx-auto w-full max-w-7xl px-4 py-6 md:px-8">{children}</main>
    </div>
  );
}
