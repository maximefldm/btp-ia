"use client";
import { useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import clsx from "clsx";
import { ArrowLeft, ArrowRight, ImagePlus, Upload, X } from "lucide-react";
import { addSocialPhotoAction, saveSocialAction, writeSocialAction } from "@/app/_actions/social";
import { lighten } from "@/lib/photo";
import { NETWORK_LABEL, NETWORKS, PHOTOS_MAX, STARTERS, TEXT_MAX, socialProblems, type Network } from "@/lib/social";
import { BrandIcon } from "./brand-icons";
import { Button, Card, Field, Select, TextArea } from "./ui";

type Photo = { id: string; name: string; siteId: string | null; siteName: string | null };
export interface ComposerPost { id: string | null; body: string; siteId: string | null; photoIds: string[]; photosAllowed: boolean; networks: Partial<Record<Network, string | null>>; day: string; time: string; scheduled: boolean }
const thumb = (id: string) => `/api/documents/${id}?size=thumb`;
const view = (id: string) => `/api/documents/${id}?size=view`;

/** Aperçu proche de ce que montrera le réseau : le texte y est coupé à peu près au même endroit. */
function Preview({ network, name, text, photos }: { network: Network; name: string; text: string; photos: string[] }) {
  const cut = { facebook: 400, instagram: 125, linkedin: 210 }[network];
  const words = <p className="px-3.5 py-3 text-sm whitespace-pre-line [overflow-wrap:anywhere]">{text ? <>{text.slice(0, cut)}{text.length > cut && <span className="text-muted">… voir plus</span>}</> : <span className="text-muted">Votre texte apparaîtra ici.</span>}</p>;
  const pics = photos.length > 0 && (
    <div className={clsx("relative grid gap-0.5 bg-soft", network !== "instagram" && photos.length > 1 && "grid-cols-2")}>
      {/* eslint-disable-next-line @next/next/no-img-element -- fichier privé servi avec contrôle d'accès */}
      {photos.slice(0, network === "instagram" ? 1 : 4).map((id) => <img key={id} src={view(id)} alt="" className={clsx("w-full object-cover", photos.length > 1 && network !== "instagram" ? "aspect-square" : "max-h-96")} />)}
      {photos.length > (network === "instagram" ? 1 : 4) && <span className="absolute right-2 bottom-2 rounded-full bg-black/70 px-2 py-0.5 text-xs font-medium text-white">{network === "instagram" ? `1 sur ${photos.length}` : `+ ${photos.length - 4}`}</span>}
    </div>
  );
  return (
    <div className="overflow-hidden rounded-xl border border-line bg-paper">
      <div className="flex items-center gap-2.5 px-3.5 py-3"><BrandIcon brand={network} size={30} /><p className="min-w-0 truncate text-sm font-semibold">{name}</p></div>
      {network === "instagram" ? <>{pics}{words}</> : <>{words}{pics}</>}
    </div>
  );
}

/** Écrire, choisir les photos et les réseaux, puis programmer. Rien ne part avant « Programmer » ou « Publier maintenant ». */
export function SocialComposer({ post, photos: initial, sites, accounts, company, canSend, canUpload, ai, locked }: { post: ComposerPost; photos: Photo[]; sites: { id: string; name: string }[]; accounts: Record<Network, { name: string } | null>; company: string; canSend: boolean; canUpload: boolean; ai: boolean; locked: Network[] }) {
  const router = useRouter();
  const [p, setP] = useState(post);
  const [photos, setPhotos] = useState(initial);
  const [picking, setPicking] = useState(false);
  const [shown, setShown] = useState<Network>("facebook");
  const [note, setNote] = useState<{ error?: string; ok?: string }>({});
  const [warning, setWarning] = useState<string | null>(null);
  const [busy, start] = useTransition();
  const file = useRef<HTMLInputElement>(null);
  const set = (v: Partial<ComposerPost>) => { setP((o) => ({ ...o, ...v })); setNote({}); };
  const chosen = NETWORKS.filter((n) => n in p.networks && !locked.includes(n));
  const textFor = (n: Network) => p.networks[n] || p.body;
  const problems = [...new Set(chosen.flatMap((n) => socialProblems(n, textFor(n), p.photoIds.length)))];
  const current = chosen.includes(shown) ? shown : chosen[0];
  const own = chosen.some((n) => p.networks[n] != null);
  const manual = chosen.filter((n) => !accounts[n]), auto = chosen.filter((n) => accounts[n]);
  const names = (l: Network[]) => l.map((n) => NETWORK_LABEL[n]).join(" et ").replace(/ et (?=.* et )/g, ", ");
  const listed = photos.filter((x) => !p.photoIds.includes(x.id)).sort((a, b) => Number(b.siteId === p.siteId && !!p.siteId) - Number(a.siteId === p.siteId && !!p.siteId));

  const toggle = (n: Network) => {
    const networks = { ...p.networks };
    if (n in networks) delete networks[n];
    else networks[n] = own ? p.body : null;
    set({ networks });
    if (n in networks) setShown(n);
  };
  const move = (i: number, d: number) => { const l = [...p.photoIds]; [l[i], l[i + d]] = [l[i + d], l[i]]; set({ photoIds: l }); };
  const save = (mode: "draft" | "schedule" | "now") => start(async () => {
    setNote({});
    const r = await saveSocialAction({ id: p.id, siteId: p.siteId, body: p.body, photoIds: p.photoIds, photosAllowed: p.photosAllowed, networks: chosen.map((network) => ({ network, body: p.networks[network] ?? null })), day: p.day || null, time: p.time || null, mode }).catch(() => ({ error: "Pas de réseau. Votre saisie reste à l'écran.", ok: undefined, id: undefined }));
    setNote(r);
    if (r.error || !r.id) return;
    if (mode === "draft") { setP((o) => ({ ...o, id: r.id!, scheduled: false })); if (!p.id) router.replace(`/publications/${r.id}`); }
    else router.push(mode === "now" ? `/publications/${r.id}` : `/publications?ok=${encodeURIComponent(r.ok ?? "")}`);
  });
  const write = () => start(async () => {
    setNote({}); setWarning(null);
    const r = await writeSocialAction({ about: p.body, siteId: p.siteId, photoIds: p.photoIds }).catch(() => ({ error: "Pas de réseau. Réessayez.", result: undefined }));
    if (!r.result) return setNote({ error: r.error });
    const t = r.result.texts, first = chosen[0] ?? "facebook";
    set({ body: t[first], networks: { ...p.networks, ...Object.fromEntries(chosen.map((n) => [n, n === first ? null : t[n]])) } });
    setWarning(r.result.warning);
  });
  const add = (files: FileList | null) => start(async () => {
    setNote({});
    let ids = p.photoIds;
    for (const f of [...(files ?? [])].slice(0, PHOTOS_MAX - p.photoIds.length)) {
      const fd = new FormData();
      const r = await lighten(f).then((l) => { fd.set("file", new File([l.file], l.name, { type: l.file.type || "image/jpeg" })); if (p.siteId) fd.set("siteId", p.siteId); return addSocialPhotoAction(fd); }).catch(() => ({ error: `« ${f.name} » n'a pas pu être envoyée`, photo: undefined }));
      if (!r.photo) { setNote({ error: r.error }); break; }
      const got = r.photo;
      ids = [...ids, got.id];
      setPhotos((l) => [got, ...l]);
      setP((o) => ({ ...o, photoIds: ids }));
    }
    if (file.current) file.current.value = "";
  });

  return (
    <div className="grid gap-4 *:min-w-0 lg:grid-cols-[1fr_380px]">
      <div className="space-y-4">
        <Card title="Réseaux">
          <div className="grid gap-2 sm:grid-cols-3">
            {NETWORKS.map((n) => {
              const on = n in p.networks || locked.includes(n);
              return (
                <button key={n} type="button" aria-pressed={on} disabled={locked.includes(n)} onClick={() => toggle(n)} className={clsx("press flex items-center gap-3 rounded-xl border p-3 text-left disabled:opacity-60", on ? "border-accent bg-accent-soft" : "border-line bg-paper hover:bg-soft")}>
                  <BrandIcon brand={n} size={34} />
                  <span className="min-w-0"><b className="block text-sm font-semibold">{NETWORK_LABEL[n]}</b><span className="block truncate text-xs text-ink-2">{locked.includes(n) ? "Déjà en ligne" : (accounts[n]?.name ?? "Rappel à l'heure prévue")}</span></span>
                </button>
              );
            })}
          </div>
        </Card>

        <Card title="Texte">
          {!p.body && (
            <div className="mb-3 flex flex-wrap items-center gap-2">
              <span className="text-xs text-muted">Partir d&apos;un modèle :</span>
              {STARTERS.map((s) => <button key={s.label} type="button" onClick={() => set({ body: s.text })} className="press rounded-full border border-line bg-paper px-3 py-1.5 text-[13px] hover:bg-soft">{s.label}</button>)}
            </div>
          )}
          <TextArea label={own && chosen.length > 1 ? `Texte principal (${names(chosen.filter((n) => p.networks[n] == null)) || "aucun réseau"})` : "Ce que vous voulez raconter"} name="body" rows={8} maxLength={5000} value={p.body} onChange={(e) => set({ body: e.target.value })} placeholder="Ex. On vient de finir une salle de bains à Boulogne : douche à l'italienne, carrelage grand format…" />
          <div className="mt-2 flex flex-wrap items-center gap-2">
            {ai && <Button type="button" variant="secondary" onClick={write} disabled={busy}>{busy ? "Un instant…" : "Rédiger avec l'IA"}</Button>}
            {chosen.length > 1 && <button type="button" className="press px-1 py-2 text-sm font-medium underline" onClick={() => set({ networks: Object.fromEntries(chosen.map((n, i) => [n, own || !i ? null : p.body])) })}>{own ? "Le même texte partout" : "Un texte différent par réseau"}</button>}
            {current && <span className="ml-auto text-xs tabular-nums text-muted">{p.body.trim().length.toLocaleString("fr-FR")} caractères</span>}
          </div>
          {ai && !p.body && <p className="mt-1 text-xs text-muted">L&apos;IA part de votre texte, du chantier et des photos choisis.</p>}
          {warning && <p role="status" className="mt-3 rounded-lg bg-warn-soft px-3 py-2 text-sm text-warn">À regarder avant de publier : {warning}</p>}
          {chosen.filter((n) => p.networks[n] != null).map((n) => (
            <div key={n} className="mt-4">
              <TextArea label={`Texte pour ${NETWORK_LABEL[n]}`} name={`body-${n}`} rows={6} maxLength={TEXT_MAX[n]} value={p.networks[n] ?? ""} onChange={(e) => set({ networks: { ...p.networks, [n]: e.target.value } })} onFocus={() => setShown(n)} />
            </div>
          ))}
        </Card>

        <Card title="Photos de la publication" count={p.photoIds.length || undefined}>
          {sites.length > 0 && <Select label="Chantier (facultatif)" name="siteId" value={p.siteId ?? ""} onChange={(e) => set({ siteId: e.target.value || null })} options={[{ value: "", label: "Aucun" }, ...sites.map((s) => ({ value: s.id, label: s.name }))]} className="mb-3 max-w-sm" />}
          {p.photoIds.length > 0 && (
            <ul className="mb-3 flex flex-wrap gap-3">
              {p.photoIds.map((id, i) => (
                <li key={id} className="w-28">
                  {/* eslint-disable-next-line @next/next/no-img-element -- fichier privé servi avec contrôle d'accès */}
                  <img src={thumb(id)} alt={`Photo ${i + 1}`} className="h-24 w-28 rounded-lg border border-line object-cover" />
                  <div className="flex justify-between">
                    <button type="button" aria-label={`Avancer la photo ${i + 1}`} disabled={!i} onClick={() => move(i, -1)} className="press inline-flex h-10 w-9 items-center justify-center rounded-lg hover:bg-soft disabled:opacity-25"><ArrowLeft size={16} aria-hidden /></button>
                    <button type="button" aria-label={`Retirer la photo ${i + 1}`} onClick={() => set({ photoIds: p.photoIds.filter((x) => x !== id) })} className="press inline-flex h-10 w-9 items-center justify-center rounded-lg hover:bg-soft"><X size={17} aria-hidden /></button>
                    <button type="button" aria-label={`Reculer la photo ${i + 1}`} disabled={i === p.photoIds.length - 1} onClick={() => move(i, 1)} className="press inline-flex h-10 w-9 items-center justify-center rounded-lg hover:bg-soft disabled:opacity-25"><ArrowRight size={16} aria-hidden /></button>
                  </div>
                </li>
              ))}
            </ul>
          )}
          {p.photoIds.length < PHOTOS_MAX && (
            <div className="flex flex-wrap gap-2">
              {photos.length > 0 && <Button type="button" variant="secondary" onClick={() => setPicking(!picking)} aria-expanded={picking}><ImagePlus size={16} aria-hidden /> {picking ? "Fermer" : "Choisir dans mes chantiers"}</Button>}
              {canUpload && <Button type="button" variant="secondary" disabled={busy} onClick={() => file.current?.click()}><Upload size={16} aria-hidden /> Ajouter de cet appareil</Button>}
              <input ref={file} type="file" accept="image/jpeg,image/png,image/webp,image/heic,.heic" multiple hidden aria-label="Photos de cet appareil" onChange={(e) => add(e.target.files)} />
            </div>
          )}
          {picking && p.photoIds.length < PHOTOS_MAX && (
            <div className="mt-3 grid max-h-96 grid-cols-3 gap-2 overflow-auto rounded-lg border border-line p-2 sm:grid-cols-5">
              {/* eslint-disable-next-line @next/next/no-img-element -- fichier privé servi avec contrôle d'accès */}
              {listed.map((x) => <button key={x.id} type="button" onClick={() => set({ photoIds: [...p.photoIds, x.id] })} title={[x.siteName, x.name].filter(Boolean).join(" · ")} className="press overflow-hidden rounded-lg"><img src={thumb(x.id)} alt={[x.name, x.siteName].filter(Boolean).join(", ")} loading="lazy" className="aspect-[4/3] w-full object-cover" /></button>)}
            </div>
          )}
          {p.photoIds.length > 0 && (
            <label className="mt-4 flex items-start gap-2 text-sm"><input type="checkbox" checked={p.photosAllowed} onChange={(e) => set({ photosAllowed: e.target.checked })} className="mt-0.5 h-4 w-4 shrink-0 accent-[var(--color-brand)]" /><span>J&apos;ai l&apos;accord des clients dont on voit le logement, et des personnes reconnaissables</span></label>
          )}
          <p className="mt-2 text-xs text-muted">La position GPS et les données du téléphone sont retirées des photos avant l&apos;envoi.</p>
        </Card>
      </div>

      <div className="space-y-4 lg:sticky lg:top-20 lg:self-start">
        <Card title="Date de publication">
          <div className="grid grid-cols-2 gap-3">
            <Field label="Jour" name="day" type="date" value={p.day} onChange={(e) => set({ day: e.target.value })} />
            <Field label="Heure (Paris)" name="time" type="time" value={p.time} onChange={(e) => set({ time: e.target.value })} />
          </div>
          <div className="mt-3 space-y-1 text-sm">
            {auto.length > 0 && <p><b className="font-semibold">{names(auto)}</b> : {auto.length > 1 ? "partent tout seuls" : "part tout seul"}, à cinq minutes près.</p>}
            {manual.length > 0 && <p><b className="font-semibold">{names(manual)}</b> : pas encore relié{manual.length > 1 ? "s" : ""}. Vous recevez un rappel à l&apos;heure, avec le texte et les photos prêts à partager.</p>}
            {!chosen.length && <p className="text-muted">Choisissez au moins un réseau.</p>}
          </div>
          {(p.body.trim() || p.photoIds.length > 0) && problems.length > 0 && <ul className="mt-3 space-y-1 text-sm text-warn">{problems.map((x) => <li key={x}>{x}</li>)}</ul>}
          <div className="mt-4 flex flex-wrap gap-2">
            {canSend && <Button type="button" variant="primary" disabled={busy || !chosen.length} onClick={() => save("schedule")}>{busy ? "Un instant…" : p.scheduled ? "Enregistrer" : "Programmer"}</Button>}
            {canSend && auto.length > 0 && <Button type="button" variant="secondary" disabled={busy} onClick={() => save("now")}>Publier maintenant</Button>}
            {!locked.length && <Button type="button" variant="ghost" disabled={busy} onClick={() => save("draft")}>{p.scheduled ? "Remettre en brouillon" : "Garder en brouillon"}</Button>}
          </div>
          {!canSend && <p className="mt-2 text-xs text-muted">Une personne autorisée à envoyer les campagnes programmera cette publication.</p>}
          {note.error && <p role="alert" className="mt-3 text-sm text-danger">{note.error}</p>}
          <p role="status" className="mt-1 text-sm text-ok">{note.ok}</p>
        </Card>
        {current && (
          <Card title="Aperçu">
            {chosen.length > 1 && <div role="group" aria-label="Réseau affiché" className="mb-3 flex flex-wrap gap-2">{chosen.map((n) => <button key={n} type="button" aria-pressed={n === current} onClick={() => setShown(n)} className={clsx("press rounded-lg px-3 py-1.5 text-[13px]", n === current ? "bg-brand text-white" : "border border-line bg-paper hover:bg-soft")}>{NETWORK_LABEL[n]}</button>)}</div>}
            <Preview network={current} name={accounts[current]?.name ?? company} text={textFor(current).trim()} photos={p.photoIds} />
          </Card>
        )}
      </div>
    </div>
  );
}
