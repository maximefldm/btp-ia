"use client";
import { useState, useTransition } from "react";
import clsx from "clsx";
import { ArrowDown, ArrowUp, ImagePlus, Plus, Trash2 } from "lucide-react";
import { saveWebsiteAction, writeWebsiteAction } from "@/app/_actions/website";
import { isStock, JOBS, STOCK, stock, type StockKey } from "@/components/artisan-site/data";
import { EMERGENCIES, PARTS, QUALITY, QUALITY_MAX, REPLIES, yearsSince, type Emergency, type Reply, type WebsiteContent } from "@/lib/website";
import { Button, Card, Field, Select, TextArea } from "./ui";

type Photo = { id: string; name: string; siteName: string | null };
const COLORS = ["#2447c9", "#8c2f1c", "#0a6a70", "#f4b81a", "#1f5a3a", "#5a3d8a", "#c2410c", "#23272f"];
const thumb = (id: string) => `/api/documents/${id}?size=thumb`;
const show = (p: string) => (isStock(p) ? stock(p).small! : thumb(p));
const Tick = ({ on, set, children }: { on: boolean; set: (v: boolean) => void; children: React.ReactNode }) => (
  <label className="flex items-start gap-2 text-sm"><input type="checkbox" checked={on} onChange={(e) => set(e.target.checked)} className="mt-0.5 h-4 w-4 shrink-0 accent-[var(--color-brand)]" /><span>{children}</span></label>
);
const Tool = ({ label, onClick, disabled, children }: { label: string; onClick: () => void; disabled?: boolean; children: React.ReactNode }) => (
  <button type="button" aria-label={label} title={label} onClick={onClick} disabled={disabled} className="press inline-flex h-10 w-10 items-center justify-center rounded-lg text-ink-2 hover:bg-soft disabled:opacity-30">{children}</button>
);

const choices = (l: Record<string, string>) => [{ value: "", label: "Ne pas l'indiquer" }, ...Object.entries(l).map(([value, label]) => ({ value, label }))];

/** Contenu du site. Tout reste à l'écran jusqu'à « Enregistrer » : le site en ligne ne change pas avant. */
export function WebsiteEditor({ content, photos, hasReviews, hasAi }: { content: WebsiteContent; photos: Photo[]; hasReviews: boolean; hasAi: boolean }) {
  const [c, setC] = useState(content);
  const [about, setAbout] = useState("");
  const [picking, setPicking] = useState<number | "new" | null>(null);
  // Photo d'accueil ou d'un service en cours de choix.
  const [swap, setSwap] = useState<number | "hero" | null>(null);
  const [note, setNote] = useState<{ error?: string; ok?: string }>({});
  const [aiNote, setAiNote] = useState<{ error?: string; ok?: string }>({});
  const [dirty, setDirty] = useState(false);
  const [busy, start] = useTransition();
  const set = (v: Partial<WebsiteContent>) => { setC((o) => ({ ...o, ...v })); setDirty(true); setNote({}); };
  const text = (k: "headline" | "intro" | "city" | "area" | "phone" | "email" | "publisher" | "mediator" | "wantedDomain" | "hours") => ({ name: k, value: c[k] ?? "", onChange: (e: { target: { value: string } }) => set({ [k]: e.target.value }) });
  const service = (i: number, v: Partial<WebsiteContent["services"][number]>) => set({ services: c.services.map((s, j) => (j === i ? { ...s, ...v } : s)) });
  const quality = c.quality ?? [], years = yearsSince(c.since);
  const promise = (i: number, v: Partial<(typeof quality)[number]>) => set({ quality: quality.map((q, j) => (j === i ? { ...q, ...v } : q)) });
  const photo = (i: number, v: Partial<WebsiteContent["photos"][number]>) => set({ photos: c.photos.map((p, j) => (j === i ? { ...p, ...v } : p)) });
  const move = <T,>(l: T[], i: number, d: number) => { const n = [...l]; [n[i], n[i + d]] = [n[i + d], n[i]]; return n; };
  const used = new Set(c.photos.flatMap((p) => [p.id, p.beforeId]));

  const save = () => start(async () => {
    const r = await saveWebsiteAction({ ...c, mediator: c.mediator || null, wantedDomain: c.wantedDomain || null, hours: c.hours || null }).catch(() => ({ error: "Pas de réseau. Votre saisie reste à l'écran.", ok: undefined }));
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

  const choose = (p: string) => {
    if (swap === "hero") set({ hero: p });
    else if (swap !== null) service(swap, { photo: p });
    setSwap(null);
  };
  /* eslint-disable @next/next/no-img-element */
  const chooser = (
    <div className="mt-3 rounded-lg border border-line p-3 sm:col-span-2">
      <div className="mb-2 flex items-center justify-between gap-2"><p className="text-sm font-medium">Choisissez une photo</p><Button type="button" variant="secondary" onClick={() => setSwap(null)}>Annuler</Button></div>
      <div className="max-h-96 overflow-auto">
        <p className="mb-2 text-sm text-ink-2">{photos.length ? "Vos photos" : "Les photos que vous ajoutez à vos chantiers apparaîtront ici. En attendant, voici les nôtres."}</p>
        <div className="grid grid-cols-3 gap-2 sm:grid-cols-5 lg:grid-cols-7">{photos.map((p) => <button key={p.id} type="button" onClick={() => choose(p.id)} title={p.siteName ?? p.name} className="press overflow-hidden rounded-lg"><img src={thumb(p.id)} alt={`${p.name}${p.siteName ? `, ${p.siteName}` : ""}`} loading="lazy" className="aspect-[4/3] w-full object-cover" /></button>)}</div>
        {photos.length > 0 && <p className="mb-2 mt-4 text-sm text-ink-2">Photos d&apos;illustration fournies</p>}
        <div className="grid grid-cols-3 gap-2 sm:grid-cols-5 lg:grid-cols-7">{(Object.keys(STOCK) as StockKey[]).map((k) => <button key={k} type="button" onClick={() => choose(k)} title={STOCK[k]} className="press overflow-hidden rounded-lg"><img src={show(k)} alt={STOCK[k]} loading="lazy" className="aspect-[4/3] w-full object-cover" /></button>)}</div>
      </div>
    </div>
  );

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
        <div className="mt-4">
          <p className="mb-2 text-xs font-medium text-ink-2">Grande photo d&apos;accueil</p>
          <div className="flex flex-wrap items-center gap-3"><img src={show(c.hero)} alt="" width={208} height={117} className="h-[117px] w-[208px] rounded-lg object-cover" /><Button type="button" variant="secondary" onClick={() => setSwap("hero")}><ImagePlus size={16} aria-hidden /> Changer la photo</Button></div>
          {swap === "hero" && chooser}
        </div>
        <fieldset className="mt-4">
          <legend className="mb-2 text-xs font-medium text-ink-2">Couleur du site</legend>
          <div className="flex flex-wrap items-center gap-2">
            {COLORS.map((k) => <button key={k} type="button" aria-label={`Couleur ${k}`} aria-pressed={c.brand === k} onClick={() => set({ brand: k })} style={{ background: k }} className={clsx("press h-10 w-10 rounded-lg", c.brand === k && "ring-2 ring-accent ring-offset-2 ring-offset-paper")} />)}
            <label className="flex items-center gap-2 text-sm"><input type="color" value={c.brand} onChange={(e) => set({ brand: e.target.value })} className="h-10 w-12 rounded-lg border border-line-2 bg-paper p-1" />Autre couleur</label>
          </div>
        </fieldset>
      </Card>

      <Card title="Réactivité et devis">
        <p className="mb-3 text-sm">Affiché en grand dès l&apos;arrivée. Indiquez ce que vous tenez vraiment : le client s&apos;y fiera.</p>
        <Tick on={!!c.freeQuote} set={(v) => set({ freeQuote: v })}><b>Mes devis sont gratuits</b> : tous les boutons du site proposent un devis gratuit</Tick>
        <div className="mt-4 grid gap-3 sm:grid-cols-2">
          <Select label="Je réponds aux demandes" name="reply" value={c.reply ?? ""} onChange={(e) => set({ reply: (e.target.value || null) as Reply | null })} options={choices(REPLIES)} />
          <Select label="Je prends les urgences" name="emergency" value={c.emergency ?? ""} onChange={(e) => set({ emergency: (e.target.value || null) as Emergency | null })} options={choices(EMERGENCIES)} />
          <Field label="Jours et heures" maxLength={80} placeholder="Du lundi au samedi, 8 h à 19 h" className="sm:col-span-2" {...text("hours")} />
        </div>
      </Card>

      <Card title="Expérience et qualité">
        <div className="grid items-end gap-3 sm:grid-cols-2">
          <Field label="Dans le métier depuis (année)" name="since" type="number" inputMode="numeric" min={1900} max={new Date().getFullYear()} placeholder="2002" value={c.since ?? ""} onChange={(e) => set({ since: e.target.value ? Number(e.target.value) : null })} hint="Affiché en très grand sur l'accueil. Gardez de quoi le prouver : diplôme, contrat ou immatriculation." />
          {years > 0 && years < 100 && <p className="text-sm sm:pb-6" role="status">Le site affiche <b>{years} {years > 1 ? "ans" : "an"} d&apos;expérience</b> et compte les années tout seul.</p>}
        </div>
        <p className="mb-3 mt-5 text-sm">Votre façon de travailler, {QUALITY_MAX} points au plus. Ajoutez seulement ce qui est vrai à chaque chantier.</p>
        {quality.length > 0 && (
          <ol className="mb-3 divide-y divide-line">
            {quality.map((q, i) => (
              <li key={i} className="grid items-start gap-3 py-3 first:pt-0 sm:grid-cols-[1fr_2fr_auto]">
                <Field label="Engagement" name={`quality${i}`} maxLength={60} value={q.title} onChange={(e) => promise(i, { title: e.target.value })} />
                <Field label="En une phrase" name={`qualityText${i}`} maxLength={160} value={q.text} onChange={(e) => promise(i, { text: e.target.value })} />
                <div className="sm:pt-6"><Tool label="Retirer cet engagement" onClick={() => set({ quality: quality.filter((_, j) => j !== i) })}><Trash2 size={18} aria-hidden /></Tool></div>
              </li>
            ))}
          </ol>
        )}
        {quality.length < QUALITY_MAX && (
          <div className="flex flex-wrap gap-2">
            {[...QUALITY.filter((q) => !quality.some((x) => x.title === q.title)), { title: "", text: "" }].map((q) => <Button key={q.title} type="button" variant="secondary" onClick={() => set({ quality: [...quality, q] })}><Plus size={16} aria-hidden /> {q.title || "Écrire le mien"}</Button>)}
          </div>
        )}
      </Card>

      <Card title="Services">
        <p className="mb-3 text-sm">Ce que vous faites, une photo et une phrase par service. Vos propres photos donnent plus confiance que les nôtres.</p>
        <ol className="divide-y divide-line">
          {c.services.map((s, i) => (
            <li key={i} className="grid gap-3 py-4 first:pt-0 sm:grid-cols-[14rem_1fr]">
              <div>
                <img src={show(s.photo)} alt="" width={208} height={138} className="h-[138px] w-[208px] rounded-lg object-cover" />
                <div className="mt-1 flex">
                  <Tool label="Changer la photo" onClick={() => setSwap(i)}><ImagePlus size={18} aria-hidden /></Tool>
                  <Tool label="Monter" disabled={!i} onClick={() => { setSwap(null); set({ services: move(c.services, i, -1) }); }}><ArrowUp size={18} aria-hidden /></Tool>
                  <Tool label="Descendre" disabled={i === c.services.length - 1} onClick={() => { setSwap(null); set({ services: move(c.services, i, 1) }); }}><ArrowDown size={18} aria-hidden /></Tool>
                  <Tool label="Retirer ce service" disabled={c.services.length === 1} onClick={() => { setSwap(null); set({ services: c.services.filter((_, j) => j !== i) }); }}><Trash2 size={18} aria-hidden /></Tool>
                </div>
              </div>
              <div className="space-y-3">
                <Field label="Titre" name={`title${i}`} maxLength={80} value={s.title} onChange={(e) => service(i, { title: e.target.value })} />
                <TextArea label="Texte" name={`text${i}`} maxLength={400} value={s.text} onChange={(e) => service(i, { text: e.target.value })} />
              </div>
              {swap === i && chooser}
            </li>
          ))}
        </ol>
        {c.services.length < 8 && <Button type="button" variant="secondary" onClick={() => { set({ services: [...c.services, { photo: c.hero, title: "", text: "" }] }); setSwap(c.services.length); }}><Plus size={16} aria-hidden /> Ajouter un service</Button>}
      </Card>

      <Card title="Travaux proposés dans la demande de devis">
        <div className="grid gap-2 sm:grid-cols-2">
          {PARTS.map((p) => <Tick key={p} on={c.jobs.includes(p)} set={(v) => set({ jobs: PARTS.filter((x) => (x === p ? v : c.jobs.includes(x))) })}>{JOBS[p]}</Tick>)}
        </div>
      </Card>

      <Card title="Photos de chantiers" count={c.photos.length || undefined}>
        <p className="mb-3 text-sm">Douze photos au plus, prises dans vos chantiers. Avec une photo « avant », le visiteur compare avec le doigt.</p>
        <ul className="divide-y divide-line">
          {c.photos.map((p, i) => (
            <li key={`${p.id}${i}`} className="grid gap-3 py-4 first:pt-0 sm:grid-cols-[14rem_1fr]">
              <div>
                <div className="flex gap-2">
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
        {(c.photos.length > 0 || [c.hero, ...c.services.map((s) => s.photo)].some((p) => !isStock(p))) && <div className="mt-4"><Tick on={c.photosAllowed} set={(v) => set({ photosAllowed: v })}>J&apos;ai l&apos;accord des clients dont on voit le logement, et des personnes reconnaissables</Tick></div>}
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
