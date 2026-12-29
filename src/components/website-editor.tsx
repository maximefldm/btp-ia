"use client";
import { useState, useTransition } from "react";
import clsx from "clsx";
import { ArrowDown, ArrowUp, ImagePlus, Plus, Trash2 } from "lucide-react";
import { saveWebsiteAction, writeWebsiteAction } from "@/app/_actions/website";
import { JOBS } from "@/components/artisan-site/data";
import { PARTS, VIEWS, type WebsiteContent } from "@/lib/website";
import { Button, Card, Field, Select, TextArea } from "./ui";

type Photo = { id: string; name: string; siteName: string | null };
const COLORS = ["#2447c9", "#8c2f1c", "#0a6a70", "#f4b81a", "#1f5a3a", "#5a3d8a", "#c2410c", "#23272f"];
const thumb = (id: string) => `/api/documents/${id}?size=thumb`;
const Tick = ({ on, set, children }: { on: boolean; set: (v: boolean) => void; children: React.ReactNode }) => (
  <label className="flex items-start gap-2 text-sm"><input type="checkbox" checked={on} onChange={(e) => set(e.target.checked)} className="mt-0.5 h-4 w-4 shrink-0 accent-[var(--color-brand)]" /><span>{children}</span></label>
);
const Tool = ({ label, onClick, disabled, children }: { label: string; onClick: () => void; disabled?: boolean; children: React.ReactNode }) => (
  <button type="button" aria-label={label} title={label} onClick={onClick} disabled={disabled} className="press inline-flex h-10 w-10 items-center justify-center rounded-lg text-ink-2 hover:bg-soft disabled:opacity-30">{children}</button>
);

/** Contenu du site. Tout reste à l'écran jusqu'à « Enregistrer » : le site en ligne ne change pas avant. */
export function WebsiteEditor({ content, photos, hasReviews, hasAi }: { content: WebsiteContent; photos: Photo[]; hasReviews: boolean; hasAi: boolean }) {
  const [c, setC] = useState(content);
  const [about, setAbout] = useState("");
  const [picking, setPicking] = useState<number | "new" | null>(null);
  const [note, setNote] = useState<{ error?: string; ok?: string }>({});
  const [aiNote, setAiNote] = useState<{ error?: string; ok?: string }>({});
  const [dirty, setDirty] = useState(false);
  const [busy, start] = useTransition();
  const set = (v: Partial<WebsiteContent>) => { setC((o) => ({ ...o, ...v })); setDirty(true); setNote({}); };
  const text = (k: "headline" | "intro" | "city" | "area" | "phone" | "email" | "publisher" | "mediator" | "wantedDomain") => ({ name: k, value: c[k] ?? "", onChange: (e: { target: { value: string } }) => set({ [k]: e.target.value }) });
  const step = (i: number, v: Partial<WebsiteContent["steps"][number]>) => set({ steps: c.steps.map((s, j) => (j === i ? { ...s, ...v } : s)) });
  const photo = (i: number, v: Partial<WebsiteContent["photos"][number]>) => set({ photos: c.photos.map((p, j) => (j === i ? { ...p, ...v } : p)) });
  const move = <T,>(l: T[], i: number, d: number) => { const n = [...l]; [n[i], n[i + d]] = [n[i + d], n[i]]; return n; };
  const free = VIEWS.filter((v) => !c.steps.some((s) => s.pose === v.value));
  const used = new Set(c.photos.flatMap((p) => [p.id, p.beforeId]));

  const save = () => start(async () => {
    const r = await saveWebsiteAction({ ...c, mediator: c.mediator || null, wantedDomain: c.wantedDomain || null }).catch(() => ({ error: "Pas de réseau. Votre saisie reste à l'écran.", ok: undefined }));
    setNote({ error: r?.error, ok: r?.ok });
    if (!r?.error) setDirty(false);
  });
  const write = () => start(async () => {
    setAiNote({});
    const r = await writeWebsiteAction(about).catch(() => ({ error: "Pas de réseau. Réessayez.", texts: undefined }));
    if (r.texts) set(r.texts);
    setAiNote(r.error ? { error: r.error } : { ok: "Textes proposés plus bas. Relisez-les, puis enregistrez." });
  });
  const pick = (id: string) => {
    if (picking === "new") set({ photos: [...c.photos, { id, title: "Chantier", note: null, beforeId: null }] });
    else if (picking !== null) photo(picking, { beforeId: id });
    setPicking(null);
  };

  return (
    <div className="space-y-4">
      {hasAi && (
        <Card title="Faire écrire les textes">
          <p className="mb-3 text-sm">Racontez votre métier comme à un client : ce que vous faites, où, depuis quand, ce qui compte pour vous. L&apos;IA n&apos;ajoute rien que vous n&apos;ayez dit.</p>
          <TextArea label="Votre entreprise avec vos mots" name="about" rows={4} maxLength={4000} value={about} onChange={(e) => setAbout(e.target.value)} />
          <div className="mt-3 flex flex-wrap items-center gap-3">
            <Button type="button" variant="secondary" onClick={write} disabled={busy || about.trim().length < 40}>{busy ? "Un instant…" : "Proposer les textes"}</Button>
            {aiNote.error && <p role="alert" className="text-sm text-danger">{aiNote.error}</p>}
            <p role="status" className="text-sm text-ok">{aiNote.ok}</p>
          </div>
        </Card>
      )}

      <Card title="Accueil">
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Grand titre" maxLength={90} className="sm:col-span-2" {...text("headline")} />
          <TextArea label="Présentation" maxLength={400} className="sm:col-span-2" {...text("intro")} />
          <Field label="Ville" maxLength={80} {...text("city")} />
          <Field label="Zone d'intervention" maxLength={120} {...text("area")} />
          <Field label="Téléphone" type="tel" maxLength={30} {...text("phone")} />
          <Field label="Email" type="email" maxLength={200} {...text("email")} />
        </div>
        <fieldset className="mt-4">
          <legend className="mb-2 text-xs font-medium text-ink-2">Couleur du site, de la porte et des volets</legend>
          <div className="flex flex-wrap items-center gap-2">
            {COLORS.map((k) => <button key={k} type="button" aria-label={`Couleur ${k}`} aria-pressed={c.brand === k} onClick={() => set({ brand: k })} style={{ background: k }} className={clsx("press h-10 w-10 rounded-lg", c.brand === k && "ring-2 ring-accent ring-offset-2 ring-offset-paper")} />)}
            <label className="flex items-center gap-2 text-sm"><input type="color" value={c.brand} onChange={(e) => set({ brand: e.target.value })} className="h-10 w-12 rounded-lg border border-line-2 bg-paper p-1" />Autre couleur</label>
          </div>
        </fieldset>
      </Card>

      <Card title="Étapes de la maison en 3D">
        <p className="mb-3 text-sm">Quand le visiteur fait défiler la page, la maison passe d&apos;une vue à l&apos;autre dans cet ordre.</p>
        <ol className="divide-y divide-line">
          {c.steps.map((s, i) => (
            <li key={s.pose} className="grid gap-3 py-4 first:pt-0 sm:grid-cols-[14rem_1fr]">
              <div>
                <Select label={`Vue ${i + 1}`} name={`pose${i}`} value={s.pose} onChange={(e) => step(i, { pose: e.target.value as typeof s.pose })} options={VIEWS.filter((v) => v.value === s.pose || free.includes(v))} />
                <div className="mt-1 flex">
                  <Tool label="Monter" disabled={!i} onClick={() => set({ steps: move(c.steps, i, -1) })}><ArrowUp size={18} aria-hidden /></Tool>
                  <Tool label="Descendre" disabled={i === c.steps.length - 1} onClick={() => set({ steps: move(c.steps, i, 1) })}><ArrowDown size={18} aria-hidden /></Tool>
                  <Tool label="Retirer cette étape" disabled={c.steps.length === 1} onClick={() => set({ steps: c.steps.filter((_, j) => j !== i) })}><Trash2 size={18} aria-hidden /></Tool>
                </div>
              </div>
              <div className="space-y-3">
                <Field label="Titre" name={`title${i}`} maxLength={80} value={s.title} onChange={(e) => step(i, { title: e.target.value })} />
                <TextArea label="Texte" name={`text${i}`} maxLength={400} value={s.text} onChange={(e) => step(i, { text: e.target.value })} />
              </div>
            </li>
          ))}
        </ol>
        {c.steps.length < 8 && free.length > 0 && <Button type="button" variant="secondary" onClick={() => set({ steps: [...c.steps, { pose: free[0].value, title: "", text: "" }] })}><Plus size={16} aria-hidden /> Ajouter une étape</Button>}
      </Card>

      <Card title="Travaux proposés dans la demande de devis">
        <div className="grid gap-2 sm:grid-cols-2">
          {PARTS.map((p) => <Tick key={p} on={c.jobs.includes(p)} set={(v) => set({ jobs: PARTS.filter((x) => (x === p ? v : c.jobs.includes(x))) })}>{JOBS[p].label}</Tick>)}
        </div>
      </Card>

      <Card title="Photos de chantiers" count={c.photos.length || undefined}>
        <p className="mb-3 text-sm">Douze photos au plus, prises dans vos chantiers. Avec une photo « avant », le visiteur compare avec le doigt.</p>
        <ul className="divide-y divide-line">
          {c.photos.map((p, i) => (
            <li key={`${p.id}${i}`} className="grid gap-3 py-4 first:pt-0 sm:grid-cols-[14rem_1fr]">
              <div>
                <div className="flex gap-2">
                  {/* eslint-disable @next/next/no-img-element */}
                  <img src={thumb(p.id)} alt="" width={104} height={78} className="h-[78px] w-[104px] rounded-lg object-cover" />
                  {p.beforeId && <img src={thumb(p.beforeId)} alt="Avant travaux" width={104} height={78} className="h-[78px] w-[104px] rounded-lg object-cover" />}
                </div>
                <div className="mt-1 flex">
                  <Tool label="Monter" disabled={!i} onClick={() => set({ photos: move(c.photos, i, -1) })}><ArrowUp size={18} aria-hidden /></Tool>
                  <Tool label="Descendre" disabled={i === c.photos.length - 1} onClick={() => set({ photos: move(c.photos, i, 1) })}><ArrowDown size={18} aria-hidden /></Tool>
                  <Tool label="Retirer cette photo" onClick={() => set({ photos: c.photos.filter((_, j) => j !== i) })}><Trash2 size={18} aria-hidden /></Tool>
                </div>
              </div>
              <div className="space-y-3">
                <Field label="Titre" name={`photo${i}`} maxLength={80} value={p.title} onChange={(e) => photo(i, { title: e.target.value })} />
                <Field label="Précision (facultatif)" name={`note${i}`} maxLength={160} value={p.note ?? ""} onChange={(e) => photo(i, { note: e.target.value || null })} />
                <button type="button" className="press text-sm font-medium underline" onClick={() => (p.beforeId ? photo(i, { beforeId: null }) : setPicking(i))}>{p.beforeId ? "Retirer la photo « avant »" : "Ajouter la photo « avant »"}</button>
              </div>
            </li>
          ))}
        </ul>
        {picking !== null ? (
          <div className="mt-3 rounded-lg border border-line p-3">
            <div className="mb-2 flex items-center justify-between gap-2"><p className="text-sm font-medium">{picking === "new" ? "Choisissez une photo" : `Photo avant travaux pour « ${c.photos[picking]?.title ?? ""} »`}</p><Button type="button" variant="secondary" onClick={() => setPicking(null)}>Annuler</Button></div>
            <div className="grid max-h-96 grid-cols-3 gap-2 overflow-auto sm:grid-cols-5 lg:grid-cols-7">
              {photos.filter((p) => !used.has(p.id)).map((p) => <button key={p.id} type="button" onClick={() => pick(p.id)} title={p.siteName ?? p.name} className="press overflow-hidden rounded-lg"><img src={thumb(p.id)} alt={`${p.name}${p.siteName ? `, ${p.siteName}` : ""}`} loading="lazy" className="aspect-[4/3] w-full object-cover" /></button>)}
            </div>
          </div>
        ) : photos.some((p) => !used.has(p.id)) ? (
          c.photos.length < 12 && <Button type="button" variant="secondary" onClick={() => setPicking("new")}><ImagePlus size={16} aria-hidden /> Ajouter une photo</Button>
        ) : !c.photos.length && <p className="text-sm text-muted">Aucune photo pour l&apos;instant. Celles que vous ajoutez à vos chantiers apparaîtront ici.</p>}
        {c.photos.length > 0 && <div className="mt-4"><Tick on={c.photosAllowed} set={(v) => set({ photosAllowed: v })}>J&apos;ai l&apos;accord des clients dont on voit le logement, et des personnes reconnaissables</Tick></div>}
      </Card>

      <Card title="Options et mentions obligatoires">
        <div className="space-y-2">
          <Tick on={c.follow} set={(v) => set({ follow: v })}>J&apos;ouvre l&apos;espace client de BTP IA à mes clients : le dire sur le site</Tick>
          {(hasReviews || c.reviews) && <Tick on={c.reviews} set={(v) => set({ reviews: v })}>Montrer mes six derniers avis Google écrits, bons ou mauvais</Tick>}
        </div>
        <div className="mt-4 grid gap-3 sm:grid-cols-2">
          <Field label="Responsable du site (nom et prénom)" maxLength={120} {...text("publisher")} />
          <Field label="Adresse souhaitée" maxLength={70} placeholder="dupont-toiture.fr" hint="Offerte la première année, à votre nom. Nous vérifions qu'elle est libre." {...text("wantedDomain")} />
          <TextArea label="Médiateur de la consommation (nom et adresse)" rows={2} maxLength={300} className="sm:col-span-2" {...text("mediator")} />
        </div>
        <p className="mt-2 text-xs text-muted">Une entreprise qui travaille pour des particuliers doit indiquer son médiateur. SIRET, adresse et assurance viennent des paramètres de l&apos;entreprise.</p>
      </Card>

      <div className="sticky bottom-[calc(4.5rem+env(safe-area-inset-bottom))] z-10 flex flex-wrap items-center gap-3 rounded-xl border border-line bg-paper p-3 shadow-lg md:bottom-4">
        <Button type="button" variant="primary" onClick={save} disabled={busy || !dirty}>{busy ? "Un instant…" : "Enregistrer"}</Button>
        {note.error ? <p role="alert" className="text-sm text-danger">{note.error}</p> : <p role="status" className={clsx("text-sm", note.ok && !dirty ? "text-ok" : "text-ink-2")}>{dirty ? "Modifications pas encore enregistrées" : note.ok}</p>}
      </div>
    </div>
  );
}
