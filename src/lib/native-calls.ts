import { Capacitor, registerPlugin, type PluginListenerHandle } from "@capacitor/core";
import { isIosApp, nativePushBuilt } from "./native";

/**
 * Sonnerie de l'application installée depuis un magasin, même fermée ou téléphone verrouillé.
 * iPhone : ios/App/App/Calls.swift (écran d'appel d'Apple). Android : android/.../calls. Rien ne se passe dans un navigateur.
 */
interface CallsPlugin {
  /** iPhone : adresse du canal des appels, vide si l'application est construite sans notifications. */
  register(): Promise<{ token?: string }>;
  forget(): Promise<void>;
  /** L'appel ne sonne plus ou a été pris dans la page. */
  done(o: { id: string }): Promise<void>;
  talking(o: { name: string; on: boolean; linked: boolean }): Promise<void>;
  state(): Promise<PhoneState>;
  allowMic(): Promise<PhoneState>;
  allowScreen(): Promise<void>;
  addListener(e: "ringing", fn: (c: { id: string }) => void): Promise<PluginListenerHandle>;
  addListener(e: "answered", fn: (c: PhoneCall) => void): Promise<PluginListenerHandle>;
  addListener(e: "hangUp", fn: () => void): Promise<PluginListenerHandle>;
}
export type PhoneCall = { id: string; name: string; locked: boolean };
/** screen : l'appel peut s'afficher en plein écran sur le téléphone verrouillé (réglage d'Android 14 et suivants). */
export type PhoneState = { mic: "granted" | "denied" | "prompt"; screen: boolean };

const Calls = registerPlugin<CallsPlugin>("Calls");
export const phoneRings = () => Capacitor.isPluginAvailable("Calls");

/** Branche la page sur la sonnerie du téléphone. À appeler une fois connecté. */
export function onPhoneCall(on: { ringing: (id: string) => void; answered: (c: PhoneCall) => void; hangUp: () => void }) {
  if (!phoneRings()) return;
  const handles = [Calls.addListener("ringing", (c) => on.ringing(c.id)), Calls.addListener("answered", on.answered), Calls.addListener("hangUp", on.hangUp)];
  if (isIosApp() && nativePushBuilt())
    void Calls.register()
      .then(async ({ token }) => void (token && (await fetch("/api/push", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ endpoint: `voip:${token}` }) }))))
      .catch(() => {});
  return () => handles.forEach((h) => void h.then((x) => x.remove()));
}

const quiet = (job: () => Promise<unknown>) => (phoneRings() ? job().catch(() => {}) : Promise.resolve());
/** Déconnecté : ce téléphone ne sonne plus pour ce compte. */
export const silencePhone = () => quiet(() => Calls.forget());
export const phoneRingDone = (id: string) => quiet(() => Calls.done({ id }));
export const phoneTalking = (name: string | null, linked = false) => quiet(() => Calls.talking({ name: name ?? "", on: !!name, linked }));
export const phoneState = () => Calls.state();
export const allowMic = () => Calls.allowMic();
export const allowScreen = () => Calls.allowScreen();
