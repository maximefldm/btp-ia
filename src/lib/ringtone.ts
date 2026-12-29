/** Sonnerie fabriquée par l'appareil (aucun fichier à charger). Renvoie de quoi l'arrêter. */
export function ring(kind: "incoming" | "waiting"): () => void {
  let ctx: AudioContext | null = null;
  const beep = () => {
    if (!ctx) return;
    // Appel reçu : deux notes répétées. Attente : la tonalité française, 440 Hz, 1,5 s.
    const notes = kind === "incoming" ? [[660, 0, 0.35], [880, 0.4, 0.35], [660, 0.8, 0.35], [880, 1.2, 0.35]] : [[440, 0, 1.5]];
    for (const [hz, at, length] of notes) {
      const osc = ctx.createOscillator(), gain = ctx.createGain(), t = ctx.currentTime + at, loud = kind === "incoming" ? 0.25 : 0.06;
      osc.frequency.value = hz;
      gain.gain.setValueAtTime(0, t);
      gain.gain.linearRampToValueAtTime(loud, t + 0.03);
      gain.gain.setValueAtTime(loud, t + length - 0.05);
      gain.gain.linearRampToValueAtTime(0, t + length);
      osc.connect(gain).connect(ctx.destination);
      osc.start(t);
      osc.stop(t + length);
    }
    if (kind === "incoming") navigator.vibrate?.([600, 200, 600]);
  };
  try {
    ctx = new AudioContext();
    void ctx.resume().catch(() => {}); // muet tant que la personne n'a pas touché la page : l'écran et la vibration restent
  } catch {}
  beep();
  const timer = setInterval(beep, kind === "incoming" ? 2500 : 5000);
  return () => {
    clearInterval(timer);
    if (kind === "incoming") navigator.vibrate?.(0);
    void ctx?.close().catch(() => {});
  };
}
