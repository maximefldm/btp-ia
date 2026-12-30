import { Capacitor, registerPlugin } from "@capacitor/core";

/** Scan mesuré avec le LiDAR des iPhone Pro et iPad Pro : ios/App/App/RoomScan.swift, dans l'application installée seulement. */
interface RoomScanPlugin {
  supported(): Promise<{ supported: boolean }>;
  /** Vide si la personne a fermé sans terminer. */
  scan(): Promise<{ scan?: string }>;
}
const RoomScan = registerPlugin<RoomScanPlugin>("RoomScan");
export const canScanRoom = async () => Capacitor.isPluginAvailable("RoomScan") && (await RoomScan.supported().catch(() => ({ supported: false }))).supported;
export const scanRoom = async () => (await RoomScan.scan()).scan ?? null;
