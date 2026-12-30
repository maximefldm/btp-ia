"use client";
/* eslint-disable @next/next/no-img-element -- QR code fourni par le serveur, en données. */
import { startTransition, useActionState, useState } from "react";
import { Check, Copy, Mail, MessageCircle, Smartphone, UserPlus } from "lucide-react";
import { inviteTeamAction, type InviteState } from "@/app/_actions/team";
import { CONTRACT } from "@/lib/format";
import { fresh } from "@/lib/fresh";
import { Modal } from "./modal";
import { Field, Select } from "./ui";

const ROLES = [["worker", "Ouvrier"], ["site_manager", "Chef de chantier"], ["office", "Bureau"], ["subcontractor", "Sous-traitant"]].map(([value, label]) => ({ value, label }));
const invite = fresh<InviteState>(inviteTeamAction);
const tile = "press flex min-h-12 items-center justify-center gap-2 rounded-lg border border-line-2 px-3 text-sm font-medium hover:bg-soft";

/** Faire entrer quelqu'un dans l'app : une fiche, puis un lien, un code et un QR à lui remettre. `worker` : la fiche existe déjà. */
export function InviteTeam({ worker, className }: { worker?: { id: string; name: string; phone: string | null; email: string | null; subcontractor: boolean }; className?: string }) {
  const [round, setRound] = useState(0);
  return (
    <Modal label={<><UserPlus size={16} aria-hidden />{worker ? "Inviter dans l'app" : "Inviter quelqu'un"}</>} title={worker ? `Inviter ${worker.name}` : "Inviter quelqu'un"} className={className ?? "press inline-flex items-center justify-center gap-1.5 rounded-lg bg-brand px-3.5 py-2 text-sm font-medium text-white"}>
      <Guide key={round} worker={worker} again={() => setRound(round + 1)} />
    </Modal>
  );
}

function Guide({ worker, again }: { worker?: Parameters<typeof InviteTeam>[0]["worker"]; again: () => void }) {
  const [state, act, busy] = useActionState(invite, null);
  const [role, setRole] = useState(worker?.subcontractor ? "subcontractor" : "worker");
  if (state?.done) return <Ready {...state.done} again={worker ? undefined : again} />;
  return (
    <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); const fd = new FormData(e.currentTarget); startTransition(() => act(fd)); }}>
      {worker ? <input type="hidden" name="workerId" value={worker.id} /> : (
        <div className="grid grid-cols-2 gap-2"><Field label="Prénom" name="firstName" required maxLength={100} /><Field label="Nom" name="lastName" maxLength={100} /></div>
      )}
      <Select label="Son rôle dans l'app" name="role" value={role} onChange={(e) => setRole(e.target.value)} options={ROLES} />
      {!worker && role !== "subcontractor" && <Select label="Contrat" name="contract" options={Object.entries(CONTRACT).map(([value, label]) => ({ value, label }))} />}
      {!worker && <Field label="Téléphone (facultatif)" name="phone" type="tel" hint="Pour lui envoyer le lien par SMS ou WhatsApp" maxLength={40} />}
      {state?.error && <p role="alert" className="text-sm text-danger">{state.error}</p>}
      <button disabled={busy} className="press w-full rounded-lg bg-brand px-4 py-3 text-sm font-semibold text-white disabled:opacity-50">{busy ? "Un instant…" : "Préparer l'invitation"}</button>
    </form>
  );
}

function Ready({ name, company, code, link, qr, phone, email, again }: NonNullable<NonNullable<InviteState>["done"]> & { again?: () => void }) {
  const [copied, setCopied] = useState(false);
  const text = `Bonjour ${name}, rejoignez ${company} sur BTP IA : ${link}`;
  // WhatsApp veut le numéro au format international, sans « + ».
  const wa = (phone ?? "").replace(/[^\d+]/g, "").replace(/^0(?=\d{9}$)/, "33").replace(/^\+|^00/, "");
  return (
    <div>
      <div className="flex flex-wrap items-center gap-4">
        <img src={qr} alt="QR code de l'invitation" width={148} height={148} className="rounded-xl bg-white p-1" />
        <div className="min-w-0 flex-1">
          <p className="text-sm">{name} scanne ce QR code avec son téléphone, ou tape ce code à l&apos;ouverture de BTP IA :</p>
          <p className="mt-2 text-2xl font-bold tracking-[0.12em] tabular-nums">{code.slice(0, 5)}-{code.slice(5)}</p>
        </div>
      </div>
      <div className="mt-4 grid grid-cols-2 gap-2">
        <a className={tile} href={`sms:${phone ?? ""}?&body=${encodeURIComponent(text)}`}><Smartphone size={17} aria-hidden />SMS</a>
        <a className={tile} href={`https://wa.me/${wa}?text=${encodeURIComponent(text)}`} target="_blank" rel="noreferrer"><MessageCircle size={17} aria-hidden />WhatsApp</a>
        <a className={tile} href={`mailto:${email ?? ""}?subject=${encodeURIComponent(`Rejoindre ${company} sur BTP IA`)}&body=${encodeURIComponent(text)}`}><Mail size={17} aria-hidden />Email</a>
        <button type="button" className={tile} onClick={() => void navigator.clipboard.writeText(link).then(() => setCopied(true))}>{copied ? <Check size={17} aria-hidden /> : <Copy size={17} aria-hidden />}{copied ? "Lien copié" : "Copier le lien"}</button>
      </div>
      <p className="mt-3 text-[13px] text-ink-2">Valable 7 jours, pour une seule personne. Donnez-le seulement à {name}.</p>
      {again && <button type="button" onClick={again} className="press mt-3 text-sm font-medium text-accent">Inviter une autre personne</button>}
    </div>
  );
}
