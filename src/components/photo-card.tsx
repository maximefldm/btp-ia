import clsx from "clsx";
import Link from "@/components/link";

/** Une fiche en photo : le chantier, le bâtiment ou le client se reconnaît avant d'être lu. */
export function PhotoCard({ href, photo, title, subtitle, tag, tall, children }: { href: string; photo: string; title: string; subtitle?: string; tag?: React.ReactNode; tall?: boolean; children?: React.ReactNode }) {
  return (
    <Link href={href} className="press card group flex h-full flex-col overflow-hidden hover:border-line-2">
      <span className={clsx("photo relative block shrink-0", tall ? "h-52" : "h-40")}>
        {/* eslint-disable-next-line @next/next/no-img-element -- photo du chantier, servie après contrôle des droits. */}
        <img src={photo} alt="" loading="lazy" className="absolute inset-0 h-full w-full object-cover" />
        {tag && <span className="absolute right-3 top-3 z-1">{tag}</span>}
        <span className="absolute inset-x-4 bottom-3 z-1 text-white"><span className="line-clamp-2 text-lg font-semibold leading-tight">{title}</span>{subtitle && <span className="block truncate text-sm text-white/85">{subtitle}</span>}</span>
      </span>
      {children && <span className="flex flex-1 flex-col p-4 text-[15px]">{children}</span>}
    </Link>
  );
}
/** État posé sur une photo : fond plein, pour rester lisible sur n'importe quelle image. */
export function PhotoTag({ tone = "plain", children }: { tone?: "plain" | "red" | "amber" | "green"; children: React.ReactNode }) {
  return <span className={clsx("rounded-full px-2.5 py-1 text-[13px] font-semibold", { plain: "bg-[#0a0e1ce6] text-white", red: "bg-[#ffb3ac] text-[#4a0d08]", amber: "bg-[#ffce8f] text-[#4a2800]", green: "bg-[#a9efc0] text-[#07371a]" }[tone])}>{children}</span>;
}
export const PhotoGrid = ({ children }: { children: React.ReactNode }) => <ul className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">{children}</ul>;

/** Page encore vide : à quoi elle sert, en une photo, une phrase et un bouton. */
export function PhotoIntro({ photo, title, text, steps, children }: { photo: string; title: string; text: string; steps?: string[]; children?: React.ReactNode }) {
  return (
    <section className="card grid overflow-hidden md:grid-cols-[1.1fr_1fr]">
      <div className="photo relative h-48 md:h-auto md:min-h-80">
        {/* eslint-disable-next-line @next/next/no-img-element -- photo fournie avec l'application. */}
        <img src={photo} alt="" className="absolute inset-0 h-full w-full object-cover" />
      </div>
      <div className="flex flex-col justify-center p-6 md:p-9">
        <h2 className="text-2xl font-semibold leading-tight text-balance md:text-3xl">{title}</h2>
        <p className="mt-2.5 text-[17px] leading-relaxed text-ink-2">{text}</p>
        {steps && <ol className="mt-5 space-y-2.5 text-[15px]">{steps.map((s, i) => <li key={s} className="flex items-center gap-3"><span aria-hidden className="tile-module flex h-8 w-8 shrink-0 items-center justify-center rounded-lg font-semibold">{i + 1}</span>{s}</li>)}</ol>}
        {children && <div className="mt-6 flex flex-wrap gap-2.5">{children}</div>}
      </div>
    </section>
  );
}
