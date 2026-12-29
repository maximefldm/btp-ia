"use client";
import NextLink, { useLinkStatus } from "next/link";
import { useEffect, type ComponentProps } from "react";

/**
 * Lien de l'application, sans chargement d'avance. Toutes les pages dépendent de la personne connectée :
 * le chargement d'avance de Next.js n'apportait aucun contenu, mais coûtait une demande au serveur par lien visible
 * (51 à l'ouverture de l'accueil) et recommençait à chaque rafraîchissement.
 */
export default function Link({ prefetch = false, children, ...props }: ComponentProps<typeof NextLink>) {
  return (
    <NextLink prefetch={prefetch} {...props}>
      {children}
      <Waiting />
    </NextLink>
  );
}

/** Réseau lent : si la page demandée n'est pas là après 150 ms, une barre fine le montre en haut de l'écran (globals.css, data-loading). */
function Waiting() {
  const { pending } = useLinkStatus();
  useEffect(() => {
    if (!pending) return;
    const root = document.documentElement;
    const timer = setTimeout(() => root.setAttribute("data-loading", ""), 150);
    return () => {
      clearTimeout(timer);
      root.removeAttribute("data-loading");
    };
  }, [pending]);
  return null;
}
