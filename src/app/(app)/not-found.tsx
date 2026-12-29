import Link from "@/components/link";

export default function NotFound() {
  return (
    <div className="mx-auto max-w-md py-16 text-center">
      <h1 className="text-lg font-semibold">Introuvable</h1>
      <p className="mt-2 text-sm text-muted">Cette page n&apos;existe pas, a été supprimée ou ne vous est pas accessible.</p>
      <Link href="/" className="press mt-6 inline-block rounded-lg bg-brand px-3.5 py-2 text-sm font-medium text-white">
        Accueil
      </Link>
    </div>
  );
}
