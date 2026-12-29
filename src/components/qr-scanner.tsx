"use client";
import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { isNative } from "@/lib/native";

interface Detector { detect(src: HTMLVideoElement): Promise<{ rawValue: string }[]> }
declare global { interface Window { BarcodeDetector?: new (o: { formats: string[] }) => Detector } }

/** Extrait le code d'une étiquette : adresse « …/q/EQ-XXXX » ou code saisi à la main. */
export function codeFrom(raw: string) {
  const v = raw.trim();
  const m = v.match(/\/q\/([^/?#]+)/);
  return (m ? decodeURIComponent(m[1]) : v).toUpperCase();
}

/**
 * Lecteur QR par la caméra (API BarcodeDetector, Chrome Android et Safari récents).
 * Sans caméra ou sans API : saisie manuelle du code imprimé sous le QR.
 */
export function QrScanner() {
  const router = useRouter();
  const video = useRef<HTMLVideoElement>(null);
  const [state, setState] = useState<"idle" | "on" | "unsupported" | "denied">("idle");
  const [manual, setManual] = useState("");

  useEffect(() => {
    if (state !== "on") return;
    let alive = true;
    let stream: MediaStream | null = null;
    (async () => {
      try {
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment" }, audio: false });
        if (!alive || !video.current) return;
        video.current.srcObject = stream;
        await video.current.play();
        const det = new window.BarcodeDetector!({ formats: ["qr_code"] });
        while (alive) {
          const found = await det.detect(video.current).catch(() => []);
          if (found[0]?.rawValue) {
            alive = false;
            router.push(`/q/${encodeURIComponent(codeFrom(found[0].rawValue))}`);
            break;
          }
          await new Promise((r) => setTimeout(r, 250));
        }
      } catch {
        if (alive) setState("denied");
      }
    })();
    return () => {
      alive = false;
      stream?.getTracks().forEach((t) => t.stop());
    };
  }, [state, router]);

  /** Dans l'application : le lecteur du téléphone. */
  async function scanNative() {
    try {
      const { CapacitorBarcodeScanner, CapacitorBarcodeScannerTypeHint } = await import("@capacitor/barcode-scanner");
      const { ScanResult } = await CapacitorBarcodeScanner.scanBarcode({ hint: CapacitorBarcodeScannerTypeHint.QR_CODE, scanInstructions: "Visez le QR code de l'équipement", cancelButtonAccessibilityLabel: "Annuler" });
      if (ScanResult) router.push(`/q/${encodeURIComponent(codeFrom(ScanResult))}`);
    } catch (e) {
      // Fermer le lecteur sans rien lire n'est pas une erreur ; tout le reste se dit, sinon le bouton paraît mort.
      if (!/cancel/i.test(e instanceof Error ? e.message : "")) setState("denied");
    }
  }

  function startCamera() {
    setState("idle");
    if (isNative()) return void scanNative();
    setState(typeof window !== "undefined" && window.BarcodeDetector && "mediaDevices" in navigator ? "on" : "unsupported");
  }

  return (
    <div className="max-w-md space-y-4">
      {state === "on" ? (
        <div className="overflow-hidden rounded-xl border border-line bg-night">
          <video ref={video} muted playsInline className="aspect-square w-full object-cover" aria-label="Aperçu de la caméra" />
        </div>
      ) : (
        <button type="button" onClick={startCamera} className="press w-full rounded-xl bg-brand px-4 py-3 text-sm font-medium text-brand-ink">
          Ouvrir la caméra
        </button>
      )}
      {state === "unsupported" && <p role="status" className="text-sm text-muted">Ce navigateur ne lit pas les QR codes. Utilisez l&apos;appareil photo du téléphone (le lien s&apos;ouvre directement) ou saisissez le code.</p>}
      {state === "denied" && <p role="alert" className="text-sm text-danger">Caméra indisponible ou refusée. Autorisez-la dans les réglages, ou saisissez le code.</p>}
      <form
        className="flex gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          if (manual.trim()) router.push(`/q/${encodeURIComponent(codeFrom(manual))}`);
        }}
      >
        <input value={manual} onChange={(e) => setManual(e.target.value)} placeholder="EQ-1A2B3C4D" aria-label="Code de l'équipement" maxLength={60} className="flex-1 rounded-lg border border-line bg-paper px-3 py-2 text-sm uppercase" />
        <button className="press rounded-lg border border-line bg-paper px-3 py-2 text-sm">Ouvrir</button>
      </form>
    </div>
  );
}
