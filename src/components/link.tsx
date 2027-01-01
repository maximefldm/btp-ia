"use client";
import NextLink, { useLinkStatus } from "next/link";
import { useEffect, useRef, useState, type ComponentProps } from "react";

/**
 * Lien de l'application. Rien n'est chargé d'avance à l'affichage (51 demandes au serveur à l'ouverture de l'accueil sinon, T-120) :
 * la page se prépare quand la souris s'arrête sur le lien ou que le doigt s'y pose.
 */
export default function Link({ prefetch, children, onPointerEnter, onPointerLeave, onPointerDown, ...props }: ComponentProps<typeof NextLink>) {
  const [near, setNear] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);
  return (
    <NextLink
      prefetch={prefetch ?? near}
      onPointerEnter={(e) => { onPointerEnter?.(e); if (e.pointerType === "mouse") timer.current = setTimeout(() => setNear(true), 90); }}
      onPointerLeave={(e) => { onPointerLeave?.(e); clearTimeout(timer.current); setNear(false); }}
      onPointerDown={(e) => { onPointerDown?.(e); if (e.button === 0) setNear(true); }}
      {...props}
    >
      {children}
      <Waiting />
    </NextLink>
  );
}

/** Page demandée pas encore là après 120 ms : la page en cours laisse place à un écran d'attente (globals.css, data-loading). */
function Waiting() {
  const { pending } = useLinkStatus();
  useEffect(() => {
    if (!pending) return;
    const root = document.documentElement;
    const timer = setTimeout(() => root.setAttribute("data-loading", ""), 120);
    return () => {
      clearTimeout(timer);
      root.removeAttribute("data-loading");
    };
  }, [pending]);
  return null;
}
