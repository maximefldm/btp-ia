import Link from "@/components/link";

/** Onglets d'une page, chacun avec son adresse. */
export function Tabs({ items, current, label }: { items: { key: string; href: string; label: string; count?: number }[]; current: string; label: string }) {
  return (
    <nav aria-label={label} className="mb-4 flex flex-wrap gap-2">
      {items.map((t) => (
        <Link key={t.key} href={t.href} aria-current={t.key === current ? "page" : undefined} className="rounded-full border border-line px-3 py-1.5 text-sm aria-[current=page]:border-brand aria-[current=page]:bg-brand aria-[current=page]:text-white">
          {t.label}{t.count ? ` · ${t.count}` : ""}
        </Link>
      ))}
    </nav>
  );
}
