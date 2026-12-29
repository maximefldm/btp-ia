"use client";
import { useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import { isNative, nativePushBuilt, openNativeFile } from "@/lib/native";

const PUSH_ON = "btp-push";
/** Adresses de connexion à un autre service : ce ne sont pas des fichiers. */
const NOT_A_FILE = /^\/api\/integrations\//;

/** Lien qu'une page web ouvrirait dans un nouvel onglet ou téléchargerait : l'application n'a ni l'un ni l'autre. */
function intercept(a: HTMLAnchorElement): (() => Promise<void>) | null {
  const raw = a.getAttribute("href");
  if (!raw) return null;
  if (/^(blob|data):/.test(raw)) {
    // Quick Look reconnaît un modèle 3D à son extension.
    const ar = a.rel === "ar";
    return () => openNativeFile(ar ? raw.split("#")[0] : raw, ar ? "maquette.usdz" : a.download || null);
  }
  const url = new URL(a.href, location.href);
  if (url.origin !== location.origin) return null; // site extérieur : ouvert par le téléphone
  if (url.pathname.startsWith("/api/") && !NOT_A_FILE.test(url.pathname)) return () => openNativeFile(url.href, a.download || null);
  if (a.target === "_blank") return async () => location.assign(url.href);
  return null;
}

/** Branche la page sur le téléphone : fichiers, notifications. Rien ne se passe dans un navigateur. */
export function NativeShell() {
  const [note, setNote] = useState<string | null>(null);
  const path = usePathname();

  useEffect(() => {
    if (!isNative()) return;
    let busy = false;
    const open = async (job: () => Promise<void>) => {
      if (busy) return;
      busy = true;
      const wait = setTimeout(() => setNote("Ouverture du fichier…"), 400);
      let problem: string | null = null;
      try {
        await job();
      } catch (e) {
        problem = !navigator.onLine ? "Pas de réseau : ce fichier n'est pas sur le téléphone." : e instanceof Error && e.message ? e.message : "Ouverture impossible.";
      }
      clearTimeout(wait);
      setNote(problem);
      busy = false;
    };
    const onClick = (e: MouseEvent) => {
      const a = (e.target as Element | null)?.closest?.("a[href]");
      const job = a instanceof HTMLAnchorElement ? intercept(a) : null;
      if (!job) return;
      e.preventDefault();
      e.stopPropagation();
      void open(job);
    };
    const onSubmit = (e: SubmitEvent) => {
      const f = e.target as HTMLFormElement;
      if (f.target !== "_blank" || f.method !== "get") return;
      e.preventDefault();
      const url = new URL(f.action, location.href);
      new FormData(f, e.submitter).forEach((v, k) => typeof v === "string" && url.searchParams.set(k, v));
      void open(() => openNativeFile(url.href, null));
    };
    document.addEventListener("click", onClick, true);
    document.addEventListener("submit", onSubmit, true);
    // Lien créé par le code sans être posé dans la page : son clic ne remonte pas au document.
    const click = HTMLAnchorElement.prototype.click;
    HTMLAnchorElement.prototype.click = function () {
      const job = this.isConnected ? null : intercept(this);
      if (job) void open(job);
      else click.call(this);
    };
    return () => {
      document.removeEventListener("click", onClick, true);
      document.removeEventListener("submit", onSubmit, true);
      HTMLAnchorElement.prototype.click = click;
    };
  }, []);

  useEffect(() => {
    if (!nativePushBuilt()) return;
    let off = () => {};
    let gone = false;
    void import("@capacitor/push-notifications").then(async ({ PushNotifications }) => {
      const tap = await PushNotifications.addListener("pushNotificationActionPerformed", ({ notification }) => {
        const link = String(notification.data?.link ?? "/notifications");
        location.assign(link.startsWith("/") && !link.startsWith("//") && !link.includes("\\") ? link : "/notifications");
      });
      // L'adresse de l'appareil peut changer : elle est renvoyée à chaque ouverture.
      const token = await PushNotifications.addListener("registration", ({ value }) => void saveToken(value).catch(() => {}));
      off = () => void Promise.all([tap.remove(), token.remove()]);
      if (gone) return off();
      // Android : un appel sonne et s'affiche en bandeau, même si les autres notifications sont discrètes. Sans effet sur iPhone.
      await PushNotifications.createChannel({ id: "appels", name: "Appels des collègues", importance: 5, visibility: 1, vibration: true }).catch(() => {});
      if (localStorage.getItem(PUSH_ON) && (await PushNotifications.checkPermissions()).receive === "granted") await PushNotifications.register();
    });
    return () => {
      gone = true;
      off();
    };
  }, []);

  // Page de connexion : le téléphone ne reçoit plus rien pour le compte qui vient de partir.
  useEffect(() => {
    if (path !== "/login" || !nativePushBuilt() || !localStorage.getItem(PUSH_ON)) return;
    localStorage.removeItem(PUSH_ON);
    void import("@capacitor/push-notifications").then(({ PushNotifications }) => PushNotifications.unregister()).catch(() => {});
  }, [path]);

  if (!note) return null;
  return (
    <div role="status" className="fixed inset-x-4 bottom-[calc(5rem+var(--safe-bottom))] z-50 mx-auto flex max-w-sm items-center gap-3 rounded-lg border border-line-2 bg-paper px-4 py-3 text-sm shadow-2xl">
      <span className="flex-1">{note}</span>
      <button type="button" onClick={() => setNote(null)} className="press text-accent">Fermer</button>
    </div>
  );
}

const endpoint = async (token: string) => `${(await import("@capacitor/core")).Capacitor.getPlatform() === "ios" ? "apns" : "fcm"}:${token}`;

async function saveToken(token: string) {
  const res = await fetch("/api/push", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ endpoint: await endpoint(token) }) });
  if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error ?? "Activation impossible");
  localStorage.setItem("btp-push-token", token);
}

export const nativePushOn = async () => {
  const { PushNotifications } = await import("@capacitor/push-notifications");
  const { receive } = await PushNotifications.checkPermissions();
  return receive === "denied" ? "denied" : receive === "granted" && localStorage.getItem(PUSH_ON) ? "on" : "off";
};

/** Demande l'accord de la personne, puis enregistre ce téléphone. */
export async function enableNativePush(): Promise<"on" | "denied"> {
  const { PushNotifications } = await import("@capacitor/push-notifications");
  if ((await PushNotifications.requestPermissions()).receive !== "granted") return "denied";
  await new Promise<void>((ok, no) => {
    const late = setTimeout(() => no(new Error("Le téléphone n'a pas répondu. Réessayez.")), 15_000);
    void PushNotifications.addListener("registration", ({ value }) => void saveToken(value).then(ok, no).finally(() => clearTimeout(late)));
    void PushNotifications.addListener("registrationError", (e) => (clearTimeout(late), no(new Error(e.error))));
    void PushNotifications.register();
  });
  localStorage.setItem(PUSH_ON, "1");
  return "on";
}

export async function disableNativePush() {
  const { PushNotifications } = await import("@capacitor/push-notifications");
  const token = localStorage.getItem("btp-push-token");
  localStorage.removeItem(PUSH_ON);
  localStorage.removeItem("btp-push-token");
  if (token) await fetch("/api/push", { method: "DELETE", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ endpoint: await endpoint(token) }) });
  await PushNotifications.unregister();
}
