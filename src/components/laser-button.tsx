"use client";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { Bluetooth, BluetoothConnected } from "lucide-react";
import { connectLaser, laserSupported, type Laser } from "@/lib/laser";
import { isNative } from "@/lib/native";

const noop = () => () => {};

/** Relie un télémètre et transmet chaque mesure, en mètres. */
export function LaserButton({ onMeters, idle = "Relier un télémètre" }: { onMeters: (m: number) => void; idle?: string }) {
  const ok = useSyncExternalStore(noop, laserSupported, () => true);
  const [laser, setLaser] = useState<Laser | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const send = useRef(onMeters);
  const live = useRef<Laser | null>(null);
  useEffect(() => {
    send.current = onMeters;
  });
  useEffect(() => () => live.current?.stop(), []);

  if (!ok) return <p className="text-xs text-muted">{isNative() ? "Tapez la cote lue sur le mètre laser." : "La liaison Bluetooth demande Chrome, sur Android ou sur ordinateur. Ici, tapez la cote."}</p>;
  const toggle = async () => {
    setError(null);
    if (live.current) {
      live.current.stop();
      live.current = null;
      return setLaser(null);
    }
    setBusy(true);
    try {
      live.current = await connectLaser((m) => send.current(m), () => {
        live.current = null;
        setLaser(null);
        setError("Télémètre déconnecté. Rallumez-le puis reliez-le.");
      });
      setLaser(live.current);
    } catch (e) {
      // La personne a fermé la fenêtre de choix : rien à signaler.
      if ((e as Error).name !== "NotFoundError") setError((e as Error).message);
    }
    setBusy(false);
  };
  return (
    <div className="flex flex-wrap items-center gap-2">
      <button type="button" onClick={toggle} disabled={busy} className="press inline-flex items-center gap-1.5 rounded-lg border border-line-2 bg-paper px-3 py-2 text-sm font-medium hover:bg-soft disabled:opacity-50">
        {laser ? <BluetoothConnected size={16} aria-hidden /> : <Bluetooth size={16} aria-hidden />}
        {busy ? "Un instant…" : laser ? `${laser.name} : déconnecter` : idle}
      </button>
      {error && <span role="alert" className="text-sm text-danger">{error}</span>}
    </div>
  );
}
