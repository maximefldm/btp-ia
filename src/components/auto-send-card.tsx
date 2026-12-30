import { BadgeCheck, CalendarClock, MessageSquareText, Send, Settings2, ShoppingCart, Truck } from "lucide-react";
import { AddPanel } from "@/components/add-panel";
import { ActionForm } from "@/components/action-form";
import { Check } from "@/components/check";
import Link from "@/components/link";
import { Badge, Card, Field, IconTile, Select } from "@/components/ui";
import { AUTO_SEND_LABEL, WEEKDAYS, type AutoSend } from "@/lib/auto-send";
import { dateTimeFr, type Tone } from "@/lib/format";
import { saveAutoSendAction } from "@/app/_actions/automations";

type Sent = { id: string; kind: string; channel: string; recipient: string; subject: string; body: string; status: string; error: string | null; createdAt: Date };

function Row({ name, icon, title, on, text, children }: { name: string; icon: React.ReactNode; title: string; on: boolean; text: string; children?: React.ReactNode }) {
  return (
    <li className="flex items-start gap-3 py-3.5 first:pt-0">
      <IconTile>{icon}</IconTile>
      <div className="min-w-0 flex-1">
        <label className="flex cursor-pointer items-center justify-between gap-3">
          <span className="text-sm font-semibold">{title}</span>
          <input type="checkbox" name={name} defaultChecked={on} className="h-5 w-5 shrink-0 accent-[var(--color-brand)]" />
        </label>
        <p className="mt-0.5 pr-8 text-[13px] text-ink-2">{text}</p>
        {children && <div className="mt-2.5 max-w-md">{children}</div>}
      </div>
    </li>
  );
}

const stateOf = (m: Sent): { label: string; tone: Tone } =>
  m.status === "sent" ? { label: "Envoyé", tone: "green" } : m.status === "failed" ? { label: "Non parti", tone: "red" } : Date.now() - m.createdAt.getTime() > 15 * 60_000 ? { label: "À vérifier", tone: "amber" } : { label: "En cours", tone: "blue" };

/** Tout ce que l'application peut envoyer sans demander, au même endroit. Chaque ligne s'éteint d'une case. */
export function AutoSendCard({ settings: s, mail, sms, orderReady, messages }: { settings: AutoSend; mail: boolean; sms: boolean; orderReady: boolean; messages: Sent[] }) {
  return (
    <Card title="Ce qui part tout seul" icon={<Send size={17} />} className="mb-4">
      {!mail && <p className="mb-4 rounded-lg bg-warn-soft px-3 py-2 text-sm text-warn">Rien ne partira tant que votre boîte mail n&apos;est pas reliée. <Link href="/settings/connections" className="underline">La relier</Link></p>}
      <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
        {([["order", ShoppingCart, "Commander au fournisseur", s.order.on], ["weekly", MessageSquareText, "Nouvelles au client", s.weekly.on], ["appointment", CalendarClock, "Rappel des rendez-vous", s.appointment.on], ["supplier", Truck, "Relance fournisseur", s.supplier.on], ["documents", BadgeCheck, "Attestations", s.documents.on]] as const).map(([k, Icon, label, on]) => (
          <li key={k} className={`flex flex-col gap-3 rounded-2xl border p-4 ${on ? "border-ok-line bg-ok-soft" : "border-line bg-soft"}`}>
            <span className="flex items-center justify-between"><Icon size={22} aria-hidden /><span className={`text-sm font-semibold ${on ? "text-ok" : "text-ink-2"}`}>{on ? "Activé" : "Éteint"}</span></span>
            <span className="text-[15px] font-semibold leading-snug">{label}</span>
          </li>
        ))}
      </ul>
      <div className="mt-4"><AddPanel label="Choisir ce qui part tout seul" icon={<Settings2 size={17} aria-hidden />} variant="secondary">
      <ActionForm action={saveAutoSendAction}>
        <ul className="divide-y divide-line">
          <Row name="order" icon={<ShoppingCart size={17} />} title="Commander au fournisseur" on={s.order.on} text="Quand un article passe sous son minimum. Au-dessus du plafond, la commande attend votre accord.">
            <div className="grid grid-cols-2 gap-2">
              <Field label="Par commande (€ HT)" name="orderCap" inputMode="decimal" required defaultValue={s.order.capCents / 100} />
              <Field label="Par mois (€ HT)" name="orderMonth" inputMode="decimal" required defaultValue={s.order.monthCents / 100} />
            </div>
            {s.order.on && !orderReady && <p className="mt-2 text-[13px] text-warn">Votre automatisation « Stock bas » est arrêtée ou a été modifiée : aucune commande ne partira seule.</p>}
          </Row>
          <Row name="weekly" icon={<MessageSquareText size={17} />} title="Donner des nouvelles au client" on={s.weekly.on} text="Un point par semaine et par chantier en cours, avec le rapport en PDF. Rien ne part si rien n'a avancé.">
            <div className="grid grid-cols-2 gap-2">
              <Select key={s.weekly.day} label="Jour" name="weeklyDay" defaultValue={String(s.weekly.day)} options={WEEKDAYS.map((d, i) => ({ value: String(i + 1), label: d[0].toUpperCase() + d.slice(1) }))} />
              <Select key={`h${s.weekly.hour}`} label="À partir de" name="weeklyHour" defaultValue={String(s.weekly.hour)} options={Array.from({ length: 12 }, (_, i) => ({ value: String(i + 8), label: `${i + 8} h` }))} />
            </div>
          </Row>
          <Row name="appointment" icon={<CalendarClock size={17} />} title="Rappeler les rendez-vous au client" on={s.appointment.on} text="Pour les rendez-vous où vous cochez « Prévenir le client ».">
            <Select key={s.appointment.hours} label="Combien de temps avant" name="appointmentHours" defaultValue={String(s.appointment.hours)} options={[{ value: "24", label: "La veille (24 h)" }, { value: "48", label: "Deux jours avant (48 h)" }]} />
            <div className="mt-2">
              {sms ? <Check name="appointmentSms" label="Aussi par SMS, si le client a donné son accord" defaultChecked={s.appointment.sms} /> : <p className="text-[13px] text-muted">Par email. Le SMS sera proposé quand votre numéro sera relié.</p>}
            </div>
          </Row>
          <Row name="supplier" icon={<Truck size={17} />} title="Relancer un fournisseur en retard" on={s.supplier.on} text="Le lendemain de la date prévue, puis trois jours après. Ensuite, c'est à vous d'appeler." />
          <Row name="documents" icon={<BadgeCheck size={17} />} title="Réclamer les attestations des sous-traitants" on={s.documents.on} text="30 jours avant la fin, puis une fois si le document a expiré. L'alerte vous arrive dans tous les cas." />
        </ul>
      </ActionForm>
      </AddPanel></div>
      {messages.length > 0 && (
        <details className="mt-4 border-t border-line pt-3">
          <summary className="cursor-pointer text-sm font-medium text-accent">Derniers envois ({messages.length})</summary>
          <ul className="mt-2 divide-y divide-line">
            {messages.map((m) => (
              <li key={m.id} className="py-2.5 text-sm">
                <div className="flex flex-wrap items-center gap-2">
                  <Badge tone={stateOf(m).tone}>{stateOf(m).label}</Badge>
                  <span className="min-w-0 flex-1 basis-52 break-words font-semibold">{m.subject}</span>
                  <span className="text-xs text-muted">{dateTimeFr(m.createdAt)}</span>
                </div>
                <p className="mt-1 break-words text-[13px] text-ink-2">{AUTO_SEND_LABEL[m.kind as keyof typeof AUTO_SEND_LABEL] ?? m.kind} · {m.channel === "sms" ? "SMS" : "email"} à {m.recipient}</p>
                {m.error && <p className="text-[13px] text-danger">{m.error}</p>}
                <details className="mt-1 text-[13px]">
                  <summary className="cursor-pointer text-accent">Lire le message</summary>
                  <p className="mt-1 whitespace-pre-wrap break-words rounded-lg bg-soft p-3">{m.body}</p>
                </details>
              </li>
            ))}
          </ul>
        </details>
      )}
    </Card>
  );
}
