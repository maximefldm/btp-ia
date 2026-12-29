/** Ce que l'écran d'une conversation affiche. Partagé entre le serveur et le navigateur. */

export interface MessageAttachment {
  documentId: string;
  name: string;
  mimeType: string;
  /** Message vocal : durée et forme du son (0 à 100), mesurées à l'enregistrement. */
  seconds?: number;
  peaks?: number[];
}
export interface MessagePlace { text: string; label?: string; lat?: number; lon?: number; candidates?: string[] }
export interface MessageQuote { id: string; author: string; text: string; who: string | null }
export interface MessageView {
  id: string;
  /** Identifiant donné par l'appareil : relie le message affiché tout de suite à celui du serveur. Seulement sur ses propres messages. */
  cmid: string | null;
  mine: boolean;
  kind: "user" | "ai" | "system";
  author: string;
  who: string | null;
  body: string;
  attachments: MessageAttachment[];
  places: MessagePlace[];
  at: string;
  reply: MessageQuote | null;
  reactions: { emoji: string; names: string[]; mine: boolean }[];
  /** Vu par personne, par une partie ou par tous les destinataires. */
  seen: "none" | "some" | "all";
  seenBy: string[];
}

/** Proposées d'abord ; le « + » ouvre toutes les autres. */
export const REACTIONS = ["👍", "❤️", "😂", "😮", "🙏", "✅"];
export const VOICE_MAX_SECONDS = 180;
export const VOICE_BARS = 40;
export const PHOTO_MIMES = ["image/jpeg", "image/png", "image/webp"];
export const isPhoto = (a: { mimeType: string }) => PHOTO_MIMES.includes(a.mimeType);
export const isVoice = (a: { mimeType: string }) => a.mimeType.startsWith("audio/");

export const clock = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;

const TZ = "Europe/Paris";
const key = (d: Date) => d.toLocaleDateString("sv-SE", { timeZone: TZ });
export const sameDay = (a: string, b: string) => key(new Date(a)) === key(new Date(b));
export const hourFr = (d: string | Date) => new Date(d).toLocaleTimeString("fr-FR", { timeZone: TZ, hour: "2-digit", minute: "2-digit" });
/** Écart en jours du calendrier, à l'heure de Paris. */
const daysAgo = (d: Date) => Math.round((Date.parse(key(new Date())) - Date.parse(key(d))) / 86_400_000);
const cap = (s: string) => s[0].toUpperCase() + s.slice(1);

/** « Aujourd'hui », « Hier », « Lundi », puis la date. */
export function dayFr(value: string | Date) {
  const d = new Date(value), n = daysAgo(d);
  if (n === 0) return "Aujourd'hui";
  if (n === 1) return "Hier";
  if (n > 1 && n < 7) return cap(d.toLocaleDateString("fr-FR", { timeZone: TZ, weekday: "long" }));
  return cap(d.toLocaleDateString("fr-FR", { timeZone: TZ, weekday: "long", day: "numeric", month: "long", ...(key(d).slice(0, 4) === key(new Date()).slice(0, 4) ? {} : { year: "numeric" }) }));
}
/** Dans la liste : l'heure du jour, sinon le jour, sinon la date courte. */
export function whenFr(value: string | Date) {
  const d = new Date(value), n = daysAgo(d);
  if (n === 0) return hourFr(d);
  if (n > 0 && n < 7) return dayFr(d);
  return d.toLocaleDateString("fr-FR", { timeZone: TZ, day: "2-digit", month: "2-digit", year: "2-digit" });
}

/** Résumé d'une ligne : le texte, sinon ce qui est joint. */
export function summary(m: { body: string; attachments: MessageAttachment[] }) {
  if (m.body) return m.body;
  const a = m.attachments;
  if (!a.length) return "";
  if (a.every(isPhoto)) return a.length > 1 ? `${a.length} photos` : "Photo";
  if (isVoice(a[0])) return `Message vocal${a[0].seconds ? ` (${clock(a[0].seconds)})` : ""}`;
  return a.length > 1 ? `${a.length} documents` : a[0].name;
}
export type SummaryIcon = "photo" | "voice" | "file" | null;
export const summaryIcon = (a: MessageAttachment[]): SummaryIcon => (!a.length ? null : a.every(isPhoto) ? "photo" : isVoice(a[0]) ? "voice" : "file");

/** Les quatre couleurs des graphiques et leurs mélanges : deux personnes d'un même groupe se confondent rarement. */
const COLORS = [...[1, 2, 3, 4].map((n) => `var(--color-serie-${n})`), ...[[1, 3], [2, 4], [1, 4], [2, 3]].map(([a, b]) => `color-mix(in srgb, var(--color-serie-${a}), var(--color-serie-${b}))`)];
/** Une couleur par personne ou par chantier, toujours la même. */
export function colorOf(id: string | null) {
  let n = 0;
  for (const c of id ?? "") n = (n * 31 + c.charCodeAt(0)) >>> 0;
  return COLORS[n % COLORS.length];
}

export type TextPart = { text: string; href?: string };
// Adresse web ou numéro de téléphone français.
const LINK_RE = /(https?:\/\/[^\s<>"]+[^\s<>".,;:!?)\]'»]|www\.[^\s<>"]+[^\s<>".,;:!?)\]'»])|((?:\+33[\s.]?|\b0)[1-9](?:[\s.-]?\d{2}){4}\b)/g;
export function splitLinks(text: string): TextPart[] {
  const out: TextPart[] = [];
  let at = 0;
  for (const m of text.matchAll(LINK_RE)) {
    if (m.index > at) out.push({ text: text.slice(at, m.index) });
    out.push({ text: m[0], href: m[1] ? (m[1].startsWith("http") ? m[1] : `https://${m[1]}`) : `tel:${m[2].replace(/[^\d+]/g, "")}` });
    at = m.index + m[0].length;
  }
  if (at < text.length) out.push({ text: text.slice(at) });
  return out;
}
// Un emoji entier : drapeau, touche, ou image avec sa couleur de peau et ses assemblages (« homme » + « clé » = plombier).
const ONE = String.raw`(?:\p{Regional_Indicator}{2}|[0-9#*]\ufe0f?\u20e3|(?:\p{Emoji_Presentation}|\p{Extended_Pictographic}(?=\ufe0f|\u200d|\p{Emoji_Modifier}))(?:\ufe0f|\p{Emoji_Modifier})?(?:\u200d\p{Extended_Pictographic}(?:\ufe0f|\p{Emoji_Modifier})?)*[\u{e0020}-\u{e007f}]*)`;
const SPLIT = new RegExp(`(${ONE})`, "gu"), ONLY = new RegExp(`^${ONE}$`, "u"), BIG = new RegExp(`^(?:${ONE}\\s*){1,3}$`, "u");
export const isEmoji = (s: string) => s.length <= 40 && ONLY.test(s);
/** Un à trois emojis seuls s'affichent en grand. */
export const bigEmoji = (s: string) => BIG.test(s);
/** Texte et emojis en alternance : les emojis sont aux rangs impairs. */
export const splitEmoji = (s: string) => s.split(SPLIT);
/** Nom du fichier d'un emoji dans public/emojis. */
export const emojiFile = (e: string) => [...e].map((c) => c.codePointAt(0)!.toString(16)).filter((c) => c !== "fe0f").join("-");
/** Emoji dans la couleur de peau choisie (0 : jaune). */
export function withTone(e: string, tone: number) {
  const [first, ...rest] = [...e];
  return tone ? first + String.fromCodePoint(0x1f3fa + tone) + rest.join("").replace(/^\ufe0f/, "") : e;
}
