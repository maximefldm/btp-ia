"use client";
import NextLink from "next/link";
import type { ComponentProps } from "react";

/**
 * Lien de l'application, sans chargement d'avance. Toutes les pages dépendent de la personne connectée :
 * le chargement d'avance de Next.js n'apportait aucun contenu, mais coûtait une demande au serveur par lien visible
 * (51 à l'ouverture de l'accueil) et recommençait à chaque rafraîchissement.
 */
export default function Link({ prefetch = false, ...props }: ComponentProps<typeof NextLink>) {
  return <NextLink prefetch={prefetch} {...props} />;
}
