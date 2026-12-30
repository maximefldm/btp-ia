"use client";
import { useEffect, useRef, useState } from "react";
import { loadConnectAndInitialize } from "@stripe/connect-js/pure";
import { accountSessionAction } from "@/app/_actions/payments";
import { Card } from "./ui";

const OPEN = [["account-onboarding", null]] as const;
const READY = [["account-management", "Mes informations et mon IBAN"], ["disputes-list", "Contestations"], ["documents", "Factures de frais"]] as const;

/** Couleur du thème en cours, écrite comme le cadre de Stripe l'accepte. */
function color(name: string) {
  const c = document.createElement("canvas").getContext("2d", { willReadFrequently: true })!;
  c.fillStyle = getComputedStyle(document.body).getPropertyValue(`--color-${name}`).trim() || "#000";
  c.fillRect(0, 0, 1, 1);
  return `#${[...c.getImageData(0, 0, 1, 1).data.slice(0, 3)].map((n) => n.toString(16).padStart(2, "0")).join("")}`;
}

export function PaymentAccount({ publishableKey, ready }: { publishableKey: string; ready: boolean }) {
  const box = useRef<HTMLDivElement>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  useEffect(() => {
    const host = box.current!;
    const fail = (m: string) => { setError(m); setLoading(false); };
    const stripe = loadConnectAndInitialize({
      publishableKey,
      locale: "fr-FR",
      fetchClientSecret: async () => {
        const r = await accountSessionAction().catch(() => ({ error: "Connexion perdue. Rechargez la page." }));
        if ("error" in r) { fail(r.error); throw new Error(r.error); }
        return r.secret;
      },
      appearance: { overlays: "dialog", variables: { fontFamily: "system-ui, sans-serif", borderRadius: "10px", colorPrimary: color("brand"), colorBackground: color("paper"), colorText: color("ink"), colorDanger: color("danger") } },
    });
    const show = (el: { setOnLoaderStart: (f: () => void) => void; setOnLoadError: (f: () => void) => void }) => {
      el.setOnLoaderStart(() => setLoading(false));
      el.setOnLoadError(() => fail("Cet écran n'a pas pu s'ouvrir. Rechargez la page, ou réessayez dans quelques minutes."));
    };
    const banner = stripe.create("notification-banner");
    host.append(banner);
    for (const [name] of ready ? READY : OPEN) {
      const el = stripe.create(name);
      show(el);
      if (name === "account-onboarding") (el as ReturnType<typeof stripe.create<"account-onboarding">>).setOnExit(() => location.assign("/settings/payments"));
      (host.parentElement!.querySelector(`[data-stripe="${name}"]`) ?? host).append(el);
    }
    return () => { void stripe.logout(); host.parentElement!.querySelectorAll("[data-stripe]").forEach((n) => n.replaceChildren()); };
  }, [publishableKey, ready]);
  return (
    <div className="max-w-3xl space-y-4">
      {error && <p role="alert" className="rounded-lg border border-danger-line bg-danger-soft p-3 text-sm">{error}</p>}
      {loading && <p role="status" className="text-sm">Ouverture sécurisée…</p>}
      <div ref={box} data-stripe="banner" />
      {(ready ? READY : OPEN).map(([name, title]) => <Card key={name} title={title ?? undefined}><div data-stripe={name} className="min-h-24" /></Card>)}
    </div>
  );
}
