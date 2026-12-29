import { inkOn } from "./artisan-site/data";

/** Cadre des pages de paiement : le nom, le logo et la couleur de l'entreprise, pas ceux de BTP IA. */
export function PayFrame({ name, logo, brand, children }: { name: string; logo: string | null; brand: string | null; children: React.ReactNode }) {
  const color = brand ?? "#1c2130";
  return (
    <div data-theme="light" className="min-h-dvh bg-canvas text-ink [&_button.bg-brand]:w-full [&_button.bg-brand]:py-3 [&_button.bg-brand]:text-base [&_button.bg-brand]:text-[var(--pay-ink)]" style={{ "--color-brand": color, "--color-accent": inkOn(color) === "#ffffff" ? color : "#1c2130", "--pay-ink": inkOn(color) } as React.CSSProperties}>
      <main className="mx-auto w-full max-w-lg px-4 pb-10 pt-[calc(1.5rem+var(--safe-top))] sm:pt-12">
        <header className="mb-6 flex min-h-12 items-center gap-3">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          {logo ? <img src={logo} alt={name} className="max-h-14 max-w-[220px] object-contain" /> : (
            <><span aria-hidden className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-brand text-lg font-semibold text-[var(--pay-ink)]">{name.trim()[0]?.toUpperCase()}</span><span className="min-w-0 text-lg font-semibold [overflow-wrap:anywhere]">{name}</span></>
          )}
        </header>
        {children}
      </main>
    </div>
  );
}
