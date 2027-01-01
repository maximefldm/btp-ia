"use client";
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Lock } from "lucide-react";
import { logoutAction } from "@/app/_actions/auth";
import { QUEUE_EVENT } from "@/lib/offline/store";
import { vault } from "@/lib/offline/vault";
import { Button } from "./ui";

/** Écran de verrouillage de l'appareil : posé par-dessus la page quand un code est choisi et que 5 minutes ont passé sans y toucher. */
export function DeviceLock({ owner }: { owner: string }) {
  const [locked, setLocked] = useState(false);
  const pinned = useRef(false);
  useEffect(() => {
    let last = 0;
    const check = async () => {
      const rec = await vault.get(owner).catch(() => undefined);
      pinned.current = !!rec?.pin;
      setLocked(vault.locked(rec));
    };
    const touch = () => {
      if (!pinned.current || Date.now() - last < 20_000) return;
      last = Date.now();
      // Un appui ne prolonge pas une session déjà expirée : c'est la vérification qui décide.
      void vault.get(owner).then((r) => (vault.locked(r) ? setLocked(true) : vault.touch(owner))).catch(() => {});
    };
    void check();
    const t = setInterval(check, 15_000);
    const back = () => document.visibilityState === "visible" && void check();
    document.addEventListener("visibilitychange", back);
    document.addEventListener("pointerdown", touch, true);
    document.addEventListener("keydown", touch, true);
    window.addEventListener("btp:lock", check);
    return () => {
      clearInterval(t);
      document.removeEventListener("visibilitychange", back);
      document.removeEventListener("pointerdown", touch, true);
      document.removeEventListener("keydown", touch, true);
      window.removeEventListener("btp:lock", check);
    };
  }, [owner]);
  if (!locked) return null;
  return createPortal(<Screen owner={owner} onOpen={() => { setLocked(false); window.dispatchEvent(new Event(QUEUE_EVENT)); }} />, document.body);
}

function Screen({ owner, onOpen }: { owner: string; onOpen: () => void }) {
  const box = useRef<HTMLDivElement>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [forgot, setForgot] = useState(false);
  // Le reste de la page n'est ni lisible par un lecteur d'écran, ni atteignable au clavier.
  useEffect(() => {
    const others = [...document.body.children].filter((e): e is HTMLElement => e instanceof HTMLElement && e !== box.current && !e.inert);
    others.forEach((e) => (e.inert = true));
    return () => others.forEach((e) => (e.inert = false));
  }, []);
  const leave = async () => {
    await vault.wipe(owner);
    if (navigator.onLine) await logoutAction();
    else window.location.reload();
  };
  return (
    <div ref={box} role="dialog" aria-modal="true" aria-labelledby="verrou" className="fixed inset-0 z-[200] flex items-center justify-center overflow-y-auto bg-canvas p-6">
      <form
        className="w-full max-w-xs space-y-4 text-center"
        onSubmit={async (e) => {
          e.preventDefault();
          const f = e.currentTarget, code = String(new FormData(f).get("code") ?? "");
          setBusy(true);
          const r = await vault.unlock(owner, code);
          setBusy(false);
          f.reset();
          if (r.ok) return onOpen();
          if (r.wiped) return void leave();
          setError(r.wait ? `Trop d'essais. Réessayez dans ${r.wait} secondes.` : `Code incorrect. Encore ${r.left} essai${r.left > 1 ? "s" : ""} avant l'effacement des données gardées ici.`);
        }}
      >
        <Lock size={30} className="mx-auto text-accent" aria-hidden />
        <h1 id="verrou" className="text-xl font-semibold">Appareil verrouillé</h1>
        <label className="block text-sm"><span className="mb-2 block text-muted">Votre code à 6 chiffres</span>
          <input name="code" type="password" inputMode="numeric" pattern="\d{6}" maxLength={6} required autoFocus autoComplete="off" className="w-full rounded-xl border border-line-2 bg-paper px-3 py-3 text-center text-2xl tracking-[0.5em]" />
        </label>
        {error && <p role="alert" className="text-sm text-danger">{error}</p>}
        <Button type="submit" variant="primary" disabled={busy} className="w-full py-3">{busy ? "Un instant…" : "Ouvrir"}</Button>
        {forgot ? (
          <div className="space-y-2 rounded-xl border border-danger-line bg-danger-soft p-3 text-left text-sm">
            <p>Tout ce qui est gardé sur cet appareil est effacé, y compris les saisies pas encore envoyées. Vous vous reconnecterez avec votre mot de passe.</p>
            <Button type="button" variant="danger" onClick={() => void leave()}>Effacer et me reconnecter</Button>
          </div>
        ) : <button type="button" onClick={() => setForgot(true)} className="text-sm text-accent">Code oublié</button>}
      </form>
    </div>
  );
}
