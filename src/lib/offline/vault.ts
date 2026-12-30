import "../../../public/vault.js";

/** Coffre de l'appareil, écrit dans `public/vault.js` pour servir aussi au service worker et à l'écran sans réseau. */
export interface VaultRecord {
  key: CryptoKey | null;
  /** Dernier contact avec le serveur, dernière activité de la personne. */
  seenAt: number;
  activeAt: number;
  pin?: { salt: Uint8Array; iterations: number; wrapped: Uint8Array; tries: number; until: number } | null;
}
export type Unlocked = { ok: true } | { ok: false; left: number; wait?: number; wiped?: boolean };
type Prepared = Pick<VaultRecord, "key" | "pin">;

interface Vault {
  get(owner: string): Promise<VaultRecord | undefined>;
  current(): Promise<string | undefined>;
  key(owner: string | null | undefined): Promise<CryptoKey | null>;
  use(owner: string, fresh: boolean): Promise<boolean>;
  locked(rec: VaultRecord | undefined): boolean;
  expired(rec: VaultRecord | undefined): boolean;
  encrypt(key: CryptoKey, bytes: Uint8Array | ArrayBuffer): Promise<Uint8Array<ArrayBuffer>>;
  decrypt(key: CryptoKey, box: Uint8Array | ArrayBuffer): Promise<Uint8Array<ArrayBuffer>>;
  prepare(pin: string | null): Promise<Prepared>;
  replace(owner: string, next: Prepared): Promise<void>;
  unlock(owner: string, pin: string): Promise<Unlocked>;
  lock(owner: string): Promise<void>;
  touch(owner: string): Promise<void>;
  wipe(owner: string): Promise<void>;
  forget(): Promise<void>;
  IDLE: number;
  MAX_TRIES: number;
}
export const vault = (globalThis as unknown as { btpVault: Vault }).btpVault;
