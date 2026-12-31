import { browserSupportsWebAuthn, platformAuthenticatorIsAvailable, startAuthentication, startRegistration, WebAuthnError } from "@simplewebauthn/browser";
import { passkeyAddAction, passkeyAddStartAction, passkeyHereAction, passkeyLoginAction, passkeyLoginStartAction } from "@/app/_actions/passkeys";

/** Le nom que la personne connaît, selon son appareil. */
export function quickLabel() {
  const ua = navigator.userAgent;
  if (/iPhone/.test(ua)) return "Face ID ou Touch ID";
  if (/iPad|Macintosh/.test(ua)) return navigator.maxTouchPoints > 1 ? "Face ID ou Touch ID" : "Touch ID";
  if (/Windows/.test(ua)) return "Windows Hello";
  return "l'empreinte";
}
/** L'appareil sait reconnaître son propriétaire (visage, empreinte ou code de déverrouillage). */
export const quickReady = async () => browserSupportsWebAuthn() && (await platformAuthenticatorIsAvailable().catch(() => false));

const refused = (e: unknown) => (e instanceof Error && e.name === "NotAllowedError") || (e instanceof WebAuthnError && e.code === "ERROR_CEREMONY_ABORTED");
type Result = { error: string } | { go: string };

export async function quickLogin(next: string): Promise<Result> {
  const start = await passkeyLoginStartAction();
  if ("error" in start) return start;
  try {
    return await passkeyLoginAction(await startAuthentication({ optionsJSON: start.options }), next);
  } catch (e) {
    if (refused(e)) return { error: "Pas reconnu, ou annulé. Réessayez, ou entrez avec votre mot de passe." };
    throw e;
  }
}
/** `null` : activé. */
export async function quickAdd(password?: string): Promise<string | null> {
  const start = await passkeyAddStartAction(password);
  if ("error" in start) return start.error;
  try {
    const r = await passkeyAddAction(await startRegistration({ optionsJSON: start.options }));
    return "error" in r ? r.error : null;
  } catch (e) {
    if (e instanceof WebAuthnError && e.code === "ERROR_AUTHENTICATOR_PREVIOUSLY_REGISTERED") {
      await passkeyHereAction();
      return null;
    }
    if (refused(e)) return "Annulé. Rien n'a changé.";
    return "Cet appareil n'a pas pu l'activer. Votre mot de passe marche toujours.";
  }
}
