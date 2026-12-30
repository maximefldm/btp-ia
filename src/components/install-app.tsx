"use client";
import { useEffect } from "react";
import { MonitorDown } from "lucide-react";
import { Card } from "@/components/ui";
import { install, useInstall } from "@/lib/install";

/** Menu de gauche : visible seulement si l'ordinateur peut installer l'application tout de suite. */
export function InstallLink() {
  if (useInstall() !== "ready") return null;
  return (
    <button type="button" onClick={() => void install()} className="press flex w-full items-center gap-2.5 rounded-lg py-1.5 text-left text-sm hover:bg-soft">
      <MonitorDown size={18} strokeWidth={1.8} className="shrink-0 text-accent" aria-hidden />
      Installer sur l&apos;ordinateur
    </button>
  );
}

/** Paramètres : l'état de l'installation et comment faire. Rien sur téléphone. */
export function InstallCard() {
  const state = useInstall();
  if (state === "unknown" || state === "phone") return null;
  return (
    <Card title="Application pour ordinateur">
      <div className="space-y-3 text-sm">
        {state === "installed" ? (
          <p>BTP IA est installée sur cet ordinateur. Elle se met à jour toute seule.</p>
        ) : (
          <>
            <p>BTP IA dans sa propre fenêtre, avec son icône dans le menu Démarrer et la barre des tâches.</p>
            {state === "ready" ? (
              <button type="button" onClick={() => void install()} className="press rounded-lg bg-brand px-3.5 py-2 font-medium text-brand-ink">Installer sur cet ordinateur</button>
            ) : (
              <ol className="list-decimal space-y-1 pl-5">
                <li>Ouvrez cette page dans Microsoft Edge ou Google Chrome.</li>
                <li>Edge : menu « … », puis Applications, puis « Installer BTP IA ». Chrome : menu « ⋮ », puis « Caster, enregistrer et partager », puis « Installer ».</li>
              </ol>
            )}
          </>
        )}
      </div>
    </Card>
  );
}

/** Nombre de notifications non lues sur l'icône de l'application installée. */
export function AppBadge({ count }: { count: number }) {
  useEffect(() => {
    if (!navigator.setAppBadge) return;
    void (count ? navigator.setAppBadge(count) : navigator.clearAppBadge()).catch(() => {});
  }, [count]);
  return null;
}
