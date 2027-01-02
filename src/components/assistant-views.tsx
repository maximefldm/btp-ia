"use client";
import { useCallback, useEffect, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { ArrowUpRight, BellRing, Check, CreditCard, Landmark, LoaderCircle, Maximize2, Minimize2, Rotate3d, SlidersHorizontal } from "lucide-react";
import clsx from "clsx";
import Link from "@/components/link";
import { refuseTipAction } from "@/app/_actions/assistant-views";
import { connectImapAction } from "@/app/_actions/connections";
import { answerGuideAction } from "@/app/_actions/guide";
import type { ChatView, LinkView, SettingView } from "@/lib/assistant-views";
import type { DrawingData } from "@/lib/drawing";
import { EMBED } from "@/lib/embed";
import { settingLabel } from "@/lib/guide";
import { startLevel } from "@/lib/levels";
import { MAIL_HOSTS, hostOf, isMicrosoft } from "@/lib/mail-hosts";
import { BrandIcon, type Brand } from "./brand-icons";
import { PlanThumb } from "./plan-thumb";
import { PushToggle } from "./push-toggle";
import { ThreeView, type View3D } from "./three-view";

const b = "press inline-flex min-h-11 items-center justify-center gap-2 rounded-xl px-4 text-[15px] font-semibold disabled:opacity-50";
const main = clsx(b, "bg-brand text-brand-ink"), soft = clsx(b, "border border-line-2 bg-paper hover:bg-soft");
/** Envoyé quand la personne revient après avoir relié un compte : l'assistant reprend sa tâche. */
export const LINKED = "C'est relié. Reprenez là où on en était.";

/** Données relues à chaque affichage : un compte relié hier ne se propose plus aujourd'hui. */
function useView<T>(query: string) {
  const [d, setD] = useState<{ data?: T; error?: string }>({});
  const load = useCallback(async () => {
    try {
      const res = await fetch(`/api/ai/view?${query}`), data = await res.json();
      setD(res.ok ? { data } : { error: data.error });
    } catch { setD((x) => (x.data ? x : { error: "Pas de réseau pour afficher la suite." })); }
  }, [query]);
  useEffect(() => { const t = setTimeout(load, 0); return () => clearTimeout(t); }, [load]);
  return { ...d, load };
}

/** Sous une réponse : boutons pour relier, réglages à valider, maison en 3D, page de l'application. `old` : la même chose est affichée plus bas. */
export function AssistantViews({ views, conversationId, live, old, onAsk }: { views: ChatView[]; conversationId: string | null; /** Dernière réponse : la 3D et les pages s'ouvrent d'elles-mêmes. */ live: boolean; old?: (v: ChatView) => boolean; onAsk?: (text: string) => void }) {
  return (
    <div className="space-y-3">
      {views.map((v, i) => {
        if (old?.(v)) return null;
        switch (v.kind) {
          case "links": return <Links key={i} keys={v.keys} conversationId={conversationId} onAsk={onAsk} />;
          case "settings": return <Settings key={i} items={v.items} onAsk={onAsk} />;
          case "house": return <House key={i} id={v.id} live={live} />;
          case "page": return <Page key={i} href={v.href} title={v.title} live={live} />;
        }
      })}
    </div>
  );
}

// ---------- Relier un compte ----------

function LinkMark({ brand }: { brand: string }) {
  const Icon = { bank: Landmark, card: CreditCard, bell: BellRing }[brand];
  if (Icon) return <span aria-hidden className="tile flex h-10 w-10 shrink-0 items-center justify-center rounded-xl"><Icon size={20} /></span>;
  return <BrandIcon brand={({ phone: "call", invoice: "einvoice" }[brand] ?? brand) as Brand} size={40} />;
}
const STATE: Record<LinkView["state"], [string, string]> = { on: ["Relié", "text-ok"], waiting: ["En cours", "text-warn"], broken: ["À reconnecter", "text-danger"], off: ["Pas relié", "text-ink-2"], soon: ["Pas encore ouvert", "text-ink-2"], computer: ["Sur ordinateur", "text-ink-2"], denied: ["Réservé au patron", "text-ink-2"] };

function Links({ keys, conversationId, onAsk }: { keys: string[]; conversationId: string | null; onAsk?: (text: string) => void }) {
  const { data, error, load } = useView<{ links: LinkView[]; push: { key: string | null; native: { ios: boolean; android: boolean } } }>(`kind=links&items=${keys.join("|")}`);
  const [refused, setRefused] = useState(false);
  // Retour d'une page ouverte à côté (WhatsApp, compte de paiement) : l'état se relit.
  useEffect(() => { const back = () => { if (document.visibilityState === "visible") void load(); }; document.addEventListener("visibilitychange", back); return () => document.removeEventListener("visibilitychange", back); }, [load]);
  if (error) return <p className="text-sm text-ink-2">{error}</p>;
  if (!data) return <div aria-busy className="card h-24 animate-pulse" />;
  const open = data.links.some((l) => ["off", "broken"].includes(l.state) && l.ways.length);
  return (
    <section aria-label="Comptes à relier" className="card divide-y divide-line overflow-hidden">
      {data.links.map((l) => <LinkRow key={l.key} l={l} alone={data.links.length === 1} push={data.push} conversationId={conversationId} onLinked={() => { void load(); onAsk?.(LINKED); }} reload={load} />)}
      {open && !refused && data.links.length < 4 && <div className="px-4 py-2"><button type="button" onClick={() => { setRefused(true); void refuseTipAction(data.links.filter((l) => l.state === "off").map((l) => l.key)).catch(() => {}); }} className="press min-h-10 text-sm text-ink-2 hover:text-ink">Pas maintenant</button></div>}
      {refused && <p role="status" className="px-4 py-3 text-sm text-ink-2">D&apos;accord, je ne vous en reparle pas de moi-même. Dites-le-moi le jour où vous voulez le faire.</p>}
    </section>
  );
}

function LinkRow({ l, alone, push, conversationId, onLinked, reload }: { l: LinkView; alone: boolean; push: { key: string | null; native: { ios: boolean; android: boolean } }; conversationId: string | null; onLinked: () => void; reload: () => void }) {
  const [form, setForm] = useState(false), [here, setHere] = useState<string | null>(null);
  const on = l.state === "on" || l.state === "waiting";
  const oauth = l.ways.filter((w) => w.way === "oauth"), shown = on && l.key !== "bank" && l.key !== "phone" ? [] : l.ways;
  return (
    <div className="p-4">
      <div className="flex items-start gap-3">
        <LinkMark brand={l.brand} />
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-baseline justify-between gap-x-3"><h3 className="text-base font-semibold leading-tight tracking-normal">{l.name}</h3><span className={clsx("flex items-center gap-1 text-sm font-medium", STATE[l.state][1])}>{l.state === "on" && <Check size={15} aria-hidden />}{STATE[l.state][0]}</span></div>
          <p className="mt-1 text-sm text-ink-2 [overflow-wrap:anywhere]">{l.detail ?? (l.state === "soon" ? "BTP IA n'a pas encore ouvert ce service. Il apparaîtra ici dès qu'il sera prêt." : l.state === "computer" ? "À relier une fois depuis un ordinateur, au même endroit dans cette conversation. Ensuite, tout arrive aussi sur ce téléphone." : l.gain)}</p>
        </div>
      </div>
      {shown.length > 0 && !form && !here && (
        <div className="mt-3 flex flex-wrap gap-2">
          {shown.map((w, i) => w.way === "oauth" ? <a key={i} href={`${w.href}${conversationId ? `?conversation=${conversationId}` : ""}`} className={clsx(soft, "px-3")}><BrandIcon brand={w.brand as Brand} size={24} />Relier {w.label}</a>
            : w.way === "out" ? <a key={i} href={w.href} target="_blank" rel="noopener" className={main}>{w.label}<ArrowUpRight size={17} aria-hidden /></a>
            : w.way === "imap" ? <button key={i} type="button" onClick={() => setForm(true)} className={oauth.length ? soft : main}>{oauth.length ? "Une autre boîte mail" : "Relier ma boîte mail"}</button>
            : w.way === "here" ? <button key={i} type="button" onClick={() => setHere(w.href)} className={on ? soft : main}>{w.label}</button>
            : w.way === "open" ? <Link key={i} href={w.href} className={main}>{w.label}</Link>
            : <PushToggle key={i} publicKey={push.key} native={push.native} />)}
        </div>
      )}
      {form && <MailForm onDone={() => { setForm(false); onLinked(); }} onClose={() => setForm(false)} />}
      {here && <div className="mt-3"><Page href={here} title={l.name} live onClose={() => { setHere(null); reload(); }} /></div>}
      {!alone && on && l.key === "notifications" && <p className="mt-1 text-sm text-ink-2">Au moins un de vos appareils les reçoit.</p>}
    </div>
  );
}

const input = "block h-12 w-full rounded-xl border border-line-2 bg-paper px-3.5 text-base outline-none focus:border-accent";
/** Le mot de passe va droit au serveur, chiffré : il ne passe jamais par la conversation ni par l'IA. */
function MailForm({ onDone, onClose }: { onDone: () => void; onClose: () => void }) {
  const [email, setEmail] = useState(""), [pick, setPick] = useState("");
  const [error, setError] = useState<string | null>(null), [busy, start] = useTransition();
  const found = hostOf(email), h = found ?? MAIL_HOSTS.find((x) => x.key === pick), whole = /^\S+@\S+\.[a-z]{2,}$/i.test(email);
  const submit = (fd: FormData) => start(async () => {
    setError(null);
    fd.set("user", email.trim());
    if (h) { fd.set("imapHost", h.imap); fd.set("smtpHost", h.smtp); }
    fd.set("imapPort", "993");
    fd.set("smtpPort", "465");
    const r = await connectImapAction(null, fd).catch(() => ({ error: "Connexion perdue : réessayez" }));
    if (r && "error" in r && r.error) setError(r.error);
    else onDone();
  });
  return (
    <form action={submit} className="mt-4 space-y-3.5">
      <label className="block text-sm font-medium">Votre adresse email<input name="user" type="email" required value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" inputMode="email" className={clsx(input, "mt-1.5")} /></label>
      {whole && isMicrosoft(email) ? <p className="rounded-xl bg-soft p-3.5 text-sm">Microsoft n&apos;accepte que sa propre connexion pour cette adresse. Elle se fait avec le bouton « Relier Outlook » quand il est affiché.</p> : whole && (
        <>
          {!found && (
            <fieldset><legend className="text-sm font-medium">Qui gère cette adresse ?</legend>
              <div className="mt-1.5 flex flex-wrap gap-2">{[...MAIL_HOSTS.filter((x) => !x.domains || x.key === "gmail"), { key: "other", name: "Un autre" }].map((x) => <button key={x.key} type="button" aria-pressed={pick === x.key} onClick={() => setPick(x.key)} className="press min-h-11 rounded-xl border border-line-2 px-3.5 text-[15px] font-medium aria-pressed:border-ink aria-pressed:bg-ink aria-pressed:text-paper">{x.key === "gmail" ? "Google (Gmail)" : x.name}</button>)}</div>
            </fieldset>
          )}
          {pick === "other" && !found && <div className="grid gap-3 sm:grid-cols-2"><label className="block text-sm font-medium">Serveur de réception (IMAP)<input name="imapHost" required placeholder="imap.exemple.fr" className={clsx(input, "mt-1.5")} /></label><label className="block text-sm font-medium">Serveur d&apos;envoi (SMTP)<input name="smtpHost" required placeholder="smtp.exemple.fr" className={clsx(input, "mt-1.5")} /></label></div>}
          {(h || pick === "other") && (
            <>
              <label className="block text-sm font-medium">{h?.link ? "Mot de passe d'application" : "Mot de passe de la boîte mail"}<input name="password" type="password" required autoComplete="off" className={clsx(input, "mt-1.5")} /></label>
              <p className="text-sm text-ink-2">{h?.help}{h?.link && <> <a href={h.link} target="_blank" rel="noopener noreferrer" className="font-medium text-accent underline underline-offset-4">Le créer</a>.</>} Il est chiffré, et l&apos;intelligence artificielle ne le voit jamais.</p>
            </>
          )}
        </>
      )}
      {error && <p role="alert" className="rounded-xl border border-danger-line bg-danger-soft px-3.5 py-2.5 text-sm">{error}</p>}
      <div className="flex flex-wrap gap-2"><button disabled={busy || !whole || isMicrosoft(email) || (!h && pick !== "other")} className={main}>{busy ? <><LoaderCircle size={18} className="animate-spin" aria-hidden />Je vérifie…</> : "Relier"}</button><button type="button" onClick={onClose} disabled={busy} className={soft}>Annuler</button></div>
    </form>
  );
}

// ---------- Régler ----------

function Settings({ items, onAsk }: { items: { id: string; value?: string }[]; onAsk?: (text: string) => void }) {
  const { data, error } = useView<{ settings: SettingView[] }>(`kind=settings&items=${encodeURIComponent(items.map((i) => (i.value ? `${i.id}=${i.value}` : i.id)).join("|"))}`);
  const [done, setDone] = useState<Record<string, boolean>>({});
  if (error) return <p className="text-sm text-ink-2">{error}</p>;
  if (!data) return <div aria-busy className="card h-28 animate-pulse" />;
  if (!data.settings.length) return <p className="text-sm text-ink-2">Ce réglage est réservé au patron.</p>;
  const all = data.settings.every((s) => done[s.id]);
  return (
    <section aria-label="Réglages à valider" className="card divide-y divide-line overflow-hidden">
      {data.settings.map((s) => <Setting key={s.id} s={s} onDone={() => setDone((d) => ({ ...d, [s.id]: true }))} />)}
      {all && onAsk && <div className="p-3"><button type="button" onClick={() => onAsk("C'est validé. On continue.")} className={clsx(soft, "w-full sm:w-auto")}>Continuer</button></div>}
    </section>
  );
}

function Setting({ s, onDone }: { s: SettingView; onDone: () => void }) {
  const router = useRouter();
  const [now, setNow] = useState(s.current), [value, setValue] = useState(s.value ?? s.current), [saved, setSaved] = useState(false);
  const [error, setError] = useState<string | null>(null), [busy, start] = useTransition();
  const label = (v: string | null) => (v == null ? null : (s.options.find((o) => o.value === v)?.label ?? settingLabel(s.id, v) ?? v));
  const save = () => start(async () => {
    setError(null);
    const r = await answerGuideAction(s.id, { value: value! }, label(value)!).catch(() => ({ error: "Connexion perdue : réessayez" }));
    if (r && "error" in r && r.error) return setError(r.error);
    setNow(value);
    setSaved(true);
    onDone();
    router.refresh();
  });
  return (
    <div className="p-4">
      <div className="flex items-start gap-3">
        <span aria-hidden className="tile flex h-10 w-10 shrink-0 items-center justify-center rounded-xl"><SlidersHorizontal size={19} /></span>
        <div className="min-w-0 flex-1"><h3 className="text-base font-semibold leading-tight tracking-normal">{s.name}</h3><p className="mt-1 text-sm text-ink-2">{s.about}</p><p className="mt-1 text-sm">Aujourd&apos;hui : <b className="font-semibold">{label(now) ?? "pas encore choisi"}</b></p></div>
      </div>
      <div role="radiogroup" aria-label={s.name} className="mt-3 flex flex-wrap gap-2">
        {s.options.map((o) => <button key={o.value} type="button" role="radio" aria-checked={value === o.value} disabled={busy} onClick={() => { setValue(o.value); setSaved(false); }} className="press min-h-11 rounded-xl border border-line-2 px-3.5 text-left text-[15px] font-medium aria-checked:border-ink aria-checked:bg-ink aria-checked:text-paper">{o.label}</button>)}
      </div>
      {error && <p role="alert" className="mt-2 text-sm text-danger">{error}</p>}
      <div className="mt-3 flex min-h-11 items-center gap-3">
        {saved ? <p role="status" className="flex items-center gap-2 font-semibold text-ok"><Check size={18} aria-hidden />C&apos;est réglé.</p> : value != null && value !== now ? <button type="button" disabled={busy} onClick={save} className={main}>{busy ? "Un instant…" : "Valider"}</button> : <p className="text-sm text-ink-2">{value == null ? "Choisissez une réponse." : "C'est déjà réglé ainsi."}</p>}
      </div>
      {s.needs === "mail" && <p className="mt-2 text-sm text-warn">Ces messages partent de votre boîte mail : reliez-la pour que ce réglage serve.</p>}
    </div>
  );
}

// ---------- Maison en 3D ----------

export function House({ id, live }: { id: string; live: boolean }) {
  const { data, error } = useView<{ name: string; data: DrawingData; version: number }>(`kind=house&id=${id}`);
  const [asked, setAsked] = useState(false);
  if (error) return <p className="text-sm text-ink-2">{error}</p>;
  const spin = live || asked;
  return (
    <figure className="card overflow-hidden">
      <div className="relative h-[min(26rem,58dvh)] bg-soft">
        {!data ? <p className="flex h-full items-center justify-center gap-2 text-ink-2"><LoaderCircle size={18} className="animate-spin text-accent" aria-hidden />Je construis la maison…</p>
          : spin ? <Spin key={data.version} data={data.data} name={data.name} />
          : <button type="button" onClick={() => setAsked(true)} className="group flex h-full w-full items-center justify-center p-8 pb-16 [&_svg]:h-full"><PlanThumb data={data.data} /><span className="absolute bottom-4 left-1/2 inline-flex -translate-x-1/2 items-center gap-2 whitespace-nowrap rounded-full bg-night/80 px-5 py-3 text-[15px] font-semibold text-white group-hover:bg-night"><Rotate3d size={20} aria-hidden />Faire tourner la maison</span></button>}
      </div>
      <figcaption className="flex items-center gap-3 border-t border-line p-3 sm:px-4"><span className="min-w-0 flex-1 truncate font-semibold">{data?.name ?? "Maison en 3D"}</span><Link href={`/sites/drawings/${id}?vue=3d`} className={clsx(soft, "min-h-10 px-3 text-sm")}>Ouvrir le plan</Link></figcaption>
    </figure>
  );
}
function Spin({ data, name }: { data: DrawingData; name: string }) {
  const build = useCallback(async (v: View3D) => (await import("./house-3d")).buildHouse(v, data, () => null, { evening: !!data.evening, level: startLevel(data) }), [data]);
  return <ThreeView build={build} keys={false} label={`Vue 3D de ${name}`} className="h-full rounded-none! border-0!" />;
}

// ---------- Vraie page de l'application ----------

export function Page({ href, title, live, onClose }: { href: string; title: string; live: boolean; onClose?: () => void }) {
  const [open, setOpen] = useState(live), [full, setFull] = useState(false), [ready, setReady] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!full) return;
    const esc = (e: KeyboardEvent) => e.key === "Escape" && setFull(false);
    window.addEventListener("keydown", esc);
    return () => window.removeEventListener("keydown", esc);
  }, [full]);
  const tool = "press flex h-10 w-10 shrink-0 items-center justify-center rounded-lg text-ink-2 hover:bg-soft";
  if (!open) return <button type="button" onClick={() => setOpen(true)} className={soft}>Afficher : {title}</button>;
  return (
    <div ref={box} className={clsx("flex flex-col overflow-hidden", full ? "fixed inset-0 z-50 bg-canvas pb-[var(--safe-bottom)] pt-[var(--safe-top)]" : "card")}>
      <div className="flex items-center gap-1 border-b border-line py-1.5 pl-4 pr-1.5">
        <span className="min-w-0 flex-1 truncate font-semibold">{title}</span>
        <button type="button" onClick={() => setFull(!full)} aria-label={full ? "Revenir à la conversation" : "Agrandir"} title={full ? "Revenir à la conversation" : "Agrandir"} className={clsx(tool, full && "w-auto! gap-2 px-3 font-semibold text-ink!")}>{full ? <><Minimize2 size={18} aria-hidden />Revenir</> : <Maximize2 size={18} aria-hidden />}</button>
        {!full && <Link href={href} aria-label={`Ouvrir ${title} à part`} title="Ouvrir à part" className={tool}><ArrowUpRight size={19} aria-hidden /></Link>}
        {onClose && !full && <button type="button" onClick={onClose} className="press h-10 rounded-lg px-3 text-sm font-semibold">Terminé</button>}
      </div>
      <div className={clsx("relative", full ? "flex-1" : "h-[min(38rem,68dvh)]")}>
        {!ready && <p className="absolute inset-0 flex items-center justify-center gap-2 text-ink-2"><LoaderCircle size={18} className="animate-spin text-accent" aria-hidden />J&apos;ouvre la page…</p>}
        <iframe src={href} name={EMBED} title={title} onLoad={(e) => { const d = e.currentTarget.contentDocument; if (d) d.documentElement.dataset.embed = ""; setReady(true); }} className={clsx("absolute inset-0 h-full w-full border-0 bg-canvas", !ready && "opacity-0")} />
      </div>
    </div>
  );
}
