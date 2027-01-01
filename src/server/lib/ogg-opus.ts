import "server-only";

/**
 * Chrome, Android et les iPhone récents enregistrent en Opus dans un fichier WebM ; WhatsApp n'accepte un message vocal
 * qu'en Opus dans un fichier Ogg. Le son est le même : seul l'emballage change, sans perte et sans outil extérieur.
 */

const CRC = Uint32Array.from({ length: 256 }, (_, i) => {
  let r = i << 24;
  for (let k = 0; k < 8; k++) r = r & 0x80000000 ? (r << 1) ^ 0x04c11db7 : r << 1;
  return r >>> 0;
});
const crc = (b: Uint8Array) => b.reduce((c, v) => ((c << 8) ^ CRC[((c >>> 24) ^ v) & 0xff]) >>> 0, 0);

/** Taille ou identifiant EBML. Taille inconnue (enregistrement en direct) : Infinity. */
function vint(b: Uint8Array, at: number, keepMark: boolean): [value: number, length: number] | null {
  const n = Math.clz32(b[at]) - 23;
  if (!(n >= 1 && n <= 8) || at + n > b.length) return null;
  let v = keepMark ? b[at] : b[at] & (0xff >> n), ones = (b[at] | (0xff << (8 - n)) & 0xff) === 0xff;
  for (let i = 1; i < n; i++) { v = v * 256 + b[at + i]; ones &&= b[at + i] === 0xff; }
  return [!keepMark && ones ? Infinity : v, n];
}

const OPEN = new Set([0x18538067, 0x1f43b675, 0x1654ae6b, 0xae, 0xa0]); // Segment, Cluster, Tracks, TrackEntry, BlockGroup

/** Durée d'un paquet Opus en échantillons à 48 kHz (RFC 6716, 3.1). */
function samplesOf(p: Uint8Array) {
  const cfg = p[0] >> 3, code = p[0] & 3;
  const frame = cfg < 12 ? [480, 960, 1920, 2880][cfg & 3] : cfg < 16 ? [480, 960][cfg & 1] : [120, 240, 480, 960][cfg & 3];
  return frame * (code === 0 ? 1 : code === 3 ? (p[1] ?? 1) & 0x3f : 2);
}

/** null : ce n'est pas un WebM avec une seule voix Opus. */
export function webmToOgg(webm: Uint8Array): Uint8Array | null {
  let head: Uint8Array | null = null, codec = "";
  const packets: Uint8Array[] = [];
  const walk = (at: number, end: number) => {
    while (at < end) {
      const id = vint(webm, at, true), size = id && vint(webm, at + id[1], false);
      if (!id || !size) return;
      const from = at + id[1] + size[1], to = Math.min(end, from + size[0]);
      if (OPEN.has(id[0])) walk(from, to);
      else if (id[0] === 0x86) codec = Buffer.from(webm.subarray(from, to)).toString("latin1");
      else if (id[0] === 0x63a2) head = webm.subarray(from, to);
      else if (id[0] === 0xa3 || id[0] === 0xa1) {
        const track = vint(webm, from, false);
        // Deux octets d'heure, un octet de réglages ; les paquets groupés ne servent jamais pour la voix.
        if (track && (webm[from + track[1] + 2] & 0x06) === 0 && from + track[1] + 3 < to) packets.push(webm.subarray(from + track[1] + 3, to));
      }
      at = to;
    }
  };
  walk(0, webm.length);
  const opus = head as Uint8Array | null;
  if (codec !== "A_OPUS" || !opus || Buffer.from(opus.subarray(0, 8)).toString("latin1") !== "OpusHead" || !packets.length) return null;

  const pages: Uint8Array[] = [];
  const serial = 0x42545031;
  const page = (body: Uint8Array[], flags: number, granule: number) => {
    const lacing = body.flatMap((p) => [...Array<number>(Math.floor(p.length / 255)).fill(255), p.length % 255]);
    const out = Buffer.alloc(27 + lacing.length + body.reduce((n, p) => n + p.length, 0));
    out.write("OggS", 0, "latin1");
    out[5] = flags;
    out.writeBigInt64LE(BigInt(granule), 6);
    out.writeUInt32LE(serial, 14);
    out.writeUInt32LE(pages.length, 18);
    out[26] = lacing.length;
    out.set(lacing, 27);
    let at = 27 + lacing.length;
    for (const p of body) { out.set(p, at); at += p.length; }
    out.writeUInt32LE(crc(out), 22);
    pages.push(out);
  };
  page([opus], 2, 0);
  const vendor = Buffer.from("BTP IA"), tags = Buffer.alloc(16 + vendor.length);
  tags.write("OpusTags", 0, "latin1");
  tags.writeUInt32LE(vendor.length, 8);
  tags.set(vendor, 12);
  page([tags], 0, 0);
  // Une page par seconde environ, 255 morceaux au plus. La position compte l'avance de démarrage, déjà dans les paquets.
  let batch: Uint8Array[] = [], pieces = 0, length = 0, granule = 0;
  packets.forEach((p, i) => {
    const need = Math.floor(p.length / 255) + 1;
    if (batch.length && (pieces + need > 255 || length >= 48_000)) {
      page(batch, 0, granule);
      batch = [];
      pieces = length = 0;
    }
    const n = samplesOf(p);
    batch.push(p);
    pieces += need;
    length += n;
    granule += n;
    if (i === packets.length - 1) page(batch, 4, granule);
  });
  return new Uint8Array(Buffer.concat(pages));
}

/** WhatsApp refuse un message vocal en stéréo : nombre de voix annoncé dans l'en-tête Opus. */
export const oggChannels = (ogg: Uint8Array) => { const at = Buffer.from(ogg.subarray(0, 200)).indexOf("OpusHead"); return at < 0 ? 0 : ogg[at + 9]; };
