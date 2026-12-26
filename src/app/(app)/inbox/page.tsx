import Link from "next/link";
import clsx from "clsx";
import { requireCtx } from "@/server/auth/session";
import { requirePage } from "@/server/lib/page";
import { can, requirePerm } from "@/server/permissions";
import { getInboxThread, listInbox, type Channel } from "@/server/services/inbox";
import { ActionForm } from "@/components/action-form";
import { BrandIcon, CHANNEL_BRAND } from "@/components/brand-icons";
import { Badge, Card, Empty, PageHeader, TextArea } from "@/components/ui";
import { dateTimeFr } from "@/lib/format";
import { inboxStatusAction, replyInboxAction, syncInboxAction } from "@/app/_actions/connections";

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
  const rows = await listInbox(ctx, tab === "archived" ? { status: "archived" } : { channel: (tab || undefined) as Channel | undefined });
  const current = sp.m ? await getInboxThread(ctx, sp.m).catch(() => null) : null;
  const q = (extra: Record<string, string | undefined>) => {
    const p = new URLSearchParams(Object.entries({ c: tab || undefined, ...extra }).filter(([, v]) => v) as [string, string][]);
    return `/inbox${p.size ? `?${p}` : ""}`;
  };

  return (
    <>
      <PageHeader title="Boîte de réception" subtitle="Emails, WhatsApp, SMS et appels de vos clients, au même endroit." actions={
        <div className="flex gap-2">
          <ActionForm action={syncInboxAction} submit="Relever les emails" variant="secondary" />
          {can(ctx, "admin.settings") && <Link href="/settings/connections" className="press mt-3 rounded-lg border border-line bg-paper px-3.5 py-2 text-sm">Connexions</Link>}
        </div>
      } />
      <div className="mb-4 flex flex-wrap gap-1">
        {TABS.map((t) => (
          <Link key={t.key} href={t.key ? `/inbox?c=${t.key}` : "/inbox"} className={clsx("press rounded-full px-3 py-1 text-sm", tab === t.key ? "bg-brand text-white" : "border border-line bg-paper text-ink-2 hover:bg-soft")}>
            {t.label}
          </Link>
        ))}
      </div>
      <div className="grid gap-4 lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
        <Card className="p-2">
          {rows.length === 0 ? (
            <Empty>Aucun message. Connectez votre boîte mail, WhatsApp ou un numéro dans Paramètres &gt; Connexions.</Empty>
          ) : (
            <ul className="divide-y divide-line">
              {rows.map(({ m, clientName }) => (
                <li key={m.id}>
                  <Link href={q({ m: m.id })} className={clsx("flex gap-3 rounded-lg px-2 py-2.5 hover:bg-soft", current?.message.id === m.id && "bg-soft")}>
                    <BrandIcon brand={CHANNEL_BRAND[m.channel] ?? "email"} size={28} />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-2">
                        <span className={clsx("truncate text-sm", m.status === "new" ? "font-semibold" : "text-ink-2")}>{m.fromName || m.fromAddr || "Inconnu"}</span>
                        <span className="shrink-0 text-xs text-muted">{dateTimeFr(m.receivedAt)}</span>
                      </div>
                      <div className="truncate text-xs text-muted">{m.subject ? `${m.subject} · ` : ""}{m.body.slice(0, 140)}</div>
                      <div className="mt-1 flex gap-1">
                        {m.status === "new" && <Badge tone="blue">Nouveau</Badge>}
                        {clientName && <Badge tone="green">{clientName}</Badge>}
                      </div>
                    </div>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </Card>
        <div>
          {!current ? (
            <Card>
              <Empty>Choisissez un message pour le lire et répondre.</Empty>
            </Card>
          ) : (
            <Card
              title={
                <span className="flex items-center gap-2">
                  <BrandIcon brand={CHANNEL_BRAND[current.message.channel] ?? "email"} size={22} />
                  {CHANNEL_LABEL[current.message.channel]} · {current.message.fromName || current.message.fromAddr}
                </span>
              }
              actions={
                <ActionForm action={inboxStatusAction} submit={current.message.status === "archived" ? "Désarchiver" : "Archiver"} variant="secondary">
                  <input type="hidden" name="id" value={current.message.id} />
                  <input type="hidden" name="status" value={current.message.status === "archived" ? "read" : "archived"} />
                </ActionForm>
              }
            >
              {current.message.subject && <h3 className="mb-2 font-semibold">{current.message.subject}</h3>}
              <div className="space-y-3">
                {current.thread.map((t) => (
                  <div key={t.id} className={clsx("rounded-lg px-3 py-2 text-sm", t.direction === "out" ? "ml-8 bg-accent-soft" : "mr-8 bg-soft")}>
                    <div className="mb-1 text-xs text-muted">
                      {t.direction === "out" ? "Vous" : t.fromName || t.fromAddr} · {dateTimeFr(t.receivedAt)}
                    </div>
                    <p className="whitespace-pre-wrap break-words">{t.body}</p>
                    {t.channel === "call" && Array.isArray((t.meta as { turns?: unknown[] }).turns) && (
                      <details className="mt-2 text-xs">
                        <summary className="cursor-pointer text-muted">Conversation avec l&apos;agent vocal</summary>
                        <ul className="mt-1 space-y-1">
                          {((t.meta as { turns: { role: string; text: string }[] }).turns).map((x, i) => (
                            <li key={i}>
                              <span className="font-medium">{x.role === "agent" ? "Agent" : "Appelant"} :</span> {x.text}
                            </li>
                          ))}
                        </ul>
                      </details>
                    )}
                  </div>
                ))}
              </div>
              {can(ctx, "inbox.write") && current.message.fromAddr && (
                <ActionForm action={replyInboxAction} submit={current.message.channel === "call" ? "Répondre par SMS" : "Envoyer la réponse"} className="mt-4">
                  <input type="hidden" name="id" value={current.message.id} />
                  <TextArea label="Réponse" name="text" required maxLength={10000} rows={4} />
                </ActionForm>
              )}
            </Card>
          )}
        </div>
      </div>
    </>
  );
}
