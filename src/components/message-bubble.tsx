"use client";
import { Fragment } from "react";
import Link from "@/components/link";
import clsx from "clsx";
import { Check, CheckCheck, Clock3, Download, FileText, MapPin, Navigation, Sparkles, TriangleAlert } from "lucide-react";
import { bigEmoji, colorOf, hourFr, isPhoto, isVoice, splitLinks, type MessageAttachment, type MessageQuote, type MessageView } from "@/lib/messages";
import { EmojiText } from "./emoji";
import { VoicePlayer } from "./voice-note";

/** Message affiché ; `urls` : fichiers encore sur l'appareil, pas encore envoyés. */
export type Shown = MessageView & { state?: "sending" | "waiting" | "failed"; error?: string; urls?: string[] };
export const fileUrl = (m: Shown, i: number) => m.urls?.[i] ?? `/api/documents/${m.attachments[i].documentId}`;
const whoStyle = (id: string | null) => ({ color: `color-mix(in srgb, ${colorOf(id)} 62%, var(--color-ink))` });

function Ticks({ m }: { m: Shown }) {
  if (m.state === "failed") return <TriangleAlert size={14} className="text-danger" aria-label="Non envoyé" />;
  if (m.state === "sending") return <Clock3 size={13} aria-label="Envoi en cours" />;
  if (m.state === "waiting") return <Clock3 size={13} aria-label="Partira au retour du réseau" />;
  if (m.seen === "none") return <Check size={15} aria-label="Envoyé" />;
  return <CheckCheck size={16} className={m.seen === "all" ? "text-seen" : undefined} aria-label={m.seen === "all" ? "Vu" : "Vu par une partie des personnes"} />;
}

export function Quote({ q, onClick }: { q: MessageQuote; onClick?: () => void }) {
  return (
    <button type="button" onClick={onClick} className="mb-1 block w-full min-w-40 rounded-lg border-l-4 bg-ink/8 py-1 pl-2.5 pr-3 text-left text-[13px]" style={{ borderColor: colorOf(q.who) }}>
      <span className="block truncate font-semibold" style={whoStyle(q.who)}>{q.author}</span>
      <span className="line-clamp-2 [overflow-wrap:anywhere]"><EmojiText>{q.text}</EmojiText></span>
    </button>
  );
}

/** Une à quatre photos en mosaïque ; au-delà, « +3 » sur la dernière. Taille fixe : rien ne bouge au chargement. */
function Photos({ m, alone, onOpen }: { m: Shown; alone: boolean; onOpen: (i: number) => void }) {
  const list = m.attachments.flatMap((a, i) => (isPhoto(a) ? [{ a, i }] : []));
  if (!list.length) return null;
  const four = list.slice(0, 4), one = four.length === 1;
  return (
    <div className={clsx("-mx-[0.45rem] -mt-[0.15rem] grid w-[17.5rem] max-w-[calc(100%+0.9rem)] gap-0.5 overflow-hidden rounded-[0.85rem]", alone ? "-mb-[0.2rem]" : "mb-1", !one && "grid-cols-2")}>
      {four.map(({ a, i }, n) => (
        <button key={i} type="button" onClick={() => onOpen(i)} aria-label={`Voir la photo ${a.name}`} className={clsx("relative block bg-soft", one ? "aspect-[4/3]" : four.length === 3 && n === 0 ? "col-span-2 aspect-[2/1]" : "aspect-square")}>
          {/* eslint-disable-next-line @next/next/no-img-element -- fichier privé servi après contrôle d'accès */}
          <img src={m.urls?.[i] ?? `${fileUrl(m, i)}?size=view`} alt="" loading="lazy" draggable={false} className="absolute inset-0 h-full w-full object-cover" />
          {n === 3 && list.length > 4 && <span className="absolute inset-0 flex items-center justify-center bg-black/55 text-2xl font-semibold text-white">+{list.length - 4}</span>}
        </button>
      ))}
    </div>
  );
}

function FileCard({ a, href }: { a: MessageAttachment; href?: string }) {
  const ext = a.name.includes(".") ? a.name.split(".").pop()!.toUpperCase().slice(0, 5) : "FICHIER";
  const inner = (
    <>
      <span className="flex h-10 w-9 shrink-0 items-center justify-center rounded-md bg-danger-fill text-white"><FileText size={19} aria-hidden /></span>
      <span className="min-w-0 flex-1"><span className="block truncate text-sm font-medium">{a.name}</span><span className="block text-[11px] text-[var(--bubble-muted)]">{ext}</span></span>
      {href && <Download size={17} aria-hidden className="shrink-0 text-[var(--bubble-muted)]" />}
    </>
  );
  const style = "mb-1 flex w-64 max-w-full items-center gap-2.5 rounded-lg bg-ink/8 p-2";
  return href ? <Link href={href} className={style}>{inner}</Link> : <span className={style}>{inner}</span>;
}

/** Contenu d'une bulle : citation, photos, vocal, documents, texte avec liens, adresses, puis l'heure en bas à droite. */
export function MessageBubble({ m, first, group, onPhoto, onQuote }: { m: Shown; first: boolean; group: boolean; onPhoto: (i: number) => void; onQuote: (id: string) => void }) {
  const big = !m.attachments.length && !m.reply && bigEmoji(m.body);
  const named = first && !m.mine && (group || m.kind !== "user");
  const photoOnly = !m.body && !m.places.length && m.attachments.length > 0 && m.attachments.every(isPhoto);
  const stamp = <><time dateTime={m.at}>{hourFr(m.at)}</time>{m.mine && <Ticks m={m} />}</>;
  return (
    <div className={clsx("bubble w-fit max-w-full", m.mine ? "bubble-out" : "bubble-in", first && "bubble-tail")}>
      {named && <p className="mb-0.5 flex items-center gap-1 text-[13px] font-semibold" style={whoStyle(m.who)}>{m.kind !== "user" && <Sparkles size={13} aria-hidden />}{m.author}</p>}
      {m.mine && m.kind === "ai" && <p className="mb-0.5 flex items-center gap-1 text-[12px] text-[var(--bubble-muted)]"><Sparkles size={12} aria-hidden />Écrit par l&apos;assistant</p>}
      {m.reply && <Quote q={m.reply} onClick={() => onQuote(m.reply!.id)} />}
      <Photos m={m} alone={photoOnly} onOpen={onPhoto} />
      {m.attachments.map((a, i) => isPhoto(a) ? null : isVoice(a)
        ? <VoicePlayer key={i} src={fileUrl(m, i)} seconds={a.seconds} peaks={a.peaks} mine={m.mine} />
        : <FileCard key={i} a={a} href={m.urls ? undefined : `/documents/${a.documentId}`} />)}
      {m.body && (
        <p className={clsx("whitespace-pre-wrap", big && "text-[2.6rem] leading-tight")}>
          {big ? <EmojiText>{m.body}</EmojiText> : splitLinks(m.body).map((p, i) => p.href ? <a key={i} href={p.href} {...(p.href.startsWith("http") ? { target: "_blank", rel: "noopener noreferrer" } : {})} className={clsx("font-medium underline underline-offset-2", p.href.startsWith("tel:") && "whitespace-nowrap")}>{p.text}</a> : <Fragment key={i}><EmojiText>{p.text}</EmojiText></Fragment>)}
          {/* Réserve la place de l'heure au bout de la dernière ligne. */}
          <span aria-hidden className={clsx("inline-block h-1", m.mine ? "w-15" : "w-11")} />
        </p>
      )}
      {m.places.map((p) => p.lat != null && p.lon != null ? (
        <span key={p.text} className="mb-3 mt-1.5 block w-64 max-w-full rounded-lg bg-ink/8 p-2.5 text-[13px]">
          <span className="flex gap-2"><MapPin size={17} className="mt-0.5 shrink-0" aria-hidden /><span className="font-medium">{p.label}</span></span>
          <span className="mt-2 grid grid-cols-2 gap-1.5 text-center font-semibold">
            <a href={`https://www.google.com/maps/dir/?api=1&destination=${p.lat},${p.lon}`} target="_blank" rel="noopener noreferrer" className="flex items-center justify-center gap-1.5 rounded-md bg-ink/10 py-2"><Navigation size={14} aria-hidden />Itinéraire</a>
            <a href={`https://waze.com/ul?ll=${p.lat},${p.lon}&navigate=yes`} target="_blank" rel="noopener noreferrer" className="rounded-md bg-ink/10 py-2">Waze</a>
          </span>
        </span>
      ) : (
        <span key={p.text} className="mb-3 mt-1.5 flex gap-2 rounded-lg bg-warn-soft p-2.5 text-[13px] text-warn"><TriangleAlert size={16} className="mt-0.5 shrink-0" aria-hidden /><span>Adresse à vérifier avant de partir : « {p.text} » peut être {p.candidates?.join(" ou ")}.</span></span>
      ))}
      <span className={clsx("pointer-events-none absolute flex items-center gap-1 text-[11px] leading-none tabular-nums", photoOnly ? "bottom-2.5 right-2.5 rounded-full bg-black/60 px-2 py-1 text-white" : "bottom-1.5 right-2.5 text-[var(--bubble-muted)]")}>{stamp}</span>
      {!m.body && !m.places.length && !photoOnly && !isVoice(m.attachments[0] ?? { mimeType: "" }) && <span aria-hidden className="block h-3" />}
    </div>
  );
}
