"use client";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Check, LoaderCircle } from "lucide-react";
import { Card } from "./ui";

type State = "paid" | "processing" | "failed" | "open";
/** Choix de FLORENCE : un paiement ne se confirme pas en un éclair. La vérification reste lisible au moins ce temps. */
const MIN_MS = 2600;
const GIVE_UP_MS = 60_000;

/** Vérification après un paiement : l'état vient du serveur, jamais de l'adresse de la page. */
export function PaymentCheck({ check, done, wait, unpaid }: { check: () => Promise<State | null>; done: { title: string; text: string }; wait: string; /** Page à rouvrir si aucun paiement n'a été fait. */ unpaid?: string }) {
  const [step, setStep] = useState<"sent" | "checking" | "paid" | "later" | "failed">("sent");
  const router = useRouter();
  useEffect(() => {
    let alive = true;
    const start = Date.now();
    const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));
    void (async () => {
      await pause(900);
      if (!alive) return;
      setStep("checking");
      while (alive) {
        const s = await check().catch(() => null);
        if (!alive) return;
        if (s === "open" && unpaid && Date.now() - start > 8000) return router.replace(unpaid);
        const end = s === "paid" ? "paid" : s === "failed" ? "failed" : s === "processing" && Date.now() - start > 8000 ? "later" : Date.now() - start > GIVE_UP_MS ? "later" : null;
        if (end) {
          await pause(Math.max(0, MIN_MS - (Date.now() - start)));
          if (!alive) return;
          setStep(end);
          return router.refresh();
        }
        await pause(2000);
      }
    })();
    return () => { alive = false; };
    // Une seule vérification par ouverture de page.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (step === "failed") return <Card title="Paiement refusé"><p role="alert" className="text-sm">Rien n&apos;a été débité. Vous pouvez réessayer, avec une autre carte si besoin.</p></Card>;
  const at = step === "sent" ? 0 : step === "checking" || step === "later" ? 1 : 3;
  const steps = ["Paiement envoyé", "Vérification auprès de la banque", done.title];
  return (
    <Card>
      <ol role="status" aria-live="polite" className="space-y-3">
        {steps.map((label, k) => (
          <li key={label} aria-current={k === at ? "step" : undefined} className={`flex items-center gap-3 text-sm transition-opacity duration-300 ${k > at ? "opacity-45" : ""} ${k <= at ? "font-medium" : ""}`}>
            <span className={`grid h-7 w-7 shrink-0 place-items-center rounded-full ${k < at ? "bg-ok-fill text-white" : "border border-line-2"}`}>
              {k < at ? <Check size={16} aria-hidden /> : k === at && step !== "later" ? <LoaderCircle size={16} className="animate-spin" aria-hidden /> : null}
            </span>
            {label}
          </li>
        ))}
      </ol>
      {step === "paid" && <p className="mt-4 text-sm">{done.text}</p>}
      {step === "later" && <p className="mt-4 text-sm">{wait}</p>}
    </Card>
  );
}
