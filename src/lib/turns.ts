/**
 * Repère, dans le son du micro, quand la personne commence et finit de parler. Le seuil suit le bruit ambiant :
 * un compresseur ou une radio qui tourne ne compte pas comme une parole.
 */
const PRE_ROLL = 0.5; // son gardé avant le début détecté : la première syllabe n'est pas coupée
const END_SILENCE = 1.2;
const MIN_VOICE = 0.3; // en dessous : toux, choc, porte
export const TURN_MAX_SECONDS = 118;

export type TurnEvent = "start" | "end" | null;

export class TurnDetector {
  /** L'assistant parle : il faut une voix plus franche et plus longue pour le couper, le micro l'entend un peu. */
  guarded = false;
  level = 0;
  private floor = 0.004;
  private speaking = false;
  private voiced = 0;
  private quiet = 0;
  private blocks: Float32Array[] = [];
  private length = 0;
  private recent: number[] = [];
  constructor(private rate: number) {}

  reset() {
    this.speaking = false;
    this.voiced = this.quiet = this.length = 0;
    this.blocks = [];
    this.recent = [];
  }
  get active() { return this.speaking; }

  feed(block: Float32Array): TurnEvent {
    const dt = block.length / this.rate;
    let sum = 0;
    for (const v of block) sum += v * v;
    const rms = Math.sqrt(sum / block.length);
    this.level = rms;
    this.blocks.push(new Float32Array(block));
    this.length += block.length;
    this.recent.push(rms);
    if (this.recent.length * dt > 2.5) this.recent.shift();
    // Une voix retombe au niveau du bruit entre les mots : le plus bas des 2,5 dernières secondes EST le bruit.
    if (this.recent.length * dt > 2) this.floor = Math.min(0.08, Math.max(this.floor, Math.min(...this.recent)));
    const loud = rms > Math.max(0.012, this.floor * 3) * (this.guarded ? 2 : 1);

    if (!this.speaking) {
      this.voiced = loud ? this.voiced + dt : Math.max(0, this.voiced - dt);
      if (!loud) this.floor += (rms - this.floor) * (rms < this.floor ? 0.3 : 0.03);
      if (this.voiced < (this.guarded ? 0.4 : 0.16)) {
        const keep = PRE_ROLL + this.voiced * 2;
        while (this.length - this.blocks[0].length > keep * this.rate) this.length -= this.blocks.shift()!.length;
        return null;
      }
      this.speaking = true;
      this.quiet = 0;
      return "start";
    }
    if (loud) {
      this.voiced += dt;
      this.quiet = 0;
    } else this.quiet += dt;
    return this.quiet >= END_SILENCE || this.length / this.rate >= TURN_MAX_SECONDS ? "end" : null;
  }

  /** Tout ce qui a été dit. null : trop court pour être une phrase. */
  take(force = false): Float32Array<ArrayBuffer> | null {
    const ok = this.length > 0 && (force || this.voiced >= MIN_VOICE);
    const out = ok ? new Float32Array(this.length) : null;
    let at = 0;
    if (out) for (const b of this.blocks) { out.set(b, at); at += b.length; }
    this.reset();
    return out;
  }
}

/** Réponses lues au fil de l'eau : une première phrase courte part tout de suite, les suivantes sont regroupées. */
export function speechChunks(text: string, max = 280): string[] {
  const clean = speakable(text);
  const sentences = clean.match(/[^.!?…\n]+(?:[.!?…]+(?=\s|$)|[.!?…]+|\n|$)/g)?.reduce<string[]>((out, s) => {
    // « 1.5 », « M. Bernard » : le point n'est suivi d'aucune espace, ou il finit une abréviation.
    const prev = out.at(-1);
    if (prev && (/\b(M|MM|Mme|Mlle|Dr|St|Ste|av|bd|n°|env|etc)\.$/i.test(prev.trim()) || /\S$/.test(prev) && /^\S/.test(s))) out[out.length - 1] = prev + s;
    else out.push(s);
    return out;
  }, []) ?? [];
  const out: string[] = [];
  for (const s of sentences.map((x) => x.trim()).filter(Boolean)) {
    const last = out.length - 1;
    if (last > 0 && out[last].length + s.length < max) out[last] += ` ${s}`;
    else for (let rest = s; rest; ) {
      const cut = rest.length <= max * 2 ? rest.length : Math.max(rest.lastIndexOf(" ", max * 2), max);
      out.push(rest.slice(0, cut).trim());
      rest = rest.slice(cut).trim();
    }
  }
  return out;
}

/** Ce qui se lit à voix haute : sans mise en forme, liens, identifiants ni emojis. */
export const speakable = (text: string) =>
  text
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/\[([^\]]+)\]\((?:[^)]+)\)/g, "$1")
    .replace(/https?:\/\/\S+|\(?\/[a-z/-]+\/[0-9a-f-]{36}\)?|\b[0-9a-f]{8}-[0-9a-f-]{27}\b/gi, "")
    .replace(/[*_`#>|]+/g, "")
    .replace(/^\s*[-•]\s+/gm, "")
    .replace(/\p{Extended_Pictographic}/gu, "")
    .replace(/([^\s.!?…:;,])[ \t]*\n+/g, "$1. ")
    .replace(/\s+/g, " ")
    .trim();
