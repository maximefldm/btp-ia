/**
 * Télémètres laser en Bluetooth, depuis le navigateur (Chrome sur Android et ordinateur ; Safari sur iPhone ne le permet pas).
 * Formats relevés sur les appareils par des développeurs indépendants : jamais essayés ici avec un vrai exemplaire.
 */
const LEICA = { service: "3ab10100-f831-4395-b29d-570977d5bf94", distance: "3ab10101-f831-4395-b29d-570977d5bf94" };
const BOSCH = { service: "02a6c0d0-0451-4000-b000-fb3210111989", data: "02a6c0d1-0451-4000-b000-fb3210111989" };
/** Demande au GLM d'envoyer chaque nouvelle mesure. */
const BOSCH_SYNC = [0xc0, 0x55, 0x02, 0x01, 0x00, 0x1a];

/** Une distance plausible, en mètres, au dixième de millimètre. Tout le reste est ignoré plutôt que mal lu. */
const plausible = (m: number) => (Number.isFinite(m) && m > 0.01 && m < 300 ? Math.round(m * 10_000) / 10_000 : null);
export const readLeica = (v: DataView) => (v.byteLength >= 4 ? plausible(v.getFloat32(0, true)) : null);
export const readBosch = (v: DataView) => (v.byteLength >= 11 && v.getUint8(0) === 0xc0 && v.getUint8(1) === 0x55 && v.getUint8(2) === 0x10 && v.getUint8(3) === 0x06 ? plausible(v.getFloat32(7, true)) : null);

interface Characteristic extends EventTarget {
  value?: DataView;
  startNotifications(): Promise<Characteristic>;
  writeValueWithoutResponse(v: BufferSource): Promise<void>;
}
interface Service { getCharacteristic(id: string): Promise<Characteristic> }
interface Device extends EventTarget {
  name?: string;
  gatt: { connect(): Promise<{ getPrimaryService(id: string): Promise<Service> }>; disconnect(): void; connected: boolean };
}
const bluetooth = () => (navigator as unknown as { bluetooth?: { requestDevice(o: unknown): Promise<Device> } }).bluetooth;
export const laserSupported = () => typeof navigator !== "undefined" && !!bluetooth();

export interface Laser { name: string; stop: () => void }

/** Ouvre le choix de l'appareil, puis appelle `onMeters` à chaque mesure. À lancer depuis un appui de la personne. */
export async function connectLaser(onMeters: (m: number) => void, onLost: () => void): Promise<Laser> {
  const bt = bluetooth();
  if (!bt) throw new Error("Ce navigateur ne sait pas se relier en Bluetooth. Utilisez Chrome sur Android ou sur ordinateur, ou tapez la cote.");
  const device = await bt.requestDevice({
    filters: [{ services: [LEICA.service] }, { services: [BOSCH.service] }, { namePrefix: "DISTO" }, { namePrefix: "Bosch GLM" }],
    optionalServices: [LEICA.service, BOSCH.service],
  });
  const server = await device.gatt.connect();
  const listen = async (c: Characteristic, read: (v: DataView) => number | null) => {
    c.addEventListener("characteristicvaluechanged", () => {
      const m = c.value && read(c.value);
      if (m) onMeters(m);
    });
    await c.startNotifications();
  };
  try {
    const leica = await server.getPrimaryService(LEICA.service).catch(() => null);
    if (leica) await listen(await leica.getCharacteristic(LEICA.distance), readLeica);
    else {
      const c = await (await server.getPrimaryService(BOSCH.service)).getCharacteristic(BOSCH.data);
      await listen(c, readBosch);
      await c.writeValueWithoutResponse(new Uint8Array(BOSCH_SYNC));
    }
  } catch {
    device.gatt.disconnect();
    throw new Error("Cet appareil n'envoie pas ses mesures d'une façon reconnue. Tapez la cote.");
  }
  device.addEventListener("gattserverdisconnected", onLost);
  return {
    name: device.name ?? "Télémètre",
    stop: () => {
      device.removeEventListener("gattserverdisconnected", onLost);
      device.gatt.disconnect();
    },
  };
}
