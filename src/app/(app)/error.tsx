"use client";
import { usePathname } from "next/navigation";
import Link from "@/components/link";

/** Erreur de rendu (accès refusé, donnée introuvable, panne) : message neutre, sans détail technique. */
export default function AppError({ reset }: { error: Error & { digest?: string }; reset: () => void }) {
  const path = usePathname();
  return (
    <div className="mx-auto max-w-md py-16 text-center">
      <h1 className="text-lg font-semibold">Page indisponible</h1>
      <p className="mt-2 text-sm text-muted">Cette page n&apos;existe pas, ne vous est pas accessible, ou une erreur est survenue.</p>
      <div className="mt-6 flex justify-center gap-2">
        <button onClick={reset} className="press rounded-lg border border-line bg-paper px-3.5 py-2 text-sm">
          Réessayer
        </button>
        <Link href="/" className="press rounded-lg bg-brand px-3.5 py-2 text-sm font-medium text-white">
          Accueil
        </Link>
      </div>
      <Link href={`/aide?motif=problem&page=${encodeURIComponent(path)}`} className="mt-5 inline-block py-2 text-sm underline underline-offset-4">Signaler ce problème</Link>
    </div>
  );
}
