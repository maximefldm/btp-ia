"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import { ArrowRight, Check, CircleHelp, HardHat, ListChecks, LogOut, Plus, Sparkles, WandSparkles, X } from "lucide-react";
import clsx from "clsx";
import { inOrder, LATER, SEEN, type Input } from "@/lib/guide";
import { STORY, type State } from "@/lib/story";
import { THEME_COLOR, asTheme } from "@/lib/theme";
import type { ChapterView, GuideAnswer, GuideView, StepView } from "@/server/services/guide";
import { logoutAction, setThemeAction } from "@/app/_actions/auth";
import { answerGuideAction, answerManyAction, askGuideAction, finishGuideAction } from "@/app/_actions/guide";
import { BrandIcon } from "./brand-icons";
import { ChatMessages } from "./chat-messages";
import { Composer } from "./composer";
import { GuideDemo, hasDemo } from "./guide-demo";
import { InviteTeam } from "./invite-team";
import { PushToggle } from "./push-toggle";
import { choice, field, main } from "./signup-brand";
import { useAssistant } from "./use-assistant";
import { VoiceButton } from "./voice-button";

type Turn = { kind: "step"; ch: ChapterView; s: StepView } | { kind: "open" | "pick"; ch: ChapterView } | { kind: "end" };
type Aside = { q: string; a: string };
interface Done { key: string; turn: Turn; label: string; then?: string; asides: Aside[] }

const plain = (t: string) => t.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9 ]+/g, " ").replace(/\s+/g, " ").trim();
const keyOf = (t: Turn) => (t.kind === "step" ? t.s.id : t.kind === "end" ? "end" : `${t.kind}:${t.ch.key}`);
/** Ce que « Choisissez pour moi » retient : le réglage déjà en place, sinon le réglage conseillé. */
const advised = (s: StepView) => s.options?.find((o) => o.value === (s.current ?? s.best));
/** Étape réglable sans la personne : un conseil existe, ou il n'y a rien à choisir. */
const easy = (s: StepView) => (s.best ? !!advised(s) : !s.options && !s.inputs && !s.widget);

/**
 * L'assistant présente l'application et la règle avec la personne, dans une conversation. Tout marche sans IA.
 * `locked` : la découverte occupe tout l'écran jusqu'à la fin ; quitter l'application garde les réponses.
 */
export function Guide({ view, who, locked }: { view: GuideView; who: "owner" | "worker"; locked: boolean }) {
  // Figé à l'ouverture : chaque réponse rafraîchit la page sans faire sauter les questions restantes.
  const [first] = useState(view);
  const [pain, setPain] = useState(first.pain);
  const [done, setDone] = useState(first.progress.done);
  const [later, setLater] = useState(first.progress.later ?? []);
  const [mode, setMode] = useState<Record<string, "see" | "pick" | "picked">>({});
  const [again, setAgain] = useState<string | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const [topics, setTopics] = useState(false);
  const [asides, setAsides] = useState<Aside[]>([]);
  const [asking, setAsking] = useState(false);
  const [ending, setEnding] = useState(false);
  const queue = useRef<Promise<unknown>>(Promise.resolve());
  const box = useRef<HTMLDivElement>(null), now = useRef<HTMLDivElement>(null), moved = useRef(false);
  const ai = useAssistant({ path: "/assistant", page: false });

  // L'IA n'a pas répondu : le mode d'emploi répond à sa place.
  const lost = ai.msgs.at(-1)?.error ? ai.msgs.at(-2)?.content : undefined, forget = ai.reset;
  useEffect(() => {
    if (lost === undefined) return;
    void askGuideAction(lost).catch(() => null).then((a) => { forget(); setAsides((l) => [...l, { q: lost, a: a ?? UNKNOWN }]); });
  }, [lost, forget]);

  const chapters = useMemo(() => inOrder(first.chapters, pain), [first.chapters, pain]);
  const steps = useMemo(() => chapters.flatMap((ch) => ch.steps.map((s) => ({ ch, s }))), [chapters]);
  const turn = useMemo<Turn>(() => {
    if (again) { const x = steps.find((y) => y.s.id === again); if (x) return { kind: "step", ...x }; }
    const next = steps.find((x) => !done[x.s.id]);
    if (!next) return { kind: "end" };
    const { ch } = next;
    if (who === "owner" && ch.key !== "ouverture" && !mode[ch.key] && !ch.steps.some((s) => done[s.id])) return { kind: "open", ch };
    if (mode[ch.key] === "pick") return { kind: "pick", ch };
    return { kind: "step", ...next };
  }, [again, steps, done, mode, who]);
  const [log, setLog] = useState<Done[]>(() => {
    const said = inOrder(first.chapters, first.pain).flatMap((ch) => ch.steps.map((s) => ({ ch, s }))).filter((x) => first.progress.done[x.s.id]);
    // Au retour, les deux dernières réponses rappellent où on en était. Terminé : on arrive droit au bilan.
    return first.progress.finished || said.length === steps.length ? [] : said.slice(-2).map((x) => ({ key: `avant-${x.s.id}`, turn: { kind: "step" as const, ...x }, label: first.progress.done[x.s.id], asides: [] }));
  });
  const back = log.length > 0 && !again && log.every((l) => l.key.startsWith("avant-"));
  const key = keyOf(turn);

  useEffect(() => {
    const smooth = moved.current && !matchMedia("(prefers-reduced-motion: reduce)").matches;
    // Le fil seul défile : scrollIntoView déplacerait aussi la page.
    const list = box.current, top = now.current;
    if (list && top) list.scrollTo({ top: list.scrollTop + top.getBoundingClientRect().top - list.getBoundingClientRect().top - 8, behavior: smooth ? "smooth" : "auto" });
    if (moved.current) now.current?.focus({ preventScroll: true });
  }, [key]);
  useEffect(() => { if (asides.length || ai.msgs.length) box.current?.scrollTo({ top: box.current.scrollHeight }); }, [asides.length, ai.msgs]);

  function pass(label: string, then?: string) {
    moved.current = true;
    setFailed(null);
    setLog((l) => [...l, { key: `${key}-${l.length}`, turn, label, then, asides }]);
    setAsides([]);
    ai.reset();
    setAgain(null);
  }
  /** L'un après l'autre : chaque réglage part de celui d'avant. */
  const save = (fn: () => Promise<{ error?: string } | null | undefined>) => {
    const r = queue.current.then(fn, fn).then((x) => x?.error ?? null, () => "La réponse n'est pas partie. Vérifiez le réseau, puis réessayez.");
    queue.current = r;
    return r;
  };
  /** `wait` : la réponse peut être refusée (SIRET, IBAN), on n'avance qu'une fois enregistrée. */
  async function answer(s: StepView, a: GuideAnswer, label: string, then?: string, wait?: boolean) {
    // SIRET, IBAN, noms : gardés à leur place, jamais recopiés dans l'avancement.
    const kept = s.inputs && !a.later ? "Répondu" : label;
    const go = () => {
      pass(label, then);
      setDone((d) => ({ ...d, [s.id]: kept }));
      setLater((l) => (a.later ? [...l.filter((x) => x !== s.id), s.id] : l.filter((x) => x !== s.id)));
      if (s.id === "pain" && a.values?.length) setPain(a.values);
    };
    if (s.id === "theme" && a.value) {
      const t = asTheme(a.value);
      document.documentElement.dataset.theme = t;
      document.querySelector('meta[name="theme-color"]')?.setAttribute("content", THEME_COLOR[t]);
      void setThemeAction(t).catch(() => {});
    }
    if (who === "worker") return go();
    if (!wait) go();
    const error = await save(() => answerGuideAction(s.id, a, kept));
    if (!error) return wait ? go() : undefined;
    setFailed(error);
    if (!wait) setAgain(s.id);
  }
  async function pickAll(ch: ChapterView, list: StepView[], chosen: Record<string, string>) {
    const rows = list.map((s) => { const o = s.options?.find((x) => x.value === chosen[s.id]); return { id: s.id, value: o?.value, label: o?.label ?? SEEN }; });
    pass("C'est bon pour moi");
    setMode((m) => ({ ...m, [ch.key]: "picked" }));
    const was = Object.fromEntries(rows.map((r) => [r.id, r.label]));
    setDone((d) => ({ ...d, ...was }));
    const error = await save(() => answerManyAction(rows));
    if (error) { setDone((d) => Object.fromEntries(Object.entries(d).filter(([k]) => !(k in was)))); setMode((m) => ({ ...m, [ch.key]: "pick" })); setFailed(error); }
  }
  async function finish() {
    setEnding(true);
    const error = await save(() => finishGuideAction());
    if (error) { setFailed(error); setEnding(false); return; }
    // Toute la page est rechargée : le menu et les modules apparaissent.
    window.location.assign(who === "worker" ? "/field" : "/");
  }

  /** Ce que la personne écrit ou dicte : une réponse à la question, sinon une question à laquelle répondre. */
  async function say(text: string, files: { id: string; name: string }[] = []) {
    const t = plain(text), s = turn.kind === "step" ? turn.s : null;
    moved.current = true;
    if (t && !files.length && !text.includes("?")) {
      if (turn.kind === "open") {
        if (/choisi|pour moi|vas y|decide/.test(t)) return void (pass("Choisissez pour moi"), setMode((m) => ({ ...m, [turn.ch.key]: "pick" })));
        if (/^(oui|ok|d accord|ensemble|montre|voir)/.test(t)) return void (pass("On regarde ensemble"), setMode((m) => ({ ...m, [turn.ch.key]: "see" })));
      }
      if (s && !/expli|comprend/.test(t)) {
        const o = s.options && !s.many ? (s.options.find((x) => plain(x.label) === t) ?? s.options.find((x) => (/^(oui|ok|d accord)\b/.test(t) && ["yes", "ok", "done"].includes(x.value)) || (/^non\b/.test(t) && x.value === "no")) ?? (t.length > 1 ? only(s.options.filter((x) => plain(x.label).includes(t))) : undefined) ?? (/choisi|pour moi|conseil/.test(t) ? advised(s) : undefined)) : undefined;
        if (o) return void answer(s, o.value === "later" ? { later: true } : { value: o.value }, o.label, o.then);
        if (!s.options && !s.inputs && /^(oui|ok|d accord|compris|suivant|continue|c est bon)/.test(t)) return void answer(s, {}, SEEN);
        if (s.inputs?.length === 1 && !s.rows && t.split(" ").length < 12) return void answer(s, { fields: { [s.inputs[0].name]: text.trim() } }, text.trim(), undefined, true);
      }
    }
    if (view.ready) return void ai.send({ text, files });
    if (files.length) return void setAsides((a) => [...a, { q: files.map((f) => f.name).join(", "), a: "Je garde ce fichier dans vos documents. Je pourrai le lire dès que l'intelligence artificielle sera en service." }]);
    setAsking(true);
    const found = s && /expli|comprend/.test(t) && s.more ? s.more.join("\n") : await askGuideAction(text).catch(() => null);
    setAsking(false);
    setAsides((a) => [...a, { q: text, a: found ?? UNKNOWN }]);
  }

  const count = steps.length, passed = steps.filter((x) => done[x.s.id]).length, place = turn.kind === "end" ? null : turn.ch;
  return (
    <div data-module={place?.story != null ? STORY[place.story].module : "assistant"} className={clsx("guide flex min-w-0 flex-col", locked ? "fixed inset-0" : "talk-page -mx-4 rounded-3xl md:mx-0")}>
      <header className={clsx("mx-auto w-full max-w-3xl shrink-0 px-4 pb-2.5", locked ? "pt-[calc(0.75rem+var(--safe-top))]" : "pt-1")}>
        <div className="flex items-center gap-2.5">
          <span aria-hidden className="brand-fill flex h-9 w-9 shrink-0 items-center justify-center rounded-[11px]"><Sparkles size={18} /></span>
          <p className="min-w-0 flex-1 leading-tight"><span className="block truncate font-semibold">{place ? place.name : "Tout est prêt"}</span><span className="block text-sm tabular-nums text-ink-2">{who === "worker" ? "Une minute" : place ? `Sujet ${chapters.indexOf(place) + 1} sur ${chapters.length}` : `${passed} réponses données`}</span></p>
          {who === "owner" && <button type="button" onClick={() => setTopics(true)} className="press flex h-10 items-center gap-2 rounded-xl border border-line-2 bg-paper px-3 text-sm font-medium"><ListChecks size={18} aria-hidden /><span className="max-sm:sr-only">Mes réponses</span></button>}
          {who === "worker" && turn.kind !== "end" && <button type="button" onClick={finish} disabled={ending} className="press h-10 rounded-xl px-3 text-[15px] text-ink-2">Passer</button>}
          {locked && <form action={logoutAction}><button title="Se déconnecter" aria-label="Se déconnecter" className="press flex h-10 w-10 items-center justify-center rounded-xl text-ink-2 hover:bg-soft"><LogOut size={18} aria-hidden /></button></form>}
        </div>
        <div className="mt-2.5 flex gap-1" role="progressbar" aria-label="Avancement" aria-valuemin={0} aria-valuemax={count} aria-valuenow={passed}>
          {chapters.map((ch) => <span key={ch.key} className="h-1.5 overflow-hidden rounded-full bg-track" style={{ flexGrow: ch.steps.length, flexBasis: 0 }}><span className="block h-full rounded-full bg-brand transition-[width] duration-500 ease-out" style={{ width: `${(ch.steps.filter((s) => done[s.id]).length / ch.steps.length) * 100}%` }} /></span>)}
        </div>
      </header>

      <div ref={box} role="log" aria-live="polite" aria-label="Conversation avec l'assistant" tabIndex={0} className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 outline-none">
        <div className="mx-auto w-full max-w-[46rem]">
          {log.map((l) => <Passed key={l.key} l={l} />)}
          <div key={`${key}-${log.length}`} ref={now} tabIndex={-1} className="guide-now space-y-5 pb-8 pt-4 outline-none">
            {back && turn.kind !== "end" && <Says lines={[`Content de vous revoir, ${first.name}. On reprend où on s'était arrêté.`]} />}
            {failed && <p role="alert" className="rounded-2xl border border-danger-line bg-danger-soft px-4 py-3">{failed}</p>}
            {turn.kind === "open" && <Opener ch={turn.ch} company={first.company} onGo={(m) => { pass(m === "pick" ? "Choisissez pour moi" : "On regarde ensemble"); setMode((x) => ({ ...x, [turn.ch.key]: m })); }} />}
            {turn.kind === "pick" && <Pick ch={turn.ch} done={done} onOk={(list, chosen) => void pickAll(turn.ch, list, chosen)} />}
            {turn.kind === "step" && <Ask key={again ?? ""} s={turn.s} view={first} hero={turn.s.id === "hello" || turn.s.id === "w_hello"} onAnswer={(a, label, then, wait) => answer(turn.s, a, label, then, wait)} />}
            {turn.kind === "end" && <End view={view} who={who} later={steps.filter((x) => later.includes(x.s.id)).map((x) => x.s)} ending={ending} onAnswer={setAgain} onFinish={finish} finished={!!first.progress.finished} locked={locked} />}
            {asides.map((a, i) => <Talk key={i} {...a} />)}
            {ai.msgs.length > 0 && <div className="space-y-5"><ChatMessages msgs={ai.msgs} busy={ai.busy} conversationId={ai.conversationId} onAsk={(text) => void ai.send({ text, files: [] })} /></div>}
            {asking && <p className="text-ink-2">Je cherche…</p>}
          </div>
        </div>
      </div>

      {who === "owner" && (
        <div className={clsx("mx-auto w-full max-w-3xl shrink-0 px-4 pt-2", locked ? "pb-[calc(0.75rem+var(--safe-bottom))]" : "pb-2")}>
          <Composer onSend={(d) => void say(d.text, d.files)} busy={ai.busy || asking} placeholder="Répondez, ou posez-moi une question" />
        </div>
      )}
      {topics && <Topics chapters={chapters} done={done} onClose={() => setTopics(false)} onPick={(id) => { setTopics(false); moved.current = true; setFailed(null); setAgain(id); }} />}
    </div>
  );
}
const UNKNOWN = "Je n'ai pas la réponse à cette question ici. Reprenons : elle viendra peut-être dans la suite, et vous pourrez écrire à l'équipe dans Aide.";
const only = <T,>(list: T[]) => (list.length === 1 ? list[0] : undefined);

/** L'assistant parle : les mots arrivent l'un après l'autre. */
function Says({ lines, ask, still, big }: { lines: string[]; ask?: string; still?: boolean; big?: boolean }) {
  const all = ask ? [...lines, ask] : lines;
  const starts = all.map((_, i) => all.slice(0, i).reduce((n, l) => n + l.split(" ").length + 4, 0));
  return (
    <div className={clsx("space-y-3 leading-relaxed", big ? "text-lg" : "text-[17px]")}>
      {all.map((l, i) => (
        <p key={i} className={clsx(ask && i === all.length - 1 && "pt-1 text-xl font-semibold leading-snug sm:text-2xl")}>
          {still ? l : l.split(" ").map((w, j) => <span key={j} className="guide-word" style={{ "--d": `${(starts[i] + j) * 0.026}s` } as React.CSSProperties}>{w} </span>)}
        </p>
      ))}
    </div>
  );
}
const Mine = ({ children }: { children: React.ReactNode }) => <p className="ml-auto w-fit max-w-[88%] rounded-3xl rounded-br-lg bg-brand px-4 py-2.5 leading-relaxed text-brand-ink [overflow-wrap:anywhere]">{children}</p>;
const Talk = ({ q, a }: Aside) => <><Mine>{q}</Mine><Says lines={a.split("\n")} /></>;

function Passed({ l }: { l: Done }) {
  const t = l.turn;
  return (
    <div className="space-y-4 border-b border-line py-5">
      {t.kind === "step" && <><p className="text-sm font-semibold text-ink-2">{t.s.name}</p><Says still lines={t.s.say} /></>}
      {t.kind === "open" && t.ch.story != null && <p className="text-lg font-semibold">{STORY[t.ch.story].title}</p>}
      {t.kind === "pick" && <p>Mes réglages pour « {t.ch.name} », validés par vous.</p>}
      {l.asides.map((a, i) => <div key={i} className="space-y-4"><Mine>{a.q}</Mine><Says still lines={a.a.split("\n")} /></div>)}
      <Mine>{l.label}</Mine>
      {l.then && <p className="flex items-start gap-2 text-ink-2"><Check size={19} aria-hidden className="mt-1 shrink-0 text-ok" />{l.then}</p>}
    </div>
  );
}

const STATE: Record<"off" | "link" | "soon", string> = { off: "S'active avec votre réponse", link: "Dès que votre compte est relié", soon: "Ouvre bientôt" };
const Chip = ({ s }: { s?: State }) => (!s || s.is === "on" ? null : <span className={clsx("inline-flex rounded-full px-3 py-1 text-sm font-medium", s.is === "soon" ? "bg-warn-soft text-warn" : "bg-accent-soft text-accent")}>{STATE[s.is]}</span>);

/** Un sujet s'ouvre : ce qu'il change, une démonstration, puis deux façons d'avancer. */
function Opener({ ch, company, onGo }: { ch: ChapterView; company: string; onGo: (m: "see" | "pick") => void }) {
  const story = ch.story != null ? STORY[ch.story] : null, simple = ch.steps.filter(easy).length;
  const title = story?.title ?? (ch.key === "entreprise" ? "Vos papiers, remplis une fois pour toutes" : ch.key === "controle" ? "Vous gardez toujours la main" : "Vous parlez, je fais");
  const text = story?.before ?? (ch.key === "entreprise" ? "Je les écrirai ensuite sur chaque devis et chaque facture. Vous ne les retaperez plus." : ch.key === "controle" ? "Je travaille vite, mais c'est votre entreprise. Voici comment tout voir et tout annuler." : "Pas de formulaire à remplir. Vous me dites ce qu'il faut, je remplis les cases à votre place.");
  return (
    <>
      <div className="space-y-2">
        <p className="text-sm font-medium text-ink-2">{ch.name}, {ch.steps.length} point{ch.steps.length > 1 ? "s" : ""}</p>
        <h1 className="text-[1.75rem] font-semibold leading-tight text-balance sm:text-4xl">{title}</h1>
        {story ? <Says lines={[`Aujourd'hui : ${text.replace(/^./, (l) => l.toLowerCase())}`, "Regardez ce que ça devient."]} /> : <Says lines={[text]} />}
      </div>
      {hasDemo(ch.key) && <GuideDemo chapter={ch.key} company={company} />}
      <div className="grid gap-2.5 sm:grid-cols-2">
        <button type="button" onClick={() => onGo("see")} className={clsx(main, "sm:w-full")}>On regarde ensemble <ArrowRight size={20} aria-hidden /></button>
        {simple > 1 && <button type="button" onClick={() => onGo("pick")} className={clsx(choice, "flex items-center justify-center gap-2 border-line-2 bg-paper text-lg font-semibold")}><WandSparkles size={20} aria-hidden className="text-accent" />Choisissez pour moi</button>}
      </div>
    </>
  );
}

/** « Choisissez pour moi » : tout le sujet d'un coup d'œil, chaque réglage proposé se change d'un geste avant de valider. */
function Pick({ ch, done, onOk }: { ch: ChapterView; done: Record<string, string>; onOk: (list: StepView[], chosen: Record<string, string>) => void }) {
  const list = ch.steps.filter((s) => easy(s) && !done[s.id]), rest = ch.steps.filter((s) => !easy(s) && !done[s.id]).length;
  const [chosen, setChosen] = useState<Record<string, string>>(() => Object.fromEntries(list.flatMap((s) => (advised(s) ? [[s.id, advised(s)!.value]] : []))));
  const [open, setOpen] = useState<string | null>(null);
  return (
    <>
      <Says lines={["Voici ce que je vous conseille. Lisez, changez ce que vous voulez, puis validez."]} />
      <ul className="space-y-2.5">
        {list.map((s) => {
          const o = s.options?.find((x) => x.value === chosen[s.id]);
          return (
            <li key={s.id} className="rounded-2xl border border-line bg-paper p-4">
              <p className="flex flex-wrap items-center gap-2"><b className="font-semibold">{s.name}</b><Chip s={s.state} /></p>
              <p className="mt-1 leading-relaxed text-ink-2">{s.say[0]}</p>
              {o && (
                <div className="mt-3">
                  {s.ask && <p className="font-medium">{s.ask}</p>}
                  {open === s.id ? (
                    <div className="mt-2 flex flex-wrap gap-2">{s.options!.map((x) => <button key={x.value} type="button" aria-pressed={x === o} onClick={() => { setChosen({ ...chosen, [s.id]: x.value }); setOpen(null); }} className={clsx("press min-h-11 rounded-xl border px-3.5 font-medium", x === o ? "border-accent bg-accent-soft" : "border-line-2")}>{x.label}</button>)}</div>
                  ) : (
                    <p className="mt-1.5 flex items-center gap-2"><Check size={19} aria-hidden className="shrink-0 text-ok" /><span className="min-w-0 flex-1 font-semibold">{o.label}</span><button type="button" onClick={() => setOpen(s.id)} aria-label={`Changer : ${s.name}`} className="press rounded-lg px-2.5 py-1.5 font-medium text-accent">Changer</button></p>
                  )}
                </div>
              )}
            </li>
          );
        })}
      </ul>
      <button type="button" onClick={() => onOk(list, chosen)} className={clsx(main, "sm:w-full")}>C&apos;est bon pour moi <Check size={20} aria-hidden /></button>
      {rest > 0 && <p className="text-ink-2">{rest > 1 ? `Il restera ${rest} questions auxquelles vous seul pouvez répondre.` : "Il restera une question à laquelle vous seul pouvez répondre."}</p>}
    </>
  );
}

const blank = (s: StepView) => Object.fromEntries((s.inputs ?? []).map((i) => [i.name, ""]));

/** Une fonction : ce qu'elle fait, puis la réponse de la personne. */
function Ask({ s, view, hero, onAnswer }: { s: StepView; view: GuideView; hero?: boolean; onAnswer: (a: GuideAnswer, label: string, then?: string, wait?: boolean) => void | Promise<void> }) {
  const [more, setMore] = useState(false);
  const [on, setOn] = useState<string[]>([]);
  const [values, setValues] = useState<Record<string, string>>({ ...blank(s), ...s.values });
  const [rows, setRows] = useState(() => Array.from({ length: s.rows?.start ?? 0 }, () => blank(s)));
  const [busy, setBusy] = useState(false);
  const best = s.best && !s.current ? s.options?.find((o) => o.value === s.best) : undefined;
  const send = async (a: GuideAnswer, label: string, wait?: boolean) => { setBusy(true); await onAnswer(a, label, undefined, wait); setBusy(false); };
  const pick = (o: NonNullable<StepView["options"]>[number]) => void onAnswer(o.value === "later" ? { later: true } : { value: o.value }, o.label, o.then);

  function submit(e: React.FormEvent) {
    e.preventDefault();
    if (s.rows) {
      const filled = rows.filter((r) => r.name?.trim());
      return void send({ rows: filled }, filled.length ? filled.map((r) => r.name.trim()).join(", ") : "Personne pour l'instant", true);
    }
    void send({ fields: values }, Object.values(values).map((v) => v.trim()).filter(Boolean).join(", ") || "Rien pour l'instant", true);
  }
  const empty = s.rows ? !rows.some((r) => r.name?.trim()) : !Object.values(values).some((v) => v.trim());

  return (
    <>
      {hero ? (
        <div className="flex flex-col items-center pb-1 text-center sm:pt-4">
          <span aria-hidden className="voice-orb voice-orb-small" data-step="working" />
          <h1 className="mt-3 text-[2rem] font-semibold leading-[1.1] tracking-[-0.03em] text-balance sm:text-5xl">{s.id === "hello" ? <>{view.name}, prêt à révolutionner votre quotidien&nbsp;?</> : <>Bienvenue, {view.name}</>}</h1>
          <div className="mt-4 max-w-xl text-ink-2"><Says big lines={s.say} /></div>
        </div>
      ) : (
        <>
          <p className="flex flex-wrap items-center gap-2"><span className="text-sm font-semibold text-ink-2">{s.name}</span><Chip s={s.state} /></p>
          <Says lines={s.say} ask={s.ask} />
        </>
      )}
      {more && s.more && <div className="rounded-2xl bg-soft p-4"><Says lines={s.more} /></div>}

      {s.widget === "push" && <PushToggle publicKey={view.pushKey} native={{ ios: false, android: false }} />}
      {s.widget === "invite" && <InviteTeam className={clsx(main, "sm:w-full")} />}
      {s.widget === "mail" && (view.mail.native ? <p className="rounded-2xl bg-soft p-4">À relier une fois depuis un ordinateur, dans Paramètres puis Connexions. Ensuite, tout arrive aussi sur ce téléphone.</p> : (
        <div className="grid gap-2.5 sm:grid-cols-2">
          {(["gmail", "outlook"] as const).filter((p) => view.mail[p]).map((p) => <a key={p} href={`/api/integrations/oauth/${p}/start`} className={clsx(choice, "flex items-center justify-center gap-2.5 border-line-2 bg-paper text-lg font-semibold")}><BrandIcon brand={p} size={24} />Relier {p === "gmail" ? "Gmail" : "Outlook"}</a>)}
        </div>
      ))}

      {s.inputs && (
        <form onSubmit={submit} className="space-y-3">
          {s.quick && <div className="flex flex-wrap gap-2">{s.quick.map((q) => <button key={q} type="button" onClick={() => setValues({ ...values, [s.inputs![0].name]: q })} aria-pressed={values[s.inputs![0].name] === q} className={clsx("press min-h-11 rounded-xl border px-3.5 font-medium", values[s.inputs![0].name] === q ? "border-accent bg-accent-soft" : "border-line-2 bg-paper")}>{q}{s.id === "margin" ? " €" : ""}</button>)}</div>}
          {s.rows ? (
            <>
              {rows.map((r, i) => <div key={i} className="grid gap-2 rounded-2xl border border-line bg-card-low p-3 sm:grid-cols-3">{s.inputs!.map((x) => <Field key={x.name} x={x} n={i + 1} value={r[x.name]} onChange={(v) => setRows(rows.map((y, j) => (j === i ? { ...y, [x.name]: v } : y)))} />)}</div>)}
              {rows.length < 20 && <button type="button" onClick={() => setRows([...rows, blank(s)])} className="press flex items-center gap-2 rounded-xl px-2 py-2 font-medium text-accent"><Plus size={19} aria-hidden />{s.rows.add}</button>}
            </>
          ) : <div className="grid gap-3 sm:grid-cols-2">{s.inputs.map((x) => <div key={x.name} className={clsx((x.wide || s.inputs!.length === 1) && "sm:col-span-2")}><Field x={x} value={values[x.name]} onChange={(v) => setValues({ ...values, [x.name]: v })} /></div>)}</div>}
          <div className="flex flex-wrap gap-2.5">
            <button disabled={busy || (empty && s.id !== "tenders")} className={main}>{busy ? "J'enregistre…" : empty && s.id === "tenders" ? "Pas de marchés publics" : "C'est ça"}</button>
            {s.id !== "tenders" && <button type="button" disabled={busy} onClick={() => void onAnswer({ later: true }, LATER, "Pas de souci. Je vous le redemanderai à la fin.")} className={clsx(choice, "border-line-2 bg-paper max-sm:w-full max-sm:text-center")}>Je ne l&apos;ai pas sous la main</button>}
          </div>
        </form>
      )}

      {s.options && !s.many && (
        <div className={clsx("grid gap-2.5", hero ? "mx-auto w-full max-w-sm" : s.options.length > 1 && "sm:grid-cols-2")}>
          {s.options.map((o) => s.options!.length === 1 && s.options![0].value !== "later" ? <button key={o.value} type="button" onClick={() => pick(o)} className={clsx(main, "sm:w-full")}>{o.label} <ArrowRight size={20} aria-hidden /></button> : (
            <button key={o.value} type="button" onClick={() => pick(o)} className={clsx(choice, "flex items-center justify-between gap-3 bg-paper text-lg", o.value === s.current ? "border-accent" : "border-line-2 hover:border-accent")}>{o.label}{o.value === s.current && <span className="shrink-0 rounded-full bg-accent-soft px-2.5 py-0.5 text-sm text-accent">Actuel</span>}</button>
          ))}
        </div>
      )}
      {s.many && (
        <>
          <div className="grid gap-2.5 sm:grid-cols-2">{s.options!.map((o) => { const yes = on.includes(o.value); return <button key={o.value} type="button" aria-pressed={yes} onClick={() => setOn(yes ? on.filter((x) => x !== o.value) : [...on, o.value])} className={clsx(choice, "flex items-center justify-between gap-3 text-lg", yes ? "border-accent bg-accent-soft" : "border-line-2 bg-paper")}>{o.label}{yes && <Check size={20} aria-hidden className="shrink-0 text-accent" />}</button>; })}</div>
          <button type="button" onClick={() => void onAnswer({ values: on }, on.length ? s.options!.filter((o) => on.includes(o.value)).map((o) => o.label).join(", ") : s.id === "hide" ? "Je garde tout" : "Rien en particulier")} className={clsx(main, "sm:w-full")}>{on.length ? "C'est ça" : s.id === "hide" ? "Je garde tout" : "Rien en particulier"} <ArrowRight size={20} aria-hidden /></button>
        </>
      )}
      {!s.options && !s.inputs && <button type="button" onClick={() => void onAnswer({}, SEEN)} className={clsx(main, "sm:w-full")}>{s.widget ? "Continuer" : "J'ai compris"} <ArrowRight size={20} aria-hidden /></button>}

      {(best || (s.more && !more)) && (
        <div className="flex flex-wrap gap-2">
          {best && <button type="button" onClick={() => pick(best)} className="press flex min-h-11 items-center gap-2 rounded-xl px-2.5 font-medium text-accent"><WandSparkles size={18} aria-hidden />Choisissez pour moi : {best.label}</button>}
          {s.more && !more && <button type="button" onClick={() => setMore(true)} className="press flex min-h-11 items-center gap-2 rounded-xl px-2.5 font-medium text-ink-2"><CircleHelp size={18} aria-hidden />Expliquez-moi mieux</button>}
        </div>
      )}
    </>
  );
}

function Field({ x, n, value, onChange }: { x: Input; n?: number; value: string; onChange: (v: string) => void }) {
  return (
    <label className="block">
      <span className="mb-1.5 block text-[15px] font-medium">{x.label}{n && <span className="sr-only"> {n}</span>}</span>
      <span className="flex items-center gap-1.5">
        <input value={value} onChange={(e) => onChange(e.target.value)} inputMode={x.mode} type={x.mode === "email" ? "email" : "text"} placeholder={x.placeholder} maxLength={300} autoComplete="off" className={clsx(field, "min-w-0 flex-1")} />
        {x.wide && <VoiceButton onText={onChange} />}
      </span>
    </label>
  );
}

/** Le bilan : tout ce que l'application fait dès maintenant, ce qui attend un compte, et par où commencer. */
function End({ view, who, later, ending, onAnswer, onFinish, finished, locked }: { view: GuideView; who: "owner" | "worker"; later: StepView[]; ending: boolean; onAnswer: (id: string) => void; onFinish: () => void; finished: boolean; locked: boolean }) {
  if (who === "worker")
    return (
      <div className="flex flex-col items-center gap-5 py-6 text-center">
        <span aria-hidden className="voice-orb voice-orb-small" />
        <h1 className="text-3xl font-semibold">C&apos;est tout. Bon chantier, {view.name}.</h1>
        <button type="button" onClick={onFinish} disabled={ending} className={main}><HardHat size={20} aria-hidden />Ouvrir mon écran</button>
      </div>
    );
  const all = view.deeds.flatMap((c) => c.does.map((d) => ({ ...d, name: c.name })));
  const live = view.deeds.map((c) => ({ ...c, does: c.does.filter((d) => d.state.is === "on") })).filter((c) => c.does.length), n = all.filter((d) => d.state.is === "on").length;
  const wait = all.filter((d) => d.state.is === "off" || d.state.is === "link"), soon = all.filter((d) => d.state.is === "soon");
  return (
    <>
      <div className="flex flex-col items-center text-center">
        <span aria-hidden className="voice-orb voice-orb-small" />
        <h1 className="mt-3 text-[2rem] font-semibold leading-[1.1] tracking-[-0.03em] text-balance sm:text-5xl">{n} choses que je fais pour vous dès maintenant</h1>
        <p className="mt-3 text-lg text-ink-2">{view.company} est réglée comme vous l&apos;avez voulu. Tout se change en me le demandant.</p>
      </div>
      {later.length > 0 && (
        <section className="rounded-2xl border border-accent-line bg-accent-soft p-4">
          <h2 className="text-lg font-semibold">{later.length > 1 ? `Il vous reste ${later.length} réponses à me donner` : "Il vous reste une réponse à me donner"}</h2>
          <ul className="mt-2 divide-y divide-line">{later.map((s) => <li key={s.id} className="flex items-center gap-3 py-2"><span className="min-w-0 flex-1 font-medium">{s.name}</span><button type="button" onClick={() => onAnswer(s.id)} className="press min-h-11 rounded-xl border border-line-2 bg-paper px-3.5 font-semibold">Répondre</button></li>)}</ul>
        </section>
      )}
      <div className="grid gap-3 sm:grid-cols-2">
        {live.map((c) => (
          <section key={c.name} className="rounded-2xl border border-line bg-paper p-4">
            <h2 className="font-semibold">{c.name}</h2>
            <ul className="mt-2 space-y-2">{c.does.map((d) => <li key={d.text} className="flex gap-2.5 leading-snug"><Check size={19} aria-hidden className="mt-0.5 shrink-0 text-ok" /><span>{d.text}{d.by === "ok" && <span className="text-ink-2">, vous validez</span>}</span></li>)}</ul>
          </section>
        ))}
      </div>
      {[{ t: "S'ajoute quand vous l'activez, ou quand votre compte est relié", l: wait }, { t: "Ouvre bientôt", l: soon }].map(({ t, l }) => l.length > 0 && (
        <details key={t} className="rounded-2xl border border-line bg-card-low p-4"><summary className="cursor-pointer font-semibold">{t} ({l.length})</summary><ul className="mt-3 space-y-2">{l.map((d) => <li key={d.text}>{d.text}</li>)}</ul></details>
      ))}
      {(locked || !finished) && <button type="button" onClick={onFinish} disabled={ending} className={clsx(main, "sm:w-full")}>{ending ? "J'ouvre votre application…" : later.length ? "Ouvrir mon application, je répondrai plus tard" : "Ouvrir mon application"} <ArrowRight size={20} aria-hidden /></button>}
    </>
  );
}

/** Tous les sujets : relire, et changer une réponse. Les suivants se voient, sans s'ouvrir avant leur tour. */
function Topics({ chapters, done, onClose, onPick }: { chapters: ChapterView[]; done: Record<string, string>; onClose: () => void; onPick: (id: string) => void }) {
  const box = useRef<HTMLDialogElement>(null);
  useEffect(() => { box.current?.showModal(); }, []);
  return (
    <dialog ref={box} onClose={onClose} onClick={(e) => { if (e.target === box.current) box.current?.close(); }} aria-label="Mes réponses" className="m-0 ml-auto h-dvh max-h-none w-full max-w-md bg-canvas text-ink backdrop:bg-night/60">
      <div className="flex h-full flex-col pt-[var(--safe-top)]">
        <div className="flex items-center gap-3 border-b border-line px-4 py-3"><h2 className="flex-1 text-lg font-semibold">Mes réponses</h2><button type="button" onClick={() => box.current?.close()} aria-label="Fermer" className="press flex h-10 w-10 items-center justify-center rounded-xl hover:bg-soft"><X size={20} aria-hidden /></button></div>
        <div className="min-h-0 flex-1 space-y-5 overflow-y-auto overscroll-contain px-4 pb-10 pt-4">
          {chapters.map((c) => (
            <section key={c.key}>
              <h3 className="font-semibold">{c.name}</h3>
              <ul className="mt-1.5 divide-y divide-line">{c.steps.map((s) => (
                <li key={s.id}>{done[s.id] ? <button type="button" onClick={() => onPick(s.id)} className="press flex w-full items-center gap-3 py-2.5 text-left"><Check size={18} aria-hidden className="shrink-0 text-ok" /><span className="min-w-0 flex-1"><span className="block">{s.name}</span><span className="block truncate text-sm text-ink-2">{done[s.id]}</span></span><span className="text-sm font-medium text-accent">{s.inputs || (s.options && s.options.length > 1) ? "Changer" : "Revoir"}</span></button> : <p className="flex items-center gap-3 py-2.5 text-ink-2"><span aria-hidden className="h-[18px] w-[18px] shrink-0 rounded-full border border-line-2" />{s.name}</p>}</li>
              ))}</ul>
            </section>
          ))}
        </div>
      </div>
    </dialog>
  );
}
