"use client";
import { useState } from "react";
import { saveConnectedAction } from "@/app/_actions/connect";
import { DEFAULT_SILENT_H, DEVICE_CATEGORIES, DEVICE_CATEGORY_KEYS, LINKED_CATEGORIES, METRICS, type DeviceCategory, type DeviceOptions, type DeviceRule } from "@/lib/connect";
import { ActionForm } from "./action-form";
import { Check } from "./check";
import { Field, Select } from "./ui";

type Opt = { value: string; label: string };
export interface DeviceDraft { id?: string; name?: string; category?: DeviceCategory; productKey?: string | null; serial?: string | null; siteId?: string | null; workerId?: string | null; stockItemId?: string | null; rules?: DeviceRule[]; options?: DeviceOptions; pending?: boolean }

const show = (n?: number | null) => (n == null ? "" : String(n).replace(".", ","));

/** Fiche d'un appareil. Les réglages affichés dépendent de ce qu'il fait. */
export function DeviceForm({ device: d = {}, sites, workers, equipment }: { device?: DeviceDraft; sites: Opt[]; workers: Opt[]; equipment: Opt[] }) {
  const [category, setCategory] = useState<DeviceCategory>(d.category ?? "sensor");
  const [worker, setWorker] = useState(d.workerId ?? "");
  const [item, setItem] = useState(d.stockItemId ?? "");
  const [limited, setLimited] = useState(!!d.options?.hours);
  const linked = LINKED_CATEGORIES.includes(category);
  const people = category === "camera" || category === "tracker" || !!worker || !!item;
  const measures = category === "sensor" || category === "safety" || category === "tracker";
  const rules = new Map(d.rules?.map((r) => [r.metric, r]));
  const fresh = !d.id || d.pending;
  return (
    <ActionForm action={saveConnectedAction} submit={d.pending ? "Accepter cet appareil" : d.id ? "Enregistrer" : "Ajouter l'appareil"} className="space-y-5">
      {d.id && <input type="hidden" name="id" value={d.id} />}
      {d.productKey && <input type="hidden" name="productKey" value={d.productKey} />}
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Nom" name="name" required maxLength={80} defaultValue={d.name} placeholder="Capteur sous-sol, mini-pelle…" />
        <label className="block">
          <span className="mb-1 block text-xs font-medium text-ink-2">Type d&apos;appareil</span>
          <select name="category" value={category} onChange={(e) => setCategory(e.target.value as DeviceCategory)} className="w-full rounded-lg border border-line-2 bg-paper px-3 py-2 text-sm">
            {DEVICE_CATEGORY_KEYS.map((k) => <option key={k} value={k}>{DEVICE_CATEGORIES[k].label}</option>)}
          </select>
          <span className="mt-1 block text-xs text-muted">{DEVICE_CATEGORIES[category].hint}</span>
        </label>
        <Select label="Chantier" name="siteId" defaultValue={d.siteId ?? ""} options={[{ value: "", label: "Aucun (dépôt, bureau)" }, ...sites]} />
        <Field label="Numéro de série (facultatif)" name="serial" maxLength={80} defaultValue={d.serial ?? ""} />
        {!item && category !== "hub" && category !== "camera" && <Select label="Confié à" name="workerId" value={worker} onChange={(e) => setWorker(e.target.value)} options={[{ value: "", label: "Personne" }, ...workers]} />}
        {!worker && category === "tracker" && <Select label="Matériel suivi" name="stockItemId" value={item} onChange={(e) => setItem(e.target.value)} options={[{ value: "", label: "Aucun" }, ...equipment]} />}
      </div>

      {worker && <p className="rounded-lg bg-soft px-3 py-2.5 text-sm">La position de la personne n&apos;est jamais gardée, sauf au moment où elle déclenche une alerte.</p>}

      {measures && (
        <fieldset>
          <legend className="text-sm font-semibold">Me prévenir si la mesure sort de ces limites</legend>
          <p className="mb-2 text-xs text-muted">Laissez vide ce que l&apos;appareil ne mesure pas. Les valeurs proposées sont un point de départ à adapter, pas des seuils réglementaires.</p>
          <div className="grid gap-x-6 gap-y-2 sm:grid-cols-2">
            {Object.entries(METRICS).map(([k, m]) => (
              <div key={k} className="flex items-center gap-2 text-sm">
                <span className="min-w-0 flex-1">{m.label} <span className="text-xs text-muted">{m.unit}</span></span>
                <input name={`min_${k}`} inputMode="text" aria-label={`${m.label}, minimum`} placeholder={m.start?.min != null ? `min ${m.start.min}` : "min"} defaultValue={show(rules.get(k)?.min)} className="w-20 rounded-lg border border-line-2 bg-paper px-2 py-1.5 text-sm" />
                <input name={`max_${k}`} inputMode="text" aria-label={`${m.label}, maximum`} placeholder={m.start?.max != null ? `max ${m.start.max}` : "max"} defaultValue={show(rules.get(k)?.max)} className="w-20 rounded-lg border border-line-2 bg-paper px-2 py-1.5 text-sm" />
              </div>
            ))}
          </div>
        </fieldset>
      )}

      {linked && (
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="M'alerter s'il se tait plus de (heures)" name="silentAfterH" type="number" min={0} max={720} defaultValue={d.options?.silentAfterH ?? DEFAULT_SILENT_H} hint="0 : jamais" />
          {category === "camera" && <Field label="Garder une photo toutes les (minutes)" name="photoEveryMin" type="number" min={5} max={1440} defaultValue={d.options?.photoEveryMin ?? 60} hint="Les autres images reçues sont jetées" />}
        </div>
      )}

      {people && (
        <fieldset className="space-y-3 rounded-lg border border-line p-3.5">
          <legend className="px-1 text-sm font-semibold">Respect des personnes</legend>
          {(category === "camera" || category === "tracker") && (
            <div className="space-y-2">
              <label className="flex items-start gap-2 text-sm">
                <input type="checkbox" name="limitHours" value="1" checked={limited} onChange={(e) => setLimited(e.target.checked)} className="mt-0.5 h-4 w-4 shrink-0 accent-[var(--color-brand)]" />
                <span>Ne rien garder en dehors des heures de travail</span>
              </label>
              {limited && (
                <div className="flex flex-wrap items-center gap-2 pl-6 text-sm">
                  Du lundi au vendredi, de
                  <input name="hourFrom" type="number" min={0} max={23} required defaultValue={d.options?.hours?.from ?? 7} aria-label="Heure de début" className="w-16 rounded-lg border border-line-2 bg-paper px-2 py-1.5" /> h à
                  <input name="hourTo" type="number" min={1} max={24} required defaultValue={d.options?.hours?.to ?? 18} aria-label="Heure de fin" className="w-16 rounded-lg border border-line-2 bg-paper px-2 py-1.5" /> h
                </div>
              )}
            </div>
          )}
          {item && <Check name="autoMove" value="1" defaultChecked={d.options?.autoMove} label="Déplacer le matériel tout seul quand sa position est confirmée deux fois. Sinon, BTP IA demande." />}
          <Check name="informed" value="1" defaultChecked={!fresh && d.options?.informed} label={<>Les personnes concernées ont été prévenues de cet appareil, de ce qu&apos;il enregistre et de sa durée de conservation.{category === "camera" && " Un panneau l'indique sur place, et elle ne filme ni la rue ni un poste de travail en continu."}</>} />
        </fieldset>
      )}
    </ActionForm>
  );
}
