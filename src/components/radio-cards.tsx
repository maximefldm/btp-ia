import clsx from "clsx";

/** Un choix parmi quelques-uns, en grandes cartes : le titre dit le choix, la phrase dit ce que ça change. */
export function RadioCards({ name, legend, options, defaultValue, className }: { name: string; legend: string; options: { value: string; title: string; text?: string }[]; defaultValue?: string; className?: string }) {
  return (
    <fieldset className={className}>
      <legend className="mb-3 text-lg font-semibold">{legend}</legend>
      <div className={clsx("grid gap-3", options.length > 2 ? "lg:grid-cols-3" : "sm:grid-cols-2")}>
        {options.map((o) => (
          <label key={o.value} className="flex cursor-pointer gap-3 rounded-2xl border border-line-2 bg-paper p-4 has-checked:border-brand has-checked:bg-accent-soft has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-accent">
            <input type="radio" name={name} value={o.value} defaultChecked={defaultValue === o.value} className="mt-1 h-5 w-5 shrink-0 accent-[var(--color-brand)]" />
            <span><span className="block font-semibold">{o.title}</span>{o.text && <span className="mt-0.5 block text-sm text-ink-2">{o.text}</span>}</span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}
