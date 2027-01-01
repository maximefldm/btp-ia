/**
 * Coffre de l'appareil : clé de chiffrement (AES-GCM, non exportable) des données gardées pour le hors ligne.
 * Même fichier pour les pages (src/lib/offline/vault.ts), le service worker (sw.js) et l'écran sans réseau (offline.html).
 *
 * - Une clé par compte et par entreprise (`utilisateur:entreprise`), créée sur l'appareil, jamais envoyée.
 * - Sans contact avec le serveur pendant 7 jours, rien n'est plus lisible (hors saisies à envoyer).
 * - Avec un code, la clé en clair disparaît au verrouillage : il ne reste que sa version enfermée par le code.
 */
globalThis.btpVault = (() => {
  const DB = "btp-ia-coffre";
  const LEASE = 7 * 86_400_000;
  const IDLE = 5 * 60_000;
  const ITERATIONS = 600_000;
  const MAX_TRIES = 10;
  const subtle = globalThis.crypto && globalThis.crypto.subtle;

  function open() {
    return new Promise((ok, no) => {
      const r = indexedDB.open(DB, 1);
      r.onupgradeneeded = () => r.result.createObjectStore("keys");
      r.onsuccess = () => ok(r.result);
      r.onerror = () => no(r.error);
    });
  }
  async function tx(mode, fn) {
    const db = await open();
    return new Promise((ok, no) => {
      const t = db.transaction("keys", mode);
      const r = fn(t.objectStore("keys"));
      t.oncomplete = () => (db.close(), ok(r && r.result));
      t.onerror = t.onabort = () => (db.close(), no(t.error));
    });
  }
  const get = (k) => tx("readonly", (s) => s.get(k));
  const set = (k, v) => tx("readwrite", (s) => void s.put(v, k));
  const del = (k) => tx("readwrite", (s) => void s.delete(k));
  /** Lecture et écriture dans la même transaction : deux onglets ne s'écrasent pas. */
  const patch = (owner, change) => tx("readwrite", (s) => { const r = s.get(owner); r.onsuccess = () => { if (r.result) s.put({ ...r.result, ...change }, owner); }; });

  const current = () => get("current");
  const idle = (rec) => !!rec.pin && Date.now() - (rec.activeAt || 0) > IDLE;
  const locked = (rec) => !!rec && !!rec.pin && (!rec.key || idle(rec));
  // Horloge reculée exprès : traitée comme un délai dépassé.
  const expired = (rec) => !rec || Date.now() - rec.seenAt > LEASE || rec.seenAt - Date.now() > 86_400_000;

  /** Clé utilisable maintenant, ou null (aucun compte, verrouillé). Un verrouillage dépassé efface la clé en clair. */
  async function key(owner) {
    const rec = owner ? await get(owner) : null;
    if (!rec) return null;
    if (locked(rec)) {
      if (rec.key) await patch(owner, { key: null });
      return null;
    }
    return rec.key;
  }

  const importKey = (raw) => subtle.importKey("raw", raw, "AES-GCM", false, ["encrypt", "decrypt"]);
  /** Prépare le compte ouvert. `fresh` : la page vient du serveur, le délai de 7 jours repart. */
  async function use(owner, fresh) {
    if (!subtle) return false;
    let rec = await get(owner);
    if (!rec) {
      const k = await subtle.generateKey({ name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
      // Deux onglets ouverts en même temps : le premier arrivé garde sa clé.
      await tx("readwrite", (s) => { const r = s.get(owner); r.onsuccess = () => { if (!r.result) s.put({ key: k, seenAt: Date.now(), activeAt: Date.now() }, owner); }; });
      rec = await get(owner);
    } else if (fresh) await patch(owner, { seenAt: Date.now() });
    if ((await current()) !== owner) await set("current", owner);
    return !!rec;
  }

  async function encrypt(k, bytes) {
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const ct = new Uint8Array(await subtle.encrypt({ name: "AES-GCM", iv }, k, bytes));
    const out = new Uint8Array(12 + ct.length);
    out.set(iv);
    out.set(ct, 12);
    return out;
  }
  const decrypt = async (k, box) => {
    const b = new Uint8Array(box);
    return new Uint8Array(await subtle.decrypt({ name: "AES-GCM", iv: b.subarray(0, 12) }, k, b.subarray(12)));
  };

  async function pinKey(pin, salt, iterations) {
    const base = await subtle.importKey("raw", new TextEncoder().encode(pin), "PBKDF2", false, ["deriveKey"]);
    return subtle.deriveKey({ name: "PBKDF2", hash: "SHA-256", salt, iterations }, base, { name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
  }
  /** Nouvelle clé enfermée par le code, à appliquer avec `replace` une fois les saisies en attente rechiffrées. */
  async function prepare(pin) {
    const raw = crypto.getRandomValues(new Uint8Array(32));
    const k = await importKey(raw);
    if (!pin) return { key: k, pin: null };
    const salt = crypto.getRandomValues(new Uint8Array(16));
    const wrapped = await encrypt(await pinKey(pin, salt, ITERATIONS), raw);
    raw.fill(0);
    return { key: k, pin: { salt, iterations: ITERATIONS, wrapped, tries: 0, until: 0 } };
  }
  const replace = (owner, next) => patch(owner, { ...next, activeAt: Date.now() });

  /** Essai compté AVANT le calcul : fermer l'application ne rend pas un essai. */
  async function unlock(owner, pin) {
    const rec = await get(owner);
    if (!rec || !rec.pin) return { ok: true };
    const p = rec.pin;
    if (p.until > Date.now()) return { ok: false, wait: Math.ceil((p.until - Date.now()) / 1000), left: MAX_TRIES - p.tries };
    const tries = p.tries + 1;
    await patch(owner, { pin: { ...p, tries, until: tries >= 5 ? Date.now() + 30_000 * 2 ** (tries - 5) : 0 } });
    try {
      const raw = await decrypt(await pinKey(pin, p.salt, p.iterations), p.wrapped);
      const k = await importKey(raw);
      raw.fill(0);
      await patch(owner, { key: k, activeAt: Date.now(), pin: { ...p, tries: 0, until: 0 } });
      return { ok: true };
    } catch {
      if (tries >= MAX_TRIES) {
        await wipe(owner);
        return { ok: false, wiped: true, left: 0 };
      }
      return { ok: false, left: MAX_TRIES - tries };
    }
  }
  const lock = (owner) => patch(owner, { key: null });
  const touch = (owner) => patch(owner, { activeAt: Date.now() });

  /** Efface la clé d'un compte : tout ce qu'elle protégeait devient illisible, saisies en attente comprises. */
  async function wipe(owner) {
    await del(owner);
    if ((await current()) === owner) await del("current");
    await forget();
  }
  /** Pages, fichiers et instantané gardés, sans toucher aux saisies à envoyer. */
  async function forget() {
    const names = globalThis.caches ? await caches.keys() : [];
    await Promise.all(names.filter((n) => /^btp-(pages|files)/.test(n)).map((n) => caches.delete(n)));
    await new Promise((ok) => {
      const r = indexedDB.open("btp-pro-offline");
      r.onerror = ok;
      // Base jamais ouverte par l'application : ne pas la créer vide à sa place.
      r.onupgradeneeded = () => r.transaction.abort();
      r.onsuccess = () => {
        const db = r.result, stores = ["kv", "files", "rejected"].filter((n) => db.objectStoreNames.contains(n));
        if (!stores.length) return db.close(), ok();
        const t = db.transaction(stores, "readwrite");
        stores.forEach((n) => t.objectStore(n).clear());
        t.oncomplete = t.onerror = () => (db.close(), ok());
      };
    });
  }

  return { get, current, key, use, locked, expired, encrypt, decrypt, prepare, replace, unlock, lock, touch, wipe, forget, IDLE, MAX_TRIES };
})();
