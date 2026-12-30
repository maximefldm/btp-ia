const RATE = 16_000;

/** Son d'un enregistrement ou d'une vidéo, ramené à 16 kHz mono. Tout se passe sur l'appareil. */
async function samples(blob: Blob): Promise<Float32Array> {
  const ctx = new AudioContext();
  const audio = await ctx.decodeAudioData(await blob.arrayBuffer()).finally(() => void ctx.close());
  const off = new OfflineAudioContext(1, Math.max(1, Math.ceil(audio.duration * RATE)), RATE);
  const src = off.createBufferSource();
  src.buffer = audio;
  src.connect(off.destination);
  src.start();
  return (await off.startRendering()).getChannelData(0);
}

function wavFile(pcm: Float32Array): File {
  const v = new DataView(new ArrayBuffer(44 + pcm.length * 2));
  const str = (at: number, s: string) => [...s].forEach((c, i) => v.setUint8(at + i, c.charCodeAt(0)));
  str(0, "RIFF"); v.setUint32(4, 36 + pcm.length * 2, true); str(8, "WAVEfmt ");
  v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
  v.setUint32(24, RATE, true); v.setUint32(28, RATE * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true);
  str(36, "data"); v.setUint32(40, pcm.length * 2, true);
  for (let i = 0; i < pcm.length; i++) v.setInt16(44 + i * 2, Math.max(-1, Math.min(1, pcm[i])) * 0x7fff, true);
  return new File([v.buffer], "voix.wav", { type: "audio/wav" });
}

/** Son brut du micro, ramené à 16 kHz et mis en WAV. */
export async function pcmToWav(pcm: Float32Array<ArrayBuffer>, rate: number): Promise<File> {
  const off = new OfflineAudioContext(1, Math.max(1, Math.ceil((pcm.length / rate) * RATE)), RATE);
  const buffer = off.createBuffer(1, pcm.length, rate), src = off.createBufferSource();
  buffer.copyToChannel(pcm, 0);
  src.buffer = buffer;
  src.connect(off.destination);
  src.start();
  return wavFile((await off.startRendering()).getChannelData(0));
}

/** Convertit un enregistrement du navigateur (WebM ou MP4 selon le téléphone) en WAV 16 kHz mono, lu par tous les services de transcription. */
export const toWav = async (blob: Blob): Promise<File> => (blob.type === "audio/wav" ? new File([blob], "voix.wav", { type: "audio/wav" }) : wavFile(await samples(blob)));

/** Même chose pour un long son, coupé en morceaux de `seconds`. Vide si le fichier n'a pas de son audible. */
export async function toWavChunks(blob: Blob, seconds: number, max: number): Promise<File[]> {
  const pcm = await samples(blob);
  if (!pcm.some((x) => Math.abs(x) > 0.01)) return [];
  return Array.from({ length: Math.ceil(Math.min(pcm.length / RATE, max) / seconds) }, (_, i) => wavFile(pcm.subarray(i * seconds * RATE, Math.min((i + 1) * seconds, max) * RATE)));
}
