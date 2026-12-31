import Link from "@/components/link";
import { BellRing, FileText, History, PhoneIncoming, PhoneMissed, PhoneOutgoing, UsersRound } from "lucide-react";
import { requireCtx } from "@/server/auth/session";
import { callHistory, canCall, listCallable } from "@/server/services/calls";
import { ROLE_LABELS } from "@/server/permissions/catalog";
import { nativePushReady, vapidPublicKey } from "@/server/services/push";
import { CallButtons } from "@/components/call-center";
import { PushToggle } from "@/components/push-toggle";
import { RingSetup } from "@/components/ring-setup";
import { Avatar, Card, Empty, PageHeader } from "@/components/ui";
import { callLength } from "@/lib/calls";
import { dateTimeFr } from "@/lib/format";

export const metadata = { title: "Appels" };

type Row = Awaited<ReturnType<typeof callHistory>>[number];
const outcome = (c: Row) =>
  c.status === "ended" ? (c.seconds ? callLength(c.seconds) : "Terminé") : c.status === "declined" ? (c.outgoing ? "Refusé" : "Vous avez refusé") : c.status === "busy" ? (c.outgoing ? "Déjà en appel" : "Manqué, vous étiez en appel") : c.outgoing ? "Pas de réponse" : "Manqué";

export default async function CallsPage() {
  const ctx = await requireCtx();
  if (!canCall(ctx)) return <PageHeader title="Appels" subtitle="Vous n'avez pas accès aux appels." />;
  const [people, history] = await Promise.all([listCallable(ctx), callHistory(ctx)]);
  const reachable = new Set(people.map((p) => p.membershipId));
  return (
    <>
      <PageHeader title="Appels" subtitle="Appelez vos collègues par internet, en voix ou en vidéo. Le son n'est jamais gardé." />
      <div className="grid gap-4 lg:grid-cols-2">
        <Card title="Mes collègues" icon={<UsersRound size={17} />} count={people.length}>
          {people.length ? (
            <ul className="divide-y divide-line">
              {people.map((p) => (
                <li key={p.membershipId} className="flex items-center gap-3 py-2.5">
                  <Avatar name={p.name} />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-semibold">{p.name}</span>
                    <span className="block truncate text-[13px] text-ink-2">{p.job || ROLE_LABELS[p.role as keyof typeof ROLE_LABELS]}</span>
                  </span>
                  <CallButtons to={p.membershipId} name={p.name} />
                </li>
              ))}
            </ul>
          ) : (
            <Empty>Personne à appeler pour l&apos;instant. Seuls les collègues qui ont un compte BTP IA apparaissent ici.</Empty>
          )}
        </Card>
        <div className="space-y-4">
          <Card title="Appels récents" icon={<History size={17} />}>
            {history.length ? (
              <ul className="divide-y divide-line">
                {history.map((c) => {
                  const lost = !c.outgoing && (c.status === "missed" || c.status === "busy");
                  const Icon = lost ? PhoneMissed : c.outgoing ? PhoneOutgoing : PhoneIncoming;
                  return (
                    <li key={c.id} className="flex items-center gap-3 py-2.5">
                      <Icon size={18} className={lost ? "text-danger" : "text-muted"} aria-label={lost ? "Appel manqué" : c.outgoing ? "Appel passé" : "Appel reçu"} />
                      <span className="min-w-0 flex-1">
                        <span className={`block truncate text-sm font-semibold ${lost ? "text-danger" : ""}`}>{c.name}</span>
                        <span className="block text-[13px] text-ink-2">{dateTimeFr(c.at)} · {outcome(c)}</span>
                        {c.written && <Link href={`/messages/appels/${c.id}`} className="inline-flex min-h-9 items-center gap-1.5 text-sm font-medium text-accent hover:underline"><FileText size={15} aria-hidden />Brief et texte</Link>}
                      </span>
                      {reachable.has(c.membershipId) && <CallButtons to={c.membershipId} name={c.name} compact />}
                    </li>
                  );
                })}
              </ul>
            ) : (
              <Empty>Aucun appel pour l&apos;instant.</Empty>
            )}
          </Card>
          <Card title="Être prévenu quand l'application est fermée" icon={<BellRing size={17} />}>
            <RingSetup />
            <PushToggle publicKey={vapidPublicKey()} native={nativePushReady()} />
            <p className="mt-2 text-[13px] text-ink-2">À activer une fois sur chaque téléphone. Vos <Link href="/settings/notifications" className="text-accent hover:underline">heures calmes</Link> sont respectées : l&apos;appel reste alors dans vos appels manqués.</p>
          </Card>
        </div>
      </div>
    </>
  );
}
