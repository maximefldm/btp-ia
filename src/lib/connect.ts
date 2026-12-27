/**
 * BTP IA Connect : familles d'appareils, mesures reconnues et lecture des messages reçus.
 * Aucune marque n'est imposée : quatre formats publics sont lus (le nôtre, The Things Stack, ChirpStack, Traccar) et ramenés à un seul.
 */

export const DEVICE_CATEGORIES = {
  hub: { label: "Passerelle ou plateforme", hint: "Elle transmet les données de plusieurs capteurs ou balises" },
  sensor: { label: "Capteur", hint: "Température, humidité, bruit, poussières, gaz, poids…" },
  tracker: { label: "Balise ou GPS", hint: "Suit un matériel ou un engin" },
  camera: { label: "Caméra", hint: "Envoie des images du chantier" },
  measure: { label: "Instrument de mesure", hint: "Télémètre, mètre connecté, scanner" },
  safety: { label: "Alerte et détresse", hint: "Bouton SOS, détection de chute, détecteur de gaz" },
  voice: { label: "Casque, micro, patch", hint: "Pour parler à l'assistant" },
  glasses: { label: "Lunettes", hint: "Affichage ou visite en 3D" },
} as const;
export type DeviceCategory = keyof typeof DEVICE_CATEGORIES;
export const DEVICE_CATEGORY_KEYS = Object.keys(DEVICE_CATEGORIES) as DeviceCategory[];
/** Ceux qui envoient des données tout seuls : eux seuls ont une clé de liaison. */
export const LINKED_CATEGORIES: DeviceCategory[] = ["hub", "sensor", "tracker", "camera", "safety", "measure"];

/** Mesures reconnues. `start` : limites proposées au départ, à adapter par l'entreprise ; ce ne sont pas des seuils réglementaires. */
export const METRICS: Record<string, { label: string; unit: string; aliases: string[]; start?: { min?: number; max?: number } }> = {
  temperature: { label: "Température", unit: "°C", aliases: ["temp", "temperature_c", "airtemperature", "externaltemperature"], start: { min: 5, max: 33 } },
  humidity: { label: "Humidité", unit: "%", aliases: ["hum", "relativehumidity", "rh"] },
  noise: { label: "Bruit", unit: "dB(A)", aliases: ["laeq", "leq", "soundlevel", "db", "dba"], start: { max: 80 } },
  pm2_5: { label: "Poussières fines PM2,5", unit: "µg/m³", aliases: ["pm25"] },
  pm10: { label: "Poussières PM10", unit: "µg/m³", aliases: [] },
  co2: { label: "CO₂", unit: "ppm", aliases: ["carbondioxide"], start: { max: 1500 } },
  co: { label: "Monoxyde de carbone", unit: "ppm", aliases: ["carbonmonoxide"] },
  gas: { label: "Gaz", unit: "ppm", aliases: ["gaslevel", "lel"] },
  weight: { label: "Poids", unit: "kg", aliases: ["mass", "weightkg"] },
  vibration: { label: "Vibrations", unit: "mm/s", aliases: ["velocity"] },
  engine_hours: { label: "Heures moteur", unit: "h", aliases: ["enginehours"] },
  fuel: { label: "Carburant", unit: "%", aliases: ["fuellevel"] },
};
export const METRIC_KEYS = Object.keys(METRICS);
export const metricLabel = (k: string) => METRICS[k]?.label ?? k;
export const metricText = (k: string, v: number) => `${v.toLocaleString("fr-FR", { maximumFractionDigits: 1 })} ${METRICS[k]?.unit ?? ""}`.trim();

export interface DeviceRule { metric: string; min?: number | null; max?: number | null }
export interface DeviceOptions {
  /** Les personnes concernées ont été prévenues (obligatoire pour une caméra ou un suivi de position). */
  informed?: boolean;
  /** Positions gardées seulement dans ces heures, du lundi au vendredi (heure de Paris). Vide : tout le temps. */
  hours?: { from: number; to: number } | null;
  /** Déplace le matériel suivi sans demander, une fois sa position confirmée. */
  autoMove?: boolean;
  /** Une photo gardée au plus toutes les N minutes. */
  photoEveryMin?: number;
  /** Alerte si l'appareil se tait plus de N heures. 0 : jamais. */
  silentAfterH?: number;
}
export const DEFAULT_SILENT_H = 24;

/** Message ramené au format commun. `alarm` : détresse ou danger signalé par l'appareil lui-même. */
export interface DeviceMessage {
  externalId?: string;
  name?: string;
  id?: string;
  at: Date;
  values: Record<string, number>;
  position?: { lat: number; lon: number; accuracy?: number };
  /** Vu à proximité par une passerelle fixe (balise Bluetooth, badge RFID). */
  seen?: boolean;
  battery?: number;
  alarm?: string;
  measure?: { label?: string; meters: number };
}

type Obj = Record<string, unknown>;
const obj = (v: unknown): Obj | undefined => (v && typeof v === "object" && !Array.isArray(v) ? (v as Obj) : undefined);
const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : typeof v === "string" && /^-?\d+(\.\d+)?$/.test(v.trim()) ? Number(v) : undefined);
const text = (v: unknown, max = 120) => (typeof v === "string" && v.trim() ? v.trim().slice(0, max) : typeof v === "number" ? String(v) : undefined);
const plain = (k: string) => k.toLowerCase().replace(/[^a-z0-9]/g, "");
const BY_ALIAS = new Map(Object.entries(METRICS).flatMap(([k, m]) => [k, ...m.aliases].map((a) => [plain(a), k] as const)));

/** Nombres reconnus d'un message ; le reste (compteurs radio, codes internes) est ignoré. */
function readValues(o: Obj | undefined) {
  const out: Record<string, number> = {};
  for (const [k, v] of Object.entries(o ?? {})) {
    const key = BY_ALIAS.get(plain(k));
    const n = num(v);
    if (key && n !== undefined && Math.abs(n) < 1e7) out[key] = n;
  }
  return out;
}

function readPosition(o: Obj | undefined) {
  const lat = num(o?.latitude ?? o?.lat), lon = num(o?.longitude ?? o?.lon ?? o?.lng);
  // 0,0 : position envoyée par un GPS qui n'a pas encore trouvé ses satellites.
  if (lat === undefined || lon === undefined || Math.abs(lat) > 90 || Math.abs(lon) > 180 || (lat === 0 && lon === 0)) return undefined;
  const accuracy = num(o?.accuracy);
  return { lat, lon, ...(accuracy !== undefined && accuracy >= 0 ? { accuracy } : {}) };
}

/** Alerte de l'appareil : seulement un signal explicite, jamais déduite d'une mesure. */
function readAlarm(o: Obj | undefined) {
  const v = o?.alarm ?? o?.alert;
  if (typeof v === "string") return ALARMS[plain(v)] ?? (["", "none", "normal", "ok", "false", "0"].includes(plain(v)) ? undefined : v.slice(0, 80));
  if (v === true) return "Alerte";
  if (o?.sos === true || o?.sos === 1 || o?.panic === true) return ALARMS.sos;
  if (o?.fall === true) return ALARMS.fall;
  return undefined;
}
const ALARMS: Record<string, string> = { sos: "SOS", panic: "SOS", fall: "Chute détectée", falldown: "Chute détectée", mandown: "Chute détectée", gas: "Gaz détecté", smoke: "Fumée détectée", tampering: "Appareil arraché ou ouvert", tow: "Engin déplacé moteur coupé" };

/** Une date fausse (horloge de l'appareil) ne doit pas masquer les suivantes : au futur, on prend l'heure de réception. */
function readDate(v: unknown, now: Date) {
  const d = typeof v === "number" ? new Date(v < 1e12 ? v * 1000 : v) : typeof v === "string" ? new Date(v) : now;
  return Number.isNaN(d.getTime()) || d.getTime() > now.getTime() + 5 * 60_000 ? now : d;
}
const battery = (o: Obj | undefined) => {
  const n = num(o?.battery ?? o?.batteryLevel);
  return n === undefined || n < 0 || n > 100 ? undefined : Math.round(n);
};

function common(o: Obj | undefined, at: Date): DeviceMessage {
  return { at, values: readValues(o), position: readPosition(o), battery: battery(o), alarm: readAlarm(o) };
}

function one(raw: unknown, now: Date): DeviceMessage | null {
  const o = obj(raw);
  if (!o) return null;
  // The Things Stack (LoRaWAN)
  const ids = obj(o.end_device_ids);
  if (ids) {
    const up = obj(o.uplink_message);
    if (!up) return null; // connexion au réseau, accusé : rien à lire
    const m = common(obj(up.decoded_payload), readDate(o.received_at, now));
    const id = text(ids.dev_eui) ?? text(ids.device_id);
    return { ...m, externalId: id?.toUpperCase(), name: text(ids.device_id), id: `${text(o.received_at) ?? ""}:${text(up.f_cnt) ?? ""}` };
  }
  // ChirpStack v4 (LoRaWAN)
  const info = obj(o.deviceInfo);
  if (info) {
    if (!("object" in o) && !("data" in o)) return null;
    return { ...common(obj(o.object), readDate(o.time, now)), externalId: text(info.devEui)?.toUpperCase(), name: text(info.deviceName), id: text(o.deduplicationId) };
  }
  // Traccar (GPS et télématique d'engins)
  const pos = obj(o.position), dev = obj(o.device);
  if (pos && dev && (dev.uniqueId != null || pos.deviceId != null)) {
    const attr = obj(pos.attributes);
    const m = common(attr, readDate(pos.fixTime ?? pos.deviceTime, now));
    // Traccar compte les heures moteur en millisecondes.
    const hours = num(attr?.hours);
    if (hours !== undefined) m.values.engine_hours = Math.round(hours / 36_000) / 100;
    return { ...m, position: pos.valid === false ? undefined : readPosition(pos), externalId: text(dev.uniqueId) ?? text(pos.deviceId), name: text(dev.name), id: text(pos.id) };
  }
  // Format BTP IA
  const values = { ...readValues(o), ...readValues(obj(o.values)) };
  const meters = num(o.distance ?? obj(o.values)?.distance);
  const m: DeviceMessage = {
    ...common(o, readDate(o.at, now)),
    values,
    externalId: text(o.deviceId),
    name: text(o.name),
    id: text(o.id),
    seen: o.seen === true,
    measure: meters !== undefined && meters > 0 && meters < 100_000 ? { meters, label: text(o.label) } : undefined,
  };
  const says = Object.keys(values).length || m.position || m.alarm || m.battery !== undefined || m.seen || m.measure || o.alive === true;
  return says ? m : null;
}

export const MAX_MESSAGES = 100;
/** Un message ou une liste. Les messages illisibles sont écartés ; l'appelant compare les nombres. */
export function readMessages(body: unknown, now = new Date()): { messages: DeviceMessage[]; total: number } {
  const list = Array.isArray(body) ? body : Array.isArray(obj(body)?.readings) ? (obj(body)!.readings as unknown[]) : [body];
  return { messages: list.slice(0, MAX_MESSAGES).map((x) => one(x, now)).filter((x): x is DeviceMessage => !!x), total: list.length };
}

/** Limites franchies par un relevé. Une limite déjà franchie ne retombe que 2 % en dessous, pour ne pas sonner en boucle autour du seuil. */
export function checkRules(rules: DeviceRule[], values: Record<string, number>, raised: string[]) {
  const now = new Set(raised), fresh: { metric: string; value: number; limit: number; over: boolean }[] = [], back: string[] = [];
  for (const r of rules) {
    const v = values[r.metric];
    if (v === undefined) continue;
    const slack = now.has(r.metric) ? 0.02 : 0;
    const over = r.max != null && v > r.max - Math.abs(r.max) * slack;
    const under = r.min != null && v < r.min + Math.abs(r.min) * slack;
    if (over || under) {
      if (!now.has(r.metric)) fresh.push({ metric: r.metric, value: v, limit: (over ? r.max : r.min)!, over });
      now.add(r.metric);
    } else if (now.delete(r.metric)) back.push(r.metric);
  }
  return { raised: [...now], fresh, back };
}

/** Distance en mètres entre deux points. */
export function meters(a: { lat: number; lon: number }, b: { lat: number; lon: number }) {
  const r = Math.PI / 180, dLat = (b.lat - a.lat) * r, dLon = (b.lon - a.lon) * r;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin(dLon / 2) ** 2;
  return 12_742_000 * Math.asin(Math.sqrt(h));
}

export const NEAR_M = 300;
/** Chantier où se trouve un matériel : un seul doit être assez proche, avec une position précise. Sinon, on ne conclut pas. */
export function placeOf(p: { lat: number; lon: number; accuracy?: number }, sites: { id: string; lat: number; lon: number }[]) {
  if ((p.accuracy ?? 0) > 100) return null;
  const near = sites.filter((s) => meters(p, s) <= NEAR_M);
  return near.length === 1 ? near[0].id : null;
}

/** Du lundi au vendredi, entre deux heures, heure de Paris. */
export function inHours(at: Date, h: DeviceOptions["hours"]) {
  if (!h) return true;
  const p = Object.fromEntries(new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/Paris", weekday: "short", hour: "2-digit", hourCycle: "h23" }).formatToParts(at).map((x) => [x.type, x.value]));
  return !["Sat", "Sun"].includes(p.weekday) && Number(p.hour) >= h.from && Number(p.hour) < h.to;
}

export type DeviceHealth = "alarm" | "silent" | "ok" | "never" | "paused" | "pending" | "manual";
export function healthOf(d: { status: string; category: string; linked: boolean; lastSeenAt: Date | null; raised: string[]; options: DeviceOptions }, now = Date.now()): DeviceHealth {
  if (d.status !== "active") return d.status === "paused" ? "paused" : "pending";
  if (!d.linked) return "manual";
  if (d.raised.length) return "alarm";
  if (!d.lastSeenAt) return "never";
  const h = d.options.silentAfterH ?? DEFAULT_SILENT_H;
  return h > 0 && now - d.lastSeenAt.getTime() > h * 3_600_000 ? "silent" : "ok";
}
export const HEALTH: Record<DeviceHealth, { label: string; tone: "red" | "amber" | "green" | "gray" | "blue" }> = {
  alarm: { label: "Alerte", tone: "red" },
  silent: { label: "Silencieux", tone: "amber" },
  ok: { label: "Connecté", tone: "green" },
  never: { label: "En attente du premier message", tone: "blue" },
  paused: { label: "En pause", tone: "gray" },
  pending: { label: "À identifier", tone: "amber" },
  manual: { label: "Inventaire", tone: "gray" },
};

export const ORDER_STATUS: Record<string, { label: string; tone: "red" | "amber" | "green" | "gray" | "blue" }> = {
  waiting: { label: "Liste d'attente", tone: "gray" },
  requested: { label: "À valider", tone: "amber" },
  approved: { label: "À payer", tone: "blue" },
  paid: { label: "Payé, en préparation", tone: "blue" },
  ordered: { label: "En cours de livraison", tone: "blue" },
  received: { label: "Reçu", tone: "green" },
  refused: { label: "Refusé", tone: "red" },
  cancelled: { label: "Annulé", tone: "gray" },
  refunded: { label: "Remboursé", tone: "gray" },
};
