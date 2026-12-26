/** Case à cocher avec son libellé. */
export function Check({ name, label, defaultChecked, value }: { name: string; label: React.ReactNode; defaultChecked?: boolean; value?: string }) {
  return (
    <label className="flex items-start gap-2 text-sm">
      <input type="checkbox" name={name} value={value} defaultChecked={defaultChecked} className="mt-0.5 h-4 w-4 shrink-0 accent-[var(--color-brand)]" />
      <span>{label}</span>
    </label>
  );
}

/** Choix de plusieurs éléments : des cases, plus sûres qu'une liste à touches Ctrl et utilisables au doigt. */
export function PickList({ label, name, options, selected = [], hint }: { label: string; name: string; options: { value: string; label: string }[]; selected?: string[]; hint?: string }) {
  const on = new Set(selected);
  return (
    <fieldset>
      <legend className="mb-1 text-xs font-medium text-ink-2">{label}</legend>
      <div className="max-h-52 space-y-1.5 overflow-auto rounded-lg border border-line bg-paper p-2.5">
        {[...options].sort((a, b) => Number(on.has(b.value)) - Number(on.has(a.value))).map((o) => <Check key={o.value} name={name} value={o.value} label={o.label} defaultChecked={on.has(o.value)} />)}
        {!options.length && <p className="text-sm text-muted">Aucun choix.</p>}
      </div>
      {hint && <p className="mt-1 text-xs text-muted">{hint}</p>}
    </fieldset>
  );
}
