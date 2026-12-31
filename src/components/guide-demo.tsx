"use client";
import Image from "next/image";
import { AlertTriangle, CalendarDays, Check, CloudRain, FileText, FolderOpen, HardHat, House, Mail, MapPin, MessageSquareText, Package, PhoneIncoming, RotateCcw, Sparkles, Undo2, Wallet, type LucideIcon } from "lucide-react";
import clsx from "clsx";
import { useState } from "react";
import house from "@/assets/chantier-3d.webp";
import { euros } from "@/lib/format";

/** Une chose qui apparaît `d` secondes après le début de la démonstration. Sans animation si l'appareil le demande. */
const at = (d: number, more?: React.CSSProperties) => ({ "--d": `${d}s`, ...more }) as React.CSSProperties;
const In = ({ d, className, children }: { d: number; className?: string; children: React.ReactNode }) => <div className={clsx("demo-in", className)} style={at(d)}>{children}</div>;

function Row({ d, icon: Icon, title, text, tone = "ok" }: { d: number; icon: LucideIcon; title: string; text?: string; tone?: "ok" | "warn" | "danger" }) {
  return (
    <div className="demo-in flex items-center gap-3 rounded-2xl border border-line bg-paper px-3.5 py-3" style={at(d)}>
      <span aria-hidden className={clsx("flex h-10 w-10 shrink-0 items-center justify-center rounded-xl", tone === "ok" ? "tile-module" : tone === "warn" ? "bg-warn-soft text-warn" : "bg-danger-soft text-danger")}><Icon size={20} /></span>
      <span className="min-w-0"><span className="block font-semibold leading-snug">{title}</span>{text && <span className="block text-sm text-ink-2">{text}</span>}</span>
    </div>
  );
}
/** Phrase qui s'écrit, lettre après lettre. */
const Typed = ({ d, children }: { d: number; children: string }) => <span aria-label={children}>{[...children].map((c, i) => <span key={i} aria-hidden className="demo-key" style={at(d + i * 0.028)}>{c}</span>)}</span>;
const Said = ({ d, children }: { d: number; children: string }) => <p className="demo-in ml-auto w-fit max-w-[88%] rounded-3xl rounded-br-lg bg-brand px-4 py-2.5 text-brand-ink" style={at(d)}><Typed d={d + 0.2}>{children}</Typed></p>;

function Call() {
  return (
    <>
      <div className="flex items-center gap-3.5 rounded-2xl bg-night p-4 text-white">
        <span aria-hidden className="demo-ring flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-ok-fill"><PhoneIncoming size={21} /></span>
        <span className="min-w-0 flex-1"><b className="block font-semibold">Vous êtes occupé, je décroche</b><span className="text-sm text-white/75">Nouveau client</span></span>
        <span aria-hidden className="flex h-8 items-center gap-1">{Array.from({ length: 9 }, (_, i) => <i key={i} className="demo-wave w-1 rounded-full bg-white/85" style={at(i * 0.11)} />)}</span>
      </div>
      <In d={1} className="w-fit max-w-[88%] rounded-3xl rounded-bl-lg bg-soft px-4 py-2.5"><Typed d={1.1}>Bonjour, j&apos;ai une fuite sous l&apos;évier, vous pouvez passer ?</Typed></In>
      <Row d={3.2} icon={MapPin} title="Mme Morel, 14 rue des Tanneurs" text="Fuite sous l'évier, à voir vite" />
      <Row d={4} icon={CalendarDays} title="Jeudi 9 h vous convient ?" text="Rendez-vous et réponse prêts, il ne reste qu'à valider" />
    </>
  );
}

const LINES: [string, string, number][] = [["Dépose et évacuation", "1 forfait", 48_000], ["Receveur et douche à l'italienne", "1 ensemble", 214_000], ["Faïence jusqu'au plafond", "22 m²", 143_000], ["Robinetterie et raccordement", "1 ensemble", 69_000]];
function Quote({ company }: { company: string }) {
  return (
    <>
      <Said d={0.2}>Salle de bains de 6 m², douche à l&apos;italienne, faïence jusqu&apos;au plafond.</Said>
      <div className="demo-in doc-sheet rounded-2xl p-5 text-[15px]" style={at(2.7)}>
        <div className="flex items-start justify-between gap-4 border-b border-[#0c0e1622] pb-3"><b className="min-w-0 text-base [overflow-wrap:anywhere]">{company}</b><span className="shrink-0 font-semibold">Devis</span></div>
        <ul className="divide-y divide-[#0c0e1614]">
          {LINES.map(([label, qty, cents], i) => <li key={label} className="demo-in flex items-baseline justify-between gap-3 py-2" style={at(3.1 + i * 0.45)}><span className="min-w-0">{label}<span className="block text-xs text-[#565c70]">{qty}</span></span><span className="shrink-0 font-medium tabular-nums">{euros(cents)}</span></li>)}
        </ul>
        <p className="demo-in flex justify-between border-t-2 border-[#0c0e16] pt-2.5 text-lg font-bold" style={at(5.1)}><span>Total HT</span><span className="tabular-nums">{euros(LINES.reduce((n, l) => n + l[2], 0))}</span></p>
      </div>
      <figure className="demo-in relative aspect-[16/10] overflow-hidden rounded-2xl bg-night" style={at(5.6)}>
        <Image src={house} alt="Maison en 3D, avec sa charpente et son échafaudage" fill sizes="(max-width: 48rem) 100vw, 44rem" className="object-cover" />
        <div aria-hidden className="demo-plan absolute inset-0" style={at(6.2)}><Plan /></div>
        <figcaption className="absolute bottom-3 left-3 rounded-lg bg-night/80 px-3 py-1.5 text-sm font-medium text-white">Votre plan devient une maison en 3D</figcaption>
      </figure>
    </>
  );
}
const Plan = () => (
  <svg viewBox="0 0 320 200" preserveAspectRatio="xMidYMid slice" className="h-full w-full bg-[#0f2a6b]" fill="none" stroke="#cfe0ff" strokeWidth="2">
    <path d="M0 20H320M0 40H320M0 60H320M0 80H320M0 100H320M0 120H320M0 140H320M0 160H320M0 180H320M40 0V200M80 0V200M120 0V200M160 0V200M200 0V200M240 0V200M280 0V200" stroke="#ffffff1c" strokeWidth="1" />
    <path d="M70 40H250V160H70ZM160 40V96M160 118V160M70 104H124M144 104H160M160 90H206M226 90H250" /><path d="M124 104A20 20 0 0 1 144 84M206 90A20 20 0 0 0 226 110" strokeWidth="1.2" /><path d="M70 24H250M70 20V28M250 20V28" strokeWidth="1.2" />
  </svg>
);

function Signed() {
  return (
    <>
      <div className="flex items-center gap-4 rounded-2xl border border-line bg-paper p-4">
        <div className="min-w-0 flex-1"><p className="text-sm text-ink-2">Devis de M. Bernard, 14 200 €</p><p className="font-semibold">Signé sur son téléphone</p></div>
        <svg aria-hidden viewBox="0 0 120 44" className="h-12 w-32 shrink-0 text-accent" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round"><path pathLength={1} className="demo-draw" d="M6 32C14 6 26 4 24 20S12 40 26 30 40 12 44 22 48 34 58 24 66 14 70 24 78 32 88 20 100 18 114 26" /></svg>
      </div>
      <Row d={1.6} icon={HardHat} title="Chantier créé" text="9 tâches, dans l'ordre" />
      <Row d={2.2} icon={FolderOpen} title="Dossier et discussion d'équipe" text="Déjà ouverts" />
      <Row d={2.8} icon={Wallet} title="Facture d'acompte préparée" text="4 260 €, à relire" />
      <Row d={3.4} icon={Package} title="12 matériaux à prévoir" text="La liste sort du devis" />
    </>
  );
}

function Field() {
  return (
    <>
      <div className="photo relative aspect-[16/9] rounded-2xl">
        {/* eslint-disable-next-line @next/next/no-img-element -- photo fournie avec l'application, déjà à la bonne taille. */}
        <img src="/site-artisan/plomberie.webp" alt="Photo de plomberie prise sur un chantier" className="absolute inset-0 h-full w-full object-cover" />
        <span aria-hidden className="demo-scan absolute inset-x-0 top-0 h-1/3" />
      </div>
      <Said d={0.8}>J&apos;ai fini l&apos;évacuation, il manque deux coudes, et le mur du fond est humide.</Said>
      <Row d={3.2} icon={Check} title="Évacuation terminée" text="La photo est rangée dans le chantier" />
      <Row d={3.8} icon={Package} title="2 coudes à commander" text="Ajoutés à la liste" />
      <Row d={4.4} icon={AlertTriangle} tone="warn" title="Mur humide signalé" text="Avec la photo, pour décider" />
    </>
  );
}

const DAYS = ["Lun", "Mar", "Mer", "Jeu", "Ven"];
function Weather() {
  return (
    <>
      <div className="grid grid-cols-5 gap-1.5 rounded-2xl border border-line bg-paper p-3 text-center text-sm">
        {DAYS.map((d, i) => <span key={d} className="text-ink-2">{d}{i === 3 && <CloudRain size={17} className="demo-in mx-auto mt-1 text-accent" style={at(0.6)} aria-label="Pluie" />}</span>)}
        <span className="demo-shift col-start-4 row-start-2 mt-1 rounded-lg bg-brand py-2 text-xs font-semibold text-brand-ink" style={at(2.4)}>Toiture</span>
      </div>
      <Row d={1.1} icon={CloudRain} tone="warn" title="Pluie jeudi chez Lambert" text="La toiture est prévue ce jour-là" />
      <Row d={2.7} icon={CalendarDays} title="Mercredi est libre" text="Je décale la toiture d'un jour ? Rien ne bouge sans vous" />
      <Row d={3.6} icon={AlertTriangle} tone="danger" title="Devis : 40 m². Commande : 30 m²." text="Il manque 10 m² de carrelage, vu avant la pose" />
    </>
  );
}

function Order() {
  return (
    <>
      <div className="rounded-2xl border border-line bg-paper p-4">
        <p className="flex justify-between gap-3 font-semibold"><span>Colle à carrelage</span><span className="tabular-nums text-danger demo-in" style={at(1.6)}>8 sacs</span></p>
        <div className="relative mt-3 h-3 rounded-full bg-track"><span className="demo-drain absolute inset-y-0 left-0 w-1/4 rounded-full bg-danger" /><span aria-hidden className="absolute -inset-y-1 left-[45%] w-0.5 bg-ink" /></div>
        <p className="mt-2 text-sm text-ink-2">Il en faut 14 lundi</p>
      </div>
      <Row d={2.1} icon={Package} title="Commande prête : 6 sacs, 92 €" text="Chez votre fournisseur habituel" />
      <Row d={3} icon={Mail} title="Livraison en retard ? Je relance" text="Et je dis quelles tâches vont bouger" />
    </>
  );
}

function Team() {
  const people: [string, string[]][] = [["Paul", ["Lambert", "Lambert", "Garnier"]], ["Karim", ["Garnier", "Garnier", "Garnier"]], ["Lucas", ["", "Bernard", "Bernard"]]];
  return (
    <>
      <div className="overflow-hidden rounded-2xl border border-line bg-paper p-3 text-sm">
        <div className="grid grid-cols-[4rem_repeat(3,1fr)] gap-1.5">
          <span />{["Lundi", "Mardi", "Mercredi"].map((d) => <span key={d} className="text-center text-ink-2">{d}</span>)}
          {people.map(([name, days], r) => [<b key={name} className="self-center font-semibold">{name}</b>, ...days.map((s, i) => (
            <span key={name + i} className={clsx("relative flex h-10 items-center justify-center overflow-hidden rounded-lg text-xs font-semibold", s === "Lambert" ? "bg-serie-1/25" : s === "Garnier" ? "bg-serie-3/25" : s ? "bg-serie-2/25" : "bg-soft")}>
              {s}
              {r === 1 && i === 0 && <span className="demo-in absolute inset-0 flex items-center justify-center bg-danger-soft text-danger" style={at(1)}>Malade</span>}
              {r === 2 && i === 0 && <span className="demo-in absolute inset-0 flex items-center justify-center bg-ok-fill text-white" style={at(2.8)}>Garnier</span>}
            </span>
          ))])}
        </div>
      </div>
      <Row d={1.4} icon={AlertTriangle} tone="warn" title="7 h 00 : Karim est malade" text="2 tâches touchées chez Garnier" />
      <Row d={2.5} icon={Sparkles} title="7 h 01 : Lucas est libre et sait le faire" text="Je le place chez Garnier ?" />
    </>
  );
}

function Money({ company }: { company: string }) {
  return (
    <>
      <div className="rounded-2xl border border-line bg-paper p-4">
        <p className="text-sm text-ink-2">Votre compte, dans les semaines qui viennent</p>
        <svg viewBox="0 0 320 110" className="mt-2 w-full" fill="none" role="img" aria-label="Courbe : le compte passait sous zéro, il reste au-dessus une fois la facture payée">
          <path d="M0 78H320" className="stroke-line-2" strokeDasharray="4 5" />
          <path pathLength={1} className="demo-draw stroke-danger" strokeWidth="3" strokeLinecap="round" d="M4 30C50 28 80 44 120 58S190 104 230 100 290 84 316 80" />
          <path pathLength={1} className="demo-draw stroke-ok" style={at(4.4)} strokeWidth="3.5" strokeLinecap="round" d="M120 58C150 62 165 40 200 36S280 34 316 20" />
        </svg>
      </div>
      <Row d={1.6} icon={AlertTriangle} tone="danger" title="Compte sous zéro le 28" text="La facture de M. Bernard a 7 jours de retard" />
      <div className="demo-in doc-sheet rounded-2xl p-4 text-[15px]" style={at(2.3)}><p className="text-xs text-[#565c70]">Relance prête, au nom de {company}</p><p className="mt-1.5"><Typed d={2.5}>Bonjour Monsieur Bernard, sauf erreur, la facture de 1 850 € reste à régler. Merci d&apos;avance.</Typed></p></div>
      <Row d={5.6} icon={Check} title="Payée. Le compte reste au-dessus de zéro" text="La relance s'arrête toute seule" />
    </>
  );
}

function Leads() {
  const ads: [string, string, boolean][] = [["Entretien d'espaces verts", "Pas votre métier", false], ["Ravalement d'une école", "À 12 km, réponse avant le 20", true], ["Peinture d'un gymnase", "À 340 km", false], ["Rénovation de 6 logements", "À 25 km, réponse avant le 4", true]];
  return (
    <>
      {ads.map(([t, why, ok], i) => (
        <div key={t} className={clsx("demo-in", ok && "relative")} style={at(0.3 + i * 0.35)}>
          <div className={clsx("flex items-center gap-3 rounded-2xl border px-3.5 py-3", ok ? "border-accent-line bg-accent-soft" : "demo-drop border-line bg-paper")} style={at(2 + i * 0.25)}>
            <span aria-hidden className={clsx("flex h-9 w-9 shrink-0 items-center justify-center rounded-xl", ok ? "bg-ok-fill text-white" : "bg-soft text-muted")}>{ok ? <Check size={18} /> : <FileText size={18} />}</span>
            <span><span className="block font-semibold leading-snug">{t}</span><span className="block text-sm text-ink-2">{why}</span></span>
          </div>
        </div>
      ))}
    </>
  );
}

function Proof() {
  return (
    <>
      <p className="w-fit max-w-[88%] rounded-3xl rounded-bl-lg bg-soft px-4 py-2.5"><Typed d={0.2}>Vous n&apos;aviez jamais parlé de cette fissure.</Typed></p>
      <Row d={1.8} icon={FolderOpen} title="Photo du 12 mars" text="La fissure, avant les travaux" />
      <Row d={2.4} icon={MessageSquareText} title="Message du client, le 13 mars" text="« Vu pour la fissure, on continue. »" />
      <Row d={3} icon={FileText} title="Compte rendu signé" text="Retrouvé et ajouté au dossier" />
      <Row d={3.9} icon={House} title="Et le carnet de sa maison" text="Ce qui a été posé, où, et quand" />
    </>
  );
}

function Journal() {
  return (
    <>
      {([["8 h 04", "Relance écrite pour M. Bernard"], ["9 h 30", "12 photos rangées chez Lambert"], ["11 h 12", "Commande de colle préparée"]] as const).map(([h, t], i) => (
        <div key={h} className="demo-in flex items-center gap-3 rounded-2xl border border-line bg-paper px-3.5 py-3" style={at(0.3 + i * 0.6)}>
          <span className="w-14 shrink-0 text-sm tabular-nums text-ink-2">{h}</span><span className="min-w-0 flex-1 font-semibold leading-snug">{t}</span>
          <span className="flex shrink-0 items-center gap-1.5 rounded-lg border border-line-2 px-2.5 py-1.5 text-sm"><Undo2 size={15} aria-hidden />Défaire</span>
        </div>
      ))}
    </>
  );
}

function Fill() {
  return (
    <>
      <Said d={0.2}>Crée le chantier de Mme Garnier à Sèvres, salle de bains, début lundi.</Said>
      <div className="demo-in rounded-2xl border border-line bg-paper p-4" style={at(2.5)}>
        <p className="flex items-center gap-2 font-semibold"><HardHat size={19} aria-hidden className="text-accent" />Nouveau chantier</p>
        <dl className="mt-3 grid grid-cols-2 gap-2.5">{[["Client", "Mme Garnier"], ["Ville", "Sèvres"], ["Travaux", "Salle de bains"], ["Début", "Lundi"]].map(([k, v], i) => <div key={k} className="rounded-xl bg-soft px-3 py-2"><dt className="text-xs text-ink-2">{k}</dt><dd className="font-medium"><Typed d={2.9 + i * 0.4}>{v}</Typed></dd></div>)}</dl>
      </div>
      <Row d={4.8} icon={Check} title="C'est fait" text="Dossier et discussion d'équipe compris" />
    </>
  );
}

const DEMOS: Record<string, React.ComponentType<{ company: string }>> = { debut: Fill, messages: Call, clients: Leads, devis: Quote, signe: Signed, terrain: Field, alertes: Weather, achats: Order, equipe: Team, argent: Money, apres: Proof, controle: Journal };
export const hasDemo = (key: string) => key in DEMOS;

/** Démonstration d'un sujet : une scène inventée, toujours marquée « Exemple », au nom de l'entreprise. */
export function GuideDemo({ chapter, company }: { chapter: string; company: string }) {
  const [round, setRound] = useState(0);
  const Scene = DEMOS[chapter];
  return (
    <section aria-label="Exemple" className="demo overflow-hidden rounded-3xl p-3 sm:p-4">
      <div className="mb-3 flex items-center justify-between gap-3 px-1 text-sm">
        <span className="rounded-full bg-soft px-3 py-1 font-medium">Exemple</span>
        <button type="button" onClick={() => setRound(round + 1)} className="press flex items-center gap-1.5 rounded-lg px-2 py-1 text-ink-2 hover:text-ink"><RotateCcw size={15} aria-hidden />Revoir</button>
      </div>
      <div key={round} className="space-y-2.5 text-[15px] leading-relaxed"><Scene company={company} /></div>
    </section>
  );
}
