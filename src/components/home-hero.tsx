"use client";
import { useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { BellRing, CalendarDays, Clock, Compass, FileText, HardHat, Send } from "lucide-react";
import clsx from "clsx";
import Link from "@/components/link";
import { approveCardAction, decideAction } from "@/app/_actions/ai";
import { keepDemand, type Demand } from "@/lib/assistant";
import { Composer } from "./composer";
import { TalkButton } from "./voice-talk";

/** Une demande faite sur l'accueil s'ouvre dans la conversation en pleine page, qui l'envoie. */
function useDemand() {
  const router = useRouter();
  return (d: Demand) => { keepDemand(d); router.push("/assistant"); };
}

const CHIPS = [
  { label: "Faire un devis", ask: "Je veux faire un devis. Pose-moi les questions qu'il te faut.", icon: FileText, module: "clients", need: "quotes" },
  { label: "Créer un chantier", ask: "Je veux créer un chantier. Pose-moi les questions qu'il te faut.", icon: HardHat, module: "chantiers", need: "sites" },
  { label: "Organiser la semaine", ask: "Organise la semaine de mes équipes et montre-moi le planning proposé.", icon: CalendarDays, module: "equipe", need: "team" },
  { label: "Relancer un client", ask: "Qui faut-il relancer ? Prépare les messages, je les relis avant l'envoi.", icon: BellRing, module: "argent", need: "money" },
  { label: "Prévenir le patron", ask: "Je veux prévenir le patron. Demande-moi quoi lui dire.", icon: Send, module: "messages", need: "field" },
  { label: "Compléter mes heures", ask: "J'ai oublié de pointer. Demande-moi le jour et les heures.", icon: Clock, module: "equipe", need: "field" },
];

/** Haut de l'accueil : bonjour, la situation en une phrase, et la zone où tout se demande. */
export function HomeHero({ greeting, name, brief, assistant, can }: { greeting: string; name: string; brief: React.ReactNode; assistant: boolean; /** Ce que la personne a le droit de faire : quotes, sites, team, money, field. */ can: string[] }) {
  const ask = useDemand();
  return (
    <section className={clsx("mb-5 md:mx-auto md:max-w-[60rem] md:pt-8 md:text-center", assistant ? "md:mb-10" : "md:mb-8")}>
      <h1 className="text-[2rem] font-semibold leading-[1.08] tracking-[-0.045em] md:text-[3.25rem]">{greeting} {name}{assistant && <>, <br className="md:hidden" />on fait quoi ?</>}</h1>
      <p className="mt-2.5 text-[15px] leading-relaxed text-ink-2 md:mt-3 md:text-xl [&_b]:font-semibold [&_b]:text-ink">{brief}</p>
      {assistant && (
        <div className="hidden md:block">
          <div className="mt-7 text-left"><Composer big talk={<TalkButton />} onSend={ask} placeholder="Demandez, dictez, ou joignez une photo" /></div>
          <ul className="mt-4 flex flex-wrap justify-center gap-2">
            {CHIPS.filter((c) => can.includes(c.need)).map((c) => (
              <li key={c.label}><button type="button" data-module={c.module} onClick={() => ask({ text: c.ask, files: [] })} className="press flex h-11 items-center gap-2 rounded-2xl border border-line-2 bg-paper/60 px-4 text-[15px] font-medium hover:bg-soft"><c.icon size={18} aria-hidden className="text-module" />{c.label}</button></li>
            ))}
            <li><Link href="/decouvrir" className="press flex h-11 items-center gap-2 rounded-2xl border border-line-2 bg-paper/60 px-4 text-[15px] font-medium hover:bg-soft"><Compass size={18} aria-hidden className="text-accent" />Que sais-tu faire ?</Link></li>
          </ul>
        </div>
      )}
    </section>
  );
}

export type HomeDecision = {
  key: string; tone: "red" | "amber"; name: string; photo: string; title: string; detail?: string | null;
  /** Action préparée par l'assistant : se valide ou se refuse sur la carte. */ pending?: string;
  /** Demande envoyée à l'assistant par le bouton principal. */ ask?: string; label?: string; href?: string;
};

/** Ce qui attend une décision, une carte par sujet : glisse sur téléphone, trois de front sur ordinateur. */
export function Decisions({ items, total }: { items: HomeDecision[]; total: number }) {
  const [all, setAll] = useState(false), [at, setAt] = useState(0);
  const row = useRef<HTMLUListElement>(null);
  return (
    <section aria-label="À décider" className="mb-4 md:mb-6">
      <div className="mb-3 flex items-end justify-between gap-3">
        <h2 className="text-lg font-semibold md:text-2xl">À décider</h2>
        {total > 3 && <button type="button" onClick={() => setAll(!all)} aria-expanded={all} className="press hidden rounded-lg px-2 py-1 text-[15px] text-ink-2 hover:text-ink md:block">{all ? "Voir moins" : `Voir les ${total}`}</button>}
      </div>
      <ul ref={row} onScroll={(e) => { const el = e.currentTarget; setAt(Math.round(el.scrollLeft / (el.scrollWidth / items.length))); }} className="-mx-4 flex snap-x snap-mandatory gap-3 overflow-x-auto px-4 [scrollbar-width:none] md:mx-0 md:grid md:grid-cols-2 md:gap-4 md:overflow-visible md:px-0 xl:grid-cols-3">
        {items.map((d, i) => <li key={d.key} className={clsx("w-[calc(100vw-3.25rem)] shrink-0 snap-center md:w-auto", items.length === 1 && "w-full!", i > 2 && !all && "md:hidden")}><DecisionCard d={d} /></li>)}
      </ul>
      {items.length > 1 && <div aria-hidden className="mt-3 flex justify-center gap-1.5 md:hidden">{items.map((d, i) => <span key={d.key} className={clsx("h-1.5 rounded-full", i === at ? "w-6 bg-ink" : "w-1.5 bg-muted/60")} />)}</div>}
    </section>
  );
}

function DecisionCard({ d }: { d: HomeDecision }) {
  const router = useRouter();
  const ask = useDemand();
  const [done, setDone] = useState<string | null>(null), [error, setError] = useState<string | null>(null);
  const [busy, start] = useTransition();
  const decide = (yes: boolean) => start(async () => {
    setError(null);
    const fd = new FormData();
    fd.set("id", d.pending!);
    fd.set("decision", "reject");
    const r = await (yes ? approveCardAction(d.pending!) : decideAction(null, fd)).catch(() => ({ error: "Connexion perdue : réessayez" }));
    if (r?.error) return setError(r.error);
    setDone(yes ? "C'est fait." : "Refusé, rien n'est parti.");
    router.refresh();
  });
  const main = "press flex h-12 flex-1 items-center justify-center rounded-[14px] bg-brand px-4 font-semibold text-brand-ink disabled:opacity-50", soft = "press flex h-12 items-center justify-center rounded-[14px] border border-line-2 px-4 font-semibold hover:bg-soft disabled:opacity-50";
  return (
    <article className="card flex h-full flex-col overflow-hidden">
      <div className="photo relative h-32 shrink-0 md:h-28 xl:h-36">
        {/* eslint-disable-next-line @next/next/no-img-element -- photo du chantier, servie après contrôle des droits. */}
        <img src={d.photo} alt="" loading="lazy" className="h-full w-full object-cover" />
        <p className="absolute inset-x-4 bottom-3 z-1 truncate font-semibold text-white">{d.name}</p>
      </div>
      <div className="flex flex-1 flex-col p-4">
        <h3 className="flex gap-2.5 text-[17px] font-semibold leading-snug tracking-normal"><span role="img" aria-label={d.tone === "red" ? "Urgent" : "À voir"} className={clsx("mt-[0.45rem] h-2.5 w-2.5 shrink-0 rounded-full", d.tone === "red" ? "bg-danger" : "bg-warn")} /><span className="line-clamp-2 min-w-0 [overflow-wrap:anywhere]">{d.title}</span></h3>
        {d.detail && <p className="mt-1.5 line-clamp-2 text-[15px] text-ink-2">{d.detail}</p>}
        {error && <p role="alert" className="mt-2 text-sm text-danger">{error}</p>}
        <div className="mt-auto flex flex-wrap gap-2.5 pt-4 [&>*]:whitespace-nowrap">
          {done ? <p role="status" className="flex h-12 items-center font-semibold text-ok">{done}</p> : d.pending ? (
            <><button type="button" disabled={busy} onClick={() => decide(true)} className={main}>{busy ? "Un instant…" : "Valider"}</button><button type="button" disabled={busy} onClick={() => decide(false)} className={soft}>Refuser</button></>
          ) : (
            <>
              {d.ask && <button type="button" onClick={() => ask({ text: d.ask!, files: [] })} className={main}>{d.label}</button>}
              {d.href && <Link href={d.href} className={d.ask ? soft : main}>{d.ask ? "Voir" : d.label}</Link>}
            </>
          )}
        </div>
      </div>
    </article>
  );
}
