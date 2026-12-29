"use client";
import { useEffect, useState } from "react";
import { allowMic, allowScreen, phoneRings, phoneState, type PhoneState } from "@/lib/native-calls";

/** Application des magasins : ce qu'il reste à autoriser pour décrocher téléphone verrouillé. Rien n'apparaît si tout est prêt. */
export function RingSetup() {
  const [s, setS] = useState<PhoneState | null>(null);
  useEffect(() => {
    if (!phoneRings()) return;
    const read = () => void (document.visibilityState === "visible" && phoneState().then(setS, () => {}));
    read();
    // Au retour des réglages du téléphone.
    document.addEventListener("visibilitychange", read);
    return () => document.removeEventListener("visibilitychange", read);
  }, []);
  if (!s || (s.mic === "granted" && s.screen)) return null;
  const style = "press rounded-lg border border-line px-3.5 py-2 text-sm font-medium";
  return (
    <div className="mb-4 space-y-3 border-b border-line pb-4 text-sm">
      {s.mic === "prompt" && (
        <div className="space-y-2">
          <p>Autorisez le micro maintenant : au premier appel, vous décrocherez sans autre question.</p>
          <button type="button" className={style} onClick={() => void allowMic().then(setS, () => {})}>Autoriser le micro</button>
        </div>
      )}
      {s.mic === "denied" && <p>Le micro de BTP IA est coupé dans les réglages du téléphone : votre collègue ne vous entendrait pas.</p>}
      {!s.screen && (
        <div className="space-y-2">
          <p>Autorisez les notifications en plein écran pour voir l&apos;appel sur le téléphone verrouillé.</p>
          <button type="button" className={style} onClick={() => void allowScreen()}>Ouvrir le réglage</button>
        </div>
      )}
    </div>
  );
}
