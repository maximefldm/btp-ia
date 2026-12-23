import Link from "next/link";
import clsx from "clsx";
import type { Tone } from "@/lib/format";
import { PageIcon } from "./nav";
import { cardIcon } from "./card-icon";

/** En-tête de page. `stats` : les chiffres clés, dans l'en-tête. */
export function PageHeader({ title, subtitle, actions, stats }: { title: string; subtitle?: React.ReactNode; actions?: React.ReactNode; stats?: React.ReactNode }) {
  return (
    <header className="page-head mb-5">
    <div className="flex flex-wrap items-end justify-between gap-3">
      <div className="flex min-w-0 items-start gap-3.5">
        <PageIcon />
        <div className="min-w-0">
          <h1 className="text-2xl font-semibold leading-tight sm:text-[1.75rem]">{title}</h1>
          {subtitle && <div className="mt-1 text-sm text-muted">{subtitle}</div>}
        </div>
      </div>
      {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
    </div>
    {stats && <div className="mt-5 grid grid-cols-2 gap-3 lg:grid-cols-4">{stats}</div>}
    </header>
  );
}

export function Card({ title, icon, color, count, actions, children, className }: { title?: React.ReactNode; icon?: React.ReactNode; color?: string; count?: number; actions?: React.ReactNode; children: React.ReactNode; className?: string }) {
  if (typeof title === "string") {
    // « Heures (12) » : le nombre passe dans une pastille.
    const m = title.match(/^(.+) \((\d+)\)$/);
    if (m) [title, count] = [m[1], Number(m[2])];
    if (!icon) {
      const auto = cardIcon(title as string);
      [icon, color] = [auto.icon, color ?? auto.color];
    }
  }
  return (
    <section className={clsx("card p-4 sm:p-5", className)}>
      {(title || actions) && (
        <div className="card-head flex flex-wrap items-center justify-between gap-2" style={{ "--c": color } as React.CSSProperties}>
          {title && (
            <h2 className="flex min-w-0 items-center gap-2.5 text-base font-semibold text-ink">
              {icon && <IconTile color={color}>{icon}</IconTile>}
              <span className="min-w-0">{title}</span>
              {count != null && <span className="rounded-full bg-paper px-2 py-0.5 text-xs font-semibold tabular-nums tracking-normal text-ink-2">{count}</span>}
            </h2>
          )}
          {actions}
        </div>
      )}
      {children}
    </section>
  );
}

/** Icône dans un carré teinté : le repère visuel d'une carte ou d'une ligne. */
export function IconTile({ color = "#3f5f8a", children }: { color?: string; children: React.ReactNode }) {
  return <span aria-hidden className="tile inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg" style={{ "--c": color } as React.CSSProperties}>{children}</span>;
}

/** Phrase « Sujet : explication » dont le sujet ressort, pour parcourir une liste sans tout lire. */
export function Lead({ children }: { children: string }) {
  const i = children.indexOf(" : ");
  if (i < 0) return <span className="font-semibold text-ink">{children}</span>;
  const rest = children.slice(i + 3);
  return <><span className="block font-semibold text-ink">{children.slice(0, i)}</span><span className="block text-[13px] text-ink-2">{rest[0].toUpperCase() + rest.slice(1)}</span></>;
}

export type KeyPoint = { tone: "red" | "amber" | "green"; title: React.ReactNode; detail?: React.ReactNode };
const POINT = { red: "bg-danger", amber: "bg-[#c98a2b]", green: "bg-ok" };
/** « À retenir » en haut d'une page chargée : un fait par ligne, le plus grave d'abord. */
export function KeyPoints({ points, className }: { points: KeyPoint[]; className?: string }) {
  if (!points.length) return null;
  const order = { red: 0, amber: 1, green: 2 };
  return (
    <section aria-label="À retenir" className={clsx("card overflow-hidden", className)}>
      <ul className="divide-y divide-line">
        {[...points].sort((a, b) => order[a.tone] - order[b.tone]).map((p, i) => (
          <li key={i} className="flex gap-3.5 px-4 py-3 sm:px-5">
            <span aria-hidden className={clsx("w-1 shrink-0 rounded-full", POINT[p.tone])} />
            <div className="min-w-0 flex-1 sm:flex sm:items-baseline sm:gap-4">
              <div className="font-semibold sm:w-72 sm:shrink-0">{p.title}</div>
              {p.detail && <div className="text-sm text-ink-2">{p.detail}</div>}
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}

const tones: Record<Tone, string> = {
  gray: "bg-soft text-ink-2 border-line",
  blue: "bg-accent-soft text-accent border-[#d3e0ee]",
  green: "bg-[#ecf7ef] text-ok border-[#cfe9d6]",
  red: "bg-[#fdeeee] text-danger border-[#f6d2d2]",
  amber: "bg-[#fdf5e8] text-warn border-[#f3e1bf]",
};
export function Badge({ tone = "gray", children }: { tone?: Tone; children: React.ReactNode }) {
  return <span className={clsx("badge inline-flex items-center rounded-full border px-2 py-0.5 text-xs font-medium whitespace-nowrap", tones[tone])}>{children}</span>;
}

type BtnProps = { variant?: "primary" | "secondary" | "ghost" | "danger"; className?: string; children: React.ReactNode };
const btn = (variant: BtnProps["variant"] = "secondary") =>
  clsx(
    "press inline-flex items-center justify-center gap-1.5 rounded-lg px-3.5 py-2 text-sm font-medium transition-colors disabled:opacity-50",
    variant === "primary" && "bg-ink text-white hover:bg-ink-2",
    variant === "secondary" && "border border-line bg-paper text-ink hover:bg-soft",
    variant === "ghost" && "text-ink-2 hover:bg-soft",
    variant === "danger" && "border border-[#f6d2d2] bg-paper text-danger hover:bg-[#fdeeee]",
  );
export function Button({ variant, className, children, ...rest }: BtnProps & React.ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button className={clsx(btn(variant), className)} {...rest}>
      {children}
    </button>
  );
}
export function LinkButton({ href, variant, className, children }: BtnProps & { href: string }) {
  return (
    <Link href={href} className={clsx(btn(variant), className)}>
      {children}
    </Link>
  );
}

const inputCls = "w-full rounded-lg border border-line bg-paper px-3 py-2 text-sm focus:border-accent focus:ring-2 focus:ring-accent-soft";
export function Field({ label, name, hint, className, ...rest }: { label: string; name: string; hint?: string } & React.InputHTMLAttributes<HTMLInputElement>) {
  return (
    <label className={clsx("block", className)}>
      <span className="mb-1 block text-xs font-medium text-ink-2">{label}</span>
      <input name={name} className={inputCls} {...rest} />
      {hint && <span className="mt-1 block text-xs text-muted">{hint}</span>}
    </label>
  );
}
export function TextArea({ label, name, className, ...rest }: { label: string; name: string } & React.TextareaHTMLAttributes<HTMLTextAreaElement>) {
  return (
    <label className={clsx("block", className)}>
      <span className="mb-1 block text-xs font-medium text-ink-2">{label}</span>
      <textarea name={name} rows={3} className={inputCls} {...rest} />
    </label>
  );
}
export function Select({ label, name, options, className, ...rest }: { label: string; name: string; options: { value: string; label: string }[] } & React.SelectHTMLAttributes<HTMLSelectElement>) {
  return (
    <label className={clsx("block", className)}>
      <span className="mb-1 block text-xs font-medium text-ink-2">{label}</span>
      <select name={name} className={inputCls} {...rest}>
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
    </label>
  );
}

/** Précédent / Suivant sous une liste, en gardant les filtres. */
export function Pager({ path, params, page, more }: { path: string; params: Record<string, string | undefined>; page: number; more: boolean }) {
  if (page === 1 && !more) return null;
  const href = (p: number) => {
    const q = new URLSearchParams(Object.entries(params).filter((e): e is [string, string] => !!e[1]));
    if (p > 1) q.set("page", String(p));
    return q.size ? `${path}?${q}` : path;
  };
  return (
    <nav aria-label="Pages" className="mt-4 flex items-center justify-between gap-2 text-sm">
      {page > 1 ? <LinkButton href={href(page - 1)}>Précédent</LinkButton> : <span />}
      <span className="text-muted">Page {page}</span>
      {more ? <LinkButton href={href(page + 1)}>Suivant</LinkButton> : <span />}
    </nav>
  );
}

export function Empty({ children }: { children: React.ReactNode }) {
  return <p className="rounded-lg border border-dashed border-line-2 bg-canvas px-4 py-7 text-center text-sm text-muted">{children}</p>;
}

export function Stat({ label, value, hint, tone, icon, color, visual }: { label: string; value: React.ReactNode; hint?: React.ReactNode; tone?: "danger" | "ok"; icon?: React.ReactNode; color?: string; visual?: React.ReactNode }) {
  return (
    <div className="card stat p-4" style={{ "--c": color } as React.CSSProperties}>
      <div className="flex items-center gap-2.5 text-[13px] text-ink-2">
        {icon && (
          <IconTile color={color}>{icon}</IconTile>
        )}
        {label}
      </div>
      <div className="mt-3 flex flex-wrap items-end justify-between gap-x-2 gap-y-1">
        <div className={clsx("text-[1.6rem] font-semibold leading-none tracking-tight tabular-nums", tone === "danger" && "text-danger", tone === "ok" && "text-ok")}>{value}</div>
        {visual && <div className="shrink-0">{visual}</div>}
      </div>
      {hint && <div className="mt-2 text-xs text-muted">{hint}</div>}
    </div>
  );
}

/** Pastille aux initiales : une teinte sourde stable par personne. */
const AVATARS = ["#3f5f8a", "#3e7368", "#8a6a4a", "#5f5a8a", "#83566a", "#3e6f78"];
export function Avatar({ name, size = 32 }: { name: string; size?: number }) {
  const c = AVATARS[[...name].reduce((s, ch) => s + ch.charCodeAt(0), 0) % AVATARS.length];
  return (
    <span aria-hidden className="inline-flex shrink-0 items-center justify-center rounded-full font-semibold" style={{ width: size, height: size, fontSize: size * 0.36, background: `${c}1c`, color: c }}>
      {name.split(/\s+/).slice(0, 2).map((w) => w[0]?.toUpperCase()).join("")}
    </span>
  );
}

export function Table({ head, children }: { head: string[]; children: React.ReactNode }) {
  return (
    <div className="overflow-x-auto">
      <table className="stack w-full text-sm" style={Object.fromEntries(head.map((h, i) => [`--h${i + 1}`, JSON.stringify(h)])) as React.CSSProperties}>
        <thead>
          <tr className="border-b border-line text-left text-xs text-muted">
            {head.map((h) => (
              <th key={h} className="py-2 pr-3 font-medium">
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-line">{children}</tbody>
      </table>
    </div>
  );
}
export const Td = ({ children, className }: { children?: React.ReactNode; className?: string }) => <td data-empty={children === "—" ? "" : undefined} className={clsx("py-2.5 pr-3 align-top", className)}>{children}</td>;
