/** Écran d'attente immédiat, à la forme d'une page : titre, chiffres clés, deux colonnes. */
export default function Loading() {
  return (
    <div role="status" aria-label="Ouverture de la page" className="wait">
      <div className="wait-bar h-8 w-56" />
      <div className="wait-bar mt-3 h-4 w-80 max-w-full" />
      <div className="mt-6 grid gap-4 sm:grid-cols-3">{[0, 1, 2].map((i) => <div key={i} className="wait-bar h-24" />)}</div>
      <div className="mt-4 grid gap-4 lg:grid-cols-[1fr_360px]"><div className="wait-bar h-80" /><div className="wait-bar h-60" /></div>
    </div>
  );
}
