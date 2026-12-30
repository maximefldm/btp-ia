"use client";
import { useCallback, useEffect, useState } from "react";
import { bytesFr } from "@/lib/format";
import { docsRule, prepare, PREPARE_EVENT, setDocsRule, type DocsRule, type Progress } from "@/lib/offline/prepare";
import { changePin, kvGet, Locked, QUEUE_EVENT, queueCount } from "@/lib/offline/store";
import { vault } from "@/lib/offline/vault";
import { Button, Card } from "./ui";

interface State { pages: number; files: number; used: number; waiting: number; pin: boolean; at: string | null; rule: DocsRule }
const count = async (name: RegExp) => {
  let n = 0;
  for (const k of (await caches.keys()).filter((k) => name.test(k))) n += (await (await caches.open(k)).keys()).length;
  return n;
};
const RULES: [DocsRule, string][] = [["wifi", "En Wi-Fi seulement"], ["all", "Avec toutes les connexions"], ["none", "Jamais"]];
const WHY = { busy: "Une préparation est déjà en cours.", network: "Réseau trop faible. La suite reprendra seule.", session: "Session expirée : reconnectez-vous.", unsupported: "Ce navigateur ne permet pas le mode hors ligne. Utilisez l'application, ou Chrome, Edge ou Safari." };

/** Réglages du mode hors ligne sur l'appareil en main : ce qui est gardé, le code, l'effacement. */
export function DevicePanel({ owner }: { owner: string }) {
  const [s, setS] = useState<State | null>(null);
  const [step, setStep] = useState<Progress | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ text: string; error?: boolean } | null>(null);
  const [sure, setSure] = useState(false);

  const look = useCallback(async () => {
    if (!("caches" in window)) return setMsg({ text: WHY.unsupported, error: true });
    const [pages, files, est, waiting, rec, last] = await Promise.all([count(/^btp-pages/), count(/^btp-files/), navigator.storage?.estimate?.(), queueCount(owner), vault.get(owner), kvGet<{ at: string }>("prepared-at")]);
    setS({ pages, files, used: est?.usage ?? 0, waiting, pin: !!rec?.pin, at: last?.at ?? null, rule: docsRule() });
  }, [owner]);
  useEffect(() => {
    const go = () => void look().catch(() => {});
    const t = setTimeout(go, 300); // la clé de l'appareil est préparée au même moment
    window.addEventListener(QUEUE_EVENT, go);
    window.addEventListener(PREPARE_EVENT, go);
    return () => {
      clearTimeout(t);
      window.removeEventListener(QUEUE_EVENT, go);
      window.removeEventListener(PREPARE_EVENT, go);
    };
  }, [look]);

  async function everything() {
    setBusy(true);
    setMsg(null);
    void navigator.storage?.persist?.().catch(() => {});
    const r = await prepare(owner, { all: true, onProgress: setStep }).catch(() => ({ ok: false as const, reason: "network" as const }));
    setStep(null);
    setBusy(false);
    setMsg(r.ok ? { text: "Cet appareil est prêt. Vous pouvez travailler sans réseau." } : { text: WHY[r.reason], error: true });
    await look();
  }
  async function pin(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = e.currentTarget, fd = new FormData(f), code = String(fd.get("code") ?? "");
    if (!/^\d{6}$/.test(code)) return setMsg({ text: "Le code doit avoir 6 chiffres.", error: true });
    if (/^(\d)\1{5}$|^(012345|123456|234567|345678|456789|654321)$/.test(code)) return setMsg({ text: "Ce code est trop facile à deviner.", error: true });
    if (code !== fd.get("again")) return setMsg({ text: "Les deux codes sont différents.", error: true });
    f.reset();
    await apply(code, "Code enregistré. Il sera demandé après 5 minutes sans toucher à l'application.");
  }
  async function apply(code: string | null, done: string) {
    setBusy(true);
    try {
      await changePin(owner, code);
      window.dispatchEvent(new Event("btp:lock"));
      setMsg({ text: done });
      void prepare(owner).catch(() => {}); // pages et documents repris avec la nouvelle clé
    } catch (e) {
      setMsg({ text: e instanceof Locked ? "Déverrouillez d'abord l'appareil." : "Le code n'a pas pu être changé.", error: true });
    }
    setBusy(false);
    await look();
  }

  const box = "w-full rounded-lg border border-line-2 bg-paper px-3 py-2 text-center text-lg tracking-[0.4em]";
  return (
    <>
      <Card title="Travailler sans réseau">
        <dl className="grid grid-cols-3 gap-2 text-center">
          {[["Pages", s?.pages], ["Photos et plans", s?.files], ["Place prise", s ? bytesFr(s.used) : undefined]].map(([k, v]) => <div key={k} className="rounded-lg bg-soft px-2 py-3"><dt className="text-xs text-muted">{k}</dt><dd className="mt-0.5 text-lg font-semibold tabular-nums">{v ?? "…"}</dd></div>)}
        </dl>
        <p className="mt-3 text-sm text-muted">{s?.at ? `Mis à jour le ${new Date(s.at).toLocaleString("fr-FR", { day: "numeric", month: "long", hour: "2-digit", minute: "2-digit" })}. ` : ""}Tout se prépare seul quand vous avez du réseau.{s?.waiting ? ` ${s.waiting} saisie${s.waiting > 1 ? "s" : ""} en attente d'envoi.` : ""}</p>
        <Button type="button" variant="primary" disabled={busy} onClick={() => void everything()} className="mt-3 w-full">{step ? `${step.what === "pages" ? "Pages" : "Documents"} : ${step.done} sur ${step.total}` : "Tout préparer maintenant"}</Button>
        {step && <progress value={step.done} max={step.total || 1} aria-label="Préparation" className="mt-2 h-1.5 w-full accent-accent" />}
        <label className="mt-4 block text-sm"><span className="mb-1 block text-xs font-medium text-ink-2">Garder d&apos;avance les plans et documents</span>
          <select value={s?.rule ?? "wifi"} onChange={(e) => { setDocsRule(e.target.value as DocsRule); void look(); }} className="w-full rounded-lg border border-line-2 bg-paper px-3 py-2 text-sm">{RULES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
        </label>
        {msg && <p role={msg.error ? "alert" : "status"} className={`mt-3 text-sm ${msg.error ? "text-danger" : "text-ok"}`}>{msg.text}</p>}
      </Card>
      <Card title="Code de l'appareil">
        <p className="mb-3 text-sm text-muted">{s?.pin ? "Un code protège ce qui est gardé ici." : "Tout ce qui est gardé ici est chiffré. Un code en plus empêche de le lire si votre téléphone est pris déverrouillé."} Après 10 codes faux, tout s&apos;efface.</p>
        <form onSubmit={pin} className="space-y-3">
          <div className="grid grid-cols-2 gap-2">
            {[["code", s?.pin ? "Nouveau code" : "Code à 6 chiffres"], ["again", "Encore une fois"]].map(([n, l]) => <label key={n} className="block"><span className="mb-1 block text-xs font-medium text-ink-2">{l}</span><input name={n} type="password" inputMode="numeric" maxLength={6} required autoComplete="off" className={box} /></label>)}
          </div>
          <div className="flex flex-wrap gap-2">
            <Button type="submit" disabled={busy}>{s?.pin ? "Changer le code" : "Activer le code"}</Button>
            {s?.pin && <Button type="button" variant="ghost" disabled={busy} onClick={() => void apply(null, "Code retiré.")}>Retirer</Button>}
            {s?.pin && <Button type="button" variant="ghost" onClick={() => void vault.lock(owner).then(() => window.dispatchEvent(new Event("btp:lock")))}>Verrouiller maintenant</Button>}
          </div>
        </form>
      </Card>
      <Card title="Effacer ce qui est gardé ici">
        <p className="mb-3 text-sm text-muted">Pages, photos et plans disparaissent de cet appareil, pas de l&apos;entreprise. Les saisies en attente restent et partiront.</p>
        <Button type="button" variant="danger" disabled={busy} onClick={async () => { if (!sure) return setSure(true); await vault.forget(); setSure(false); setMsg({ text: "Effacé. L'appareil se préparera de nouveau pendant votre prochaine utilisation." }); await look(); }}>{sure ? "Confirmer l'effacement" : "Effacer"}</Button>
      </Card>
    </>
  );
}

/** Adresse des notifications de cet appareil : il ne doit pas s'effacer lui-même en déconnectant les autres. */
export function PushEndpoint() {
  const [v, setV] = useState("");
  useEffect(() => void navigator.serviceWorker?.getRegistration().then((r) => r?.pushManager?.getSubscription()).then((s) => setV(s?.endpoint ?? "")).catch(() => {}), []);
  return <input type="hidden" name="endpoint" value={v} />;
}
