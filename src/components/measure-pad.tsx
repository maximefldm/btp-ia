"use client";
import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { X } from "lucide-react";
import { saveMeasuresAction } from "@/app/_actions/connect";
import { parseNum } from "@/lib/forms";
import { LaserButton } from "./laser-button";
import { Badge } from "./ui";

type Row = { id: string; at: string; siteId: string; siteName: string; label: string; meters: number; by: "laser" | "hand" };
const cote = (m: number) => `${m.toLocaleString("fr-FR", { minimumFractionDigits: 3, maximumFractionDigits: 3 })} m`;
const box = "w-full rounded-lg border border-line-2 bg-paper px-3 py-2.5 text-sm";

/** Carnet de cotes : chaque mesure est d'abord gardée sur l'appareil, puis envoyée. Sans réseau, elle attend et part seule au retour. */
export function MeasurePad({ sites, owner, first }: { sites: { id: string; name: string }[]; owner: string; first?: string }) {
  const store = `btp-measures:${owner}`;
  const router = useRouter();
  const [queue, setQueue] = useState<Row[]>([]);
  const [site, setSite] = useState(first ?? sites[0]?.id ?? "");
  const [label, setLabel] = useState("");
  const [value, setValue] = useState("");
  const [note, setNote] = useState<{ tone: "ok" | "danger"; text: string } | null>(null);
  const [sending, setSending] = useState(false);

  // Le stockage local fait foi : deux onglets ouverts ne s'effacent pas l'un l'autre.
  const load = useCallback((): Row[] => {
    try {
      return JSON.parse(localStorage.getItem(store) ?? "[]") as Row[];
    } catch {
      return [];
    }
  }, [store]);
  const save = useCallback((rows: Row[]) => {
    localStorage.setItem(store, JSON.stringify(rows));
    setQueue(rows);
  }, [store]);

  const flush = useCallback(async () => {
    const rows = load();
    setQueue(rows);
    if (!rows.length || !navigator.onLine) return;
    setSending(true);
    try {
      const r = await saveMeasuresAction(rows.slice(0, 200).map(({ id, at, siteId, label: name, meters, by }) => ({ id, at, siteId, label: name, meters, by })));
      const done = new Set([...r.saved, ...r.refused]);
      save(load().filter((x) => !done.has(x.id)));
      if (r.error) setNote({ tone: "danger", text: `${r.error} Vos cotes restent gardées ici.` });
      else if (r.refused.length) setNote({ tone: "danger", text: `${r.refused.length} cote(s) refusée(s) : le chantier ne vous est plus accessible.` });
      else setNote({ tone: "ok", text: `${r.saved.length} cote(s) rangée(s) dans le chantier.` });
      if (r.saved.length) router.refresh();
    } catch {
      setNote(null); // réseau coupé en route : la file repartira
    }
    setSending(false);
  }, [load, save, router]);

  useEffect(() => {
    const start = setTimeout(() => void flush(), 0);
    const on = () => void flush();
    window.addEventListener("online", on);
    return () => {
      clearTimeout(start);
      window.removeEventListener("online", on);
    };
  }, [flush]);

  const add = (meters: number, by: Row["by"]) => {
    if (!site) return setNote({ tone: "danger", text: "Choisissez d'abord le chantier." });
    if (!(meters > 0 && meters < 100_000)) return setNote({ tone: "danger", text: "Cote à vérifier : un nombre en mètres, par exemple 3,42." });
    save([...load(), { id: crypto.randomUUID(), at: new Date().toISOString(), siteId: site, siteName: sites.find((s) => s.id === site)?.name ?? "", label: label.trim(), meters, by }]);
    setValue("");
    setLabel("");
    void flush();
  };

  if (!sites.length) return <p className="text-sm text-muted">Aucun chantier en cours ne vous est ouvert.</p>;
  return (
    <div className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-2">
        <label>
          <span className="mb-1 block text-xs font-medium text-ink-2">Chantier</span>
          <select className={box} value={site} onChange={(e) => setSite(e.target.value)}>
            {sites.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
          </select>
        </label>
        <label>
          <span className="mb-1 block text-xs font-medium text-ink-2">Nom de la prochaine cote</span>
          <input className={box} value={label} maxLength={120} placeholder="Séjour, longueur" onChange={(e) => setLabel(e.target.value)} />
        </label>
      </div>
      <LaserButton onMeters={(m) => add(m, "laser")} />
      <form className="flex items-end gap-2" onSubmit={(e) => { e.preventDefault(); add(parseNum(value), "hand"); }}>
        <label className="min-w-0 flex-1">
          <span className="mb-1 block text-xs font-medium text-ink-2">Ou tapez la cote, en mètres</span>
          <input className={box} inputMode="decimal" value={value} placeholder="3,42" required onChange={(e) => setValue(e.target.value)} />
        </label>
        <button className="press rounded-lg bg-brand px-4 py-2.5 text-sm font-medium text-white">Ajouter</button>
      </form>
      <p role="status" className={note?.tone === "danger" ? "text-sm text-danger" : "text-sm text-ok"}>{note?.text}</p>
      {queue.length > 0 && (
        <section aria-label="Cotes pas encore envoyées" className="rounded-lg border border-warn-line bg-warn-soft p-3">
          <div className="flex items-center justify-between gap-2 text-sm">
            <span className="font-semibold text-warn">{queue.length} cote(s) gardée(s) sur cet appareil</span>
            <button type="button" disabled={sending} onClick={() => void flush()} className="press rounded-lg border border-line-2 bg-paper px-3 py-1.5 text-sm">{sending ? "Envoi…" : "Envoyer"}</button>
          </div>
          <ul className="mt-2 divide-y divide-line">
            {queue.map((q) => (
              <li key={q.id} className="flex items-center gap-2 py-1.5 text-sm">
                <span className="min-w-0 flex-1 truncate">{q.label || "Sans nom"} <span className="text-muted">· {q.siteName}</span></span>
                <Badge>{q.by === "laser" ? "Télémètre" : "À la main"}</Badge>
                <span className="font-semibold tabular-nums">{cote(q.meters)}</span>
                <button type="button" aria-label="Retirer cette cote" onClick={() => save(load().filter((x) => x.id !== q.id))} className="press rounded-md p-1.5 text-muted hover:text-danger"><X size={15} aria-hidden /></button>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
