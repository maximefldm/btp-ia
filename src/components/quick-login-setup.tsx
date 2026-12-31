"use client";
import { useEffect, useState } from "react";
import { ScanFace } from "lucide-react";
import { quickAdd, quickLabel, quickReady } from "@/lib/passkey";

/** Paramètres, Sécurité : activer Face ID ou l'empreinte sur l'appareil tenu en main. */
export function QuickLoginSetup() {
  const [label, setLabel] = useState<string | null | false>(null);
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [said, setSaid] = useState<{ ok: boolean; text: string } | null>(null);
  useEffect(() => {
    let on = true;
    void quickReady().then((r) => { if (on) setLabel(r ? quickLabel() : false); });
    return () => { on = false; };
  }, []);
  if (label === null) return null;
  if (!label) return <p className="text-sm text-muted">Cet appareil ne sait pas le faire, ou son verrouillage n&apos;est pas activé.</p>;
  return (
    <form
      className="space-y-2"
      onSubmit={async (e) => {
        e.preventDefault();
        setBusy(true);
        setSaid(null);
        const err = await quickAdd(password).catch(() => "Ça n'a pas marché. Réessayez.");
        setBusy(false);
        setSaid(err ? { ok: false, text: err } : { ok: true, text: "C'est activé sur cet appareil." });
        if (!err) setPassword("");
      }}
    >
      <label className="block text-sm"><span className="mb-1 block text-muted">Votre mot de passe, pour confirmer</span>
        <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" required className="w-full rounded-lg border border-line bg-paper px-3 py-2" />
      </label>
      <button disabled={busy} className="press inline-flex items-center gap-2 rounded-lg px-3.5 py-2 text-sm font-medium brand-fill disabled:opacity-50"><ScanFace size={18} aria-hidden />{busy ? "Un instant…" : `Activer ${label}`}</button>
      {said && <p role="status" className={said.ok ? "text-sm text-ok" : "text-sm text-danger"}>{said.text}</p>}
    </form>
  );
}
