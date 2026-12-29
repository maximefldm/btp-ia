import Link from "@/components/link";

/** Pages de compte accessibles avant la configuration de la 2FA (hors coque applicative). */
export default function AccountLayout({ children }: { children: React.ReactNode }) {
  return (
    <main className="mx-auto max-w-5xl px-4 pb-8 pt-[calc(2rem+var(--safe-top))]">
      <Link href="/" className="mb-6 inline-block text-sm text-muted hover:text-ink">← Retour à BTP IA</Link>
      {children}
    </main>
  );
}
