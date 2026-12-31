import { ModuleTabs } from "@/components/nav";
import { Fragment } from "react";
import Link from "@/components/link";
import { ChevronLeft, Inbox as InboxIcon, Settings2 } from "lucide-react";
import clsx from "clsx";
import { requireCtx } from "@/server/auth/session";
import { requirePage } from "@/server/lib/page";
import { can, requirePerm } from "@/server/permissions";
import { byThread, getInboxThread, listInbox, type Channel } from "@/server/services/inbox";
import { ActionForm } from "@/components/action-form";
import { BrandIcon, CHANNEL_BRAND } from "@/components/brand-icons";
import { ChatAvatar } from "@/components/chat-parts";
import { InboxReply, ThreadEnd } from "@/components/inbox-reply";
import { InboxBrief } from "@/components/note-brief";
import { VoicePlayer } from "@/components/voice-note";
import { inboxNotes } from "@/server/services/call-notes";
import { voiceOf } from "@/server/services/inbox-voice";
import { Empty } from "@/components/ui";
import { EmojiText } from "@/components/emoji";
import { dayFr, hourFr, sameDay, splitLinks, whenFr } from "@/lib/messages";
import { inboxStatusAction, syncInboxAction } from "@/app/_actions/connections";

export const metadata = { title: "Boîte de réception" };

const TABS: { key: string; label: string }[] = [
  { key: "", label: "Tout" },
  { key: "email", label: "Emails" },
  { key: "whatsapp", label: "WhatsApp" },
  { key: "sms", label: "SMS" },
  { key: "call", label: "Appels" },
  { key: "archived", label: "Archivés" },
];
const CHANNEL_LABEL: Record<string, string> = { email: "Email", whatsapp: "WhatsApp", sms: "SMS", call: "Appel" };

export default async function InboxPage({ searchParams }: { searchParams: Promise<{ c?: string; m?: string }> }) {
  const ctx = await requireCtx();
  requirePage(ctx, "inbox.read");
  requirePerm(ctx, "inbox.read");
  const sp = await searchParams;
  const tab = TABS.some((t) => t.key === sp.c) ? (sp.c ?? "") : "";
  const current = sp.m ? await getInboxThread(ctx, sp.m).catch(() => null) : null;
  const briefs = await inboxNotes(ctx, current?.thread.filter((t) => t.channel === "call").map((t) => t.id) ?? []);
  const rows = byThread(await listInbox(ctx, tab === "archived" ? { status: "archived" } : { channel: (tab || undefined) as Channel | undefined }));
  const q = (extra: Record<string, string | undefined>) => {
    const p = new URLSearchParams(Object.entries({ c: tab || undefined, ...extra }).filter(([, v]) => v) as [string, string][]);
    return `/inbox${p.size ? `?${p}` : ""}`;
  };

  const back = q({});
  return (
    <>
    <ModuleTabs className="mb-4" />
    <div className="chat-shell" data-open={current ? "" : undefined}>
      <div className={clsx("min-h-0 w-full shrink-0 flex-col md:border-line lg:flex lg:w-96 lg:border-r", current ? "hidden" : "flex")}>
        <header className="shrink-0 space-y-3 px-4 pb-3 pt-4 md:px-3.5">
          <div className="flex items-start gap-2">
            <div className="min-w-0 flex-1">
              <h1 className="text-2xl font-bold">Boîte de réception</h1>
              <p className="text-[13px] text-muted">Vos clients, sur tous les canaux.</p>
            </div>
            {can(ctx, "admin.settings") && <Link href="/settings/connections" aria-label="Connexions" title="Connexions" className="press flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-soft"><Settings2 size={18} aria-hidden /></Link>}
          </div>
          <nav aria-label="Canal" className="flex gap-1.5 overflow-x-auto [scrollbar-width:none]">
            {TABS.map((t) => (
              <Link key={t.key} href={t.key ? `/inbox?c=${t.key}` : "/inbox"} aria-current={tab === t.key ? "page" : undefined} className={clsx("shrink-0 rounded-full px-3 py-1.5 text-[13px] font-medium", tab === t.key ? "bg-accent-soft text-accent" : "bg-soft text-ink-2")}>{t.label}</Link>
            ))}
          </nav>
        </header>
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
          {rows.length === 0 ? (
            <Empty>Aucun message. Connectez votre boîte mail, WhatsApp ou un numéro dans Paramètres &gt; Connexions.</Empty>
          ) : (
            <ul className="md:px-1.5">
              {rows.map(({ m, clientName }) => {
                const name = m.fromName || m.fromAddr || "Inconnu", on = current?.message.id === m.id, fresh = m.status === "new";
                return (
                  <li key={m.id}>
                    <Link href={q({ m: m.id })} aria-current={on ? "page" : undefined} className={clsx("flex items-center gap-3 px-4 md:rounded-xl md:px-2.5", on ? "bg-accent-soft" : "hover:bg-soft active:bg-soft")}>
                      <span className="relative shrink-0">
                        <ChatAvatar kind="direct" name={name} seed={m.fromAddr ?? name} />
                        <span className="absolute -bottom-1 -right-1 rounded-lg border-2 border-card-low"><BrandIcon brand={CHANNEL_BRAND[m.channel] ?? "email"} size={20} /></span>
                      </span>
                      <span className="min-w-0 flex-1 border-b border-line py-3 md:border-0 md:py-2.5">
                        <span className="flex items-baseline gap-2">
                          <span className={clsx("min-w-0 flex-1 truncate text-[15px]", fresh ? "font-bold" : "font-semibold")}>{name}</span>
                          <span className={clsx("shrink-0 text-xs tabular-nums", fresh ? "font-semibold text-accent" : "text-muted")}>{whenFr(m.receivedAt)}</span>
                        </span>
                        <span className="mt-0.5 flex items-center gap-2">
                          <span className={clsx("min-w-0 flex-1 truncate text-sm", fresh ? "text-ink" : "text-muted")}><EmojiText>{m.subject || m.body.replace(/^\[Message vocal\]/, "Message vocal :").replace(/ :$/, "").slice(0, 140)}</EmojiText></span>
                          {fresh && <span className="h-2.5 w-2.5 shrink-0 rounded-full bg-brand"><span className="sr-only">Nouveau</span></span>}
                        </span>
                        {clientName && clientName !== name && <span className="mt-0.5 block truncate text-xs text-ok">Client : {clientName}</span>}
                      </span>
                    </Link>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
        <div className="shrink-0 border-t border-line p-2 flex justify-center [&_form>div:last-child]:mt-0"><ActionForm action={syncInboxAction} submit="Relever les emails" variant="secondary" /></div>
      </div>
      {!current ? (
        <div className="chat-wall hidden flex-1 flex-col items-center justify-center gap-3 p-8 text-center lg:flex">
          <span aria-hidden className="tile flex h-16 w-16 items-center justify-center rounded-full"><InboxIcon size={28} strokeWidth={1.7} /></span>
          <p className="text-lg font-semibold">Choisissez un message</p>
          <p className="max-w-xs text-sm text-muted">Emails, WhatsApp, SMS et appels de vos clients : lisez et répondez ici.</p>
        </div>
      ) : (
        <section aria-label={current.message.fromName || current.message.fromAddr || "Message"} className="flex min-h-0 flex-1 flex-col">
          <header className="flex shrink-0 items-center gap-2.5 border-b border-line bg-card-low px-2 pb-2 pt-[calc(0.5rem+var(--safe-top))] md:px-4 md:py-2.5">
            <Link href={back} aria-label="Retour aux messages" className="press -mr-1.5 flex h-11 w-9 shrink-0 items-center justify-center lg:hidden"><ChevronLeft size={27} aria-hidden /></Link>
            <BrandIcon brand={CHANNEL_BRAND[current.message.channel] ?? "email"} size={38} />
            <div className="min-w-0 flex-1">
              <h1 className="truncate text-base font-semibold leading-tight">{current.message.fromName || current.message.fromAddr || "Inconnu"}</h1>
              <p className="truncate text-[13px] text-muted">{CHANNEL_LABEL[current.message.channel]}{current.message.subject ? ` · ${current.message.subject}` : ""}</p>
            </div>
            <div className="[&_form>div:last-child]:mt-0">
              <ActionForm action={inboxStatusAction} submit={current.message.status === "archived" ? "Désarchiver" : "Archiver"} variant="secondary">
                <input type="hidden" name="id" value={current.message.id} />
                <input type="hidden" name="status" value={current.message.status === "archived" ? "read" : "archived"} />
              </ActionForm>
            </div>
          </header>
          <div className="chat-wall flex min-h-0 flex-1 flex-col">
            <ol key={current.message.id} aria-label="Messages" tabIndex={0} className="flex min-h-0 flex-1 flex-col overflow-y-auto overscroll-contain px-3.5 pb-2 pt-3 outline-none md:px-6">
              <li aria-hidden className="mt-auto" />
              {current.thread.map((t, i) => {
                const prev = current.thread[i - 1], out = t.direction === "out";
                const at = t.receivedAt.toISOString(), day = !prev || !sameDay(prev.receivedAt.toISOString(), at), first = day || prev.direction !== t.direction;
                const vocal = voiceOf(t.meta), said = vocal ? t.body.replace(/^\[Message vocal\]\s*/, "") : t.body;
                const turns = (t.meta as { turns?: { role: string; text: string }[] }).turns;
                return (
                  <Fragment key={t.id}>
                    {day && <li className="mx-auto my-2.5"><span className="rounded-full bg-bubble-in px-3 py-1 text-xs font-medium text-ink-2 shadow-sm">{dayFr(at)}</span></li>}
                    <li className={clsx("flex", out ? "justify-end" : "justify-start", first ? "mt-2.5" : "mt-0.5")}>
                      <div className={clsx("bubble max-w-[86%] md:max-w-[76%]", out ? "bubble-out" : "bubble-in", first && "bubble-tail")}>
                        {t.subject && t.subject !== prev?.subject && <p className="mb-1 font-semibold">{t.subject}</p>}
                        {vocal && <VoicePlayer src={`/api/inbox/${t.id}/voice`} seconds={vocal.seconds} peaks={vocal.peaks} mine={out} />}
                        {said && <p className={clsx("whitespace-pre-wrap", vocal && "text-[14px] text-ink-2")}>{splitLinks(said).map((x, n) => x.href ? <a key={n} href={x.href} {...(x.href.startsWith("http") ? { target: "_blank", rel: "noopener noreferrer" } : {})} className={clsx("font-medium underline underline-offset-2", x.href.startsWith("tel:") && "whitespace-nowrap")}>{x.text}</a> : <Fragment key={n}><EmojiText>{x.text}</EmojiText></Fragment>)}</p>}
                        {briefs.get(t.id)?.status === "done" && <InboxBrief note={briefs.get(t.id)!} />}
                        {Array.isArray(turns) && (
                          <details className="mt-2 text-[13px]">
                            <summary className="cursor-pointer font-medium">Conversation avec l&apos;agent vocal</summary>
                            <ul className="mt-1.5 space-y-1.5">{turns.map((x, n) => <li key={n}><span className="font-semibold">{x.role === "agent" ? "Agent" : "Appelant"} :</span> {x.text}</li>)}</ul>
                          </details>
                        )}
                        <p className="mt-0.5 text-right text-[11px] leading-none text-[var(--bubble-muted)]">{hourFr(at)}</p>
                      </div>
                    </li>
                  </Fragment>
                );
              })}
              <ThreadEnd />
            </ol>
            {can(ctx, "inbox.write") && current.message.fromAddr && <InboxReply key={current.message.id} id={current.message.id} voice={current.message.channel === "whatsapp"} placeholder={current.message.channel === "call" ? "Répondre par SMS, ou dictez" : `Répondre par ${CHANNEL_LABEL[current.message.channel] === "Email" ? "email" : CHANNEL_LABEL[current.message.channel]}${current.message.channel === "whatsapp" ? "" : ", ou dictez"}`} />}
          </div>
        </section>
      )}
    </div>
    </>
  );
}
