"use client";
import { useEffect, useState } from "react";
import { isIosApp, isNative, nativePushBuilt } from "@/lib/native";
import { disableNativePush, enableNativePush, nativePushOn } from "./native-shell";

const b64ToBytes = (b64: string) => {
  const s = atob((b64 + "=".repeat((4 - (b64.length % 4)) % 4)).replace(/-/g, "+").replace(/_/g, "/"));
  return Uint8Array.from(s, (c) => c.charCodeAt(0));
};

type State = "loading" | "unsupported" | "denied" | "off" | "on";

/** Active ou coupe les notifications push sur l'appareil courant. */
export function PushToggle({ publicKey, native }: { publicKey: string | null; native: { ios: boolean; android: boolean } }) {
  const [state, setState] = useState<State>("loading");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [app, setApp] = useState(false);

  useEffect(() => {
    let alive = true;
    (async () => {
      if (isNative()) {
        const ready = nativePushBuilt() && (isIosApp() ? native.ios : native.android);
        const now = ready ? await nativePushOn() : "unsupported";
        if (!alive) return;
        setApp(true);
        setState(now);
        return;
      }
      const supported = "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
      let next: State = "unsupported";
      if (supported) {
        const reg = await navigator.serviceWorker.getRegistration();
        const sub = await reg?.pushManager.getSubscription();
        next = Notification.permission === "denied" ? "denied" : sub ? "on" : "off";
      }
      if (alive) setState(next);
    })();
    return () => {
      alive = false;
    };
  }, [native.ios, native.android]);

  if (!publicKey && !app) return <p className="text-sm text-muted">Les notifications push ne sont pas encore configurées sur ce serveur.</p>;

  async function enable() {
    setBusy(true);
    setError(null);
    try {
      if (app) return setState(await enableNativePush());
      if ((await Notification.requestPermission()) !== "granted") {
        setState("denied");
        return;
      }
      const reg = (await navigator.serviceWorker.getRegistration()) ?? (await navigator.serviceWorker.register("/sw.js"));
      await navigator.serviceWorker.ready;
      const sub = (await reg.pushManager.getSubscription()) ?? (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64ToBytes(publicKey!) }));
      const res = await fetch("/api/push", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(sub.toJSON()) });
      if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error ?? "Erreur");
      setState("on");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Activation impossible");
    } finally {
      setBusy(false);
    }
  }

  async function disable() {
    setBusy(true);
    setError(null);
    try {
      if (app) {
        await disableNativePush();
        return setState("off");
      }
      const sub = await (await navigator.serviceWorker.getRegistration())?.pushManager.getSubscription();
      if (sub) {
        await fetch("/api/push", { method: "DELETE", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ endpoint: sub.endpoint }) });
        await sub.unsubscribe();
      }
      setState("off");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-2 text-sm">
      {state === "loading" && <p className="text-muted">…</p>}
      {state === "unsupported" && <p className="text-muted">{app ? "Vos alertes s'affichent dans l'application, à la page Notifications." : "Ce navigateur ne prend pas en charge les notifications push. Sur iPhone, ajoutez d'abord BTP IA à l'écran d'accueil."}</p>}
      {state === "denied" && <p className="text-muted">{app ? "Les notifications de BTP IA sont coupées dans les réglages du téléphone." : "Les notifications sont bloquées pour ce site dans les réglages du navigateur."}</p>}
      {state === "off" && (
        <>
          <p className="text-muted">Recevez les alertes sur ce téléphone ou cet ordinateur, même application fermée.</p>
          <button type="button" onClick={enable} disabled={busy} className="press rounded-lg bg-brand px-3.5 py-2 font-medium text-white disabled:opacity-50">{busy ? "…" : "Activer sur cet appareil"}</button>
        </>
      )}
      {state === "on" && (
        <>
          <p>Activées sur cet appareil.</p>
          <button type="button" onClick={disable} disabled={busy} className="press rounded-lg border border-line px-3.5 py-2 disabled:opacity-50">{busy ? "…" : "Désactiver sur cet appareil"}</button>
        </>
      )}
      {error && <p role="alert" className="text-danger">{error}</p>}
    </div>
  );
}
