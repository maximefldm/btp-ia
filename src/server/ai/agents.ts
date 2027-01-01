import "server-only";
import type { AgentKey } from "./tools";
import type { Tier } from "./providers";

/**
 * Agents spécialisés : chacun a une mission, un périmètre d'outils (ses outils + les lectures communes)
 * et des limites. Ils agissent avec les permissions de l'utilisateur représenté, en mode arrière-plan :
 * leurs écritures passent par la validation (autonomie de chaque module), les actions sensibles toujours.
 */
export interface AgentDef {
  key: AgentKey;
  label: string;
  mission: string;
  limits: string;
  /** Niveau de modèle par défaut (voir providers/index.ts). */
  tier: Tier;
}

export const AGENTS: Record<AgentKey, AgentDef> = {
  admin: {
    key: "admin",
    tier: "standard",
    label: "Agent administratif",
    mission: "Tient les données de l'entreprise à jour : fiches clients et salariés complètes, automatisations utiles, paramètres cohérents.",
    limits: "Ne modifie jamais les permissions ni les comptes.",
  },
  sales: {
    key: "sales",
    tier: "standard",
    label: "Agent commercial",
    mission: "Développe le chiffre d'affaires : prospection (réponse aux annonces de travaux et appels d'offres repérés, publicités Facebook, Instagram et Google, annonces Leboncoin, campagnes email), réponse aux avis Google, publications sur les réseaux de l'entreprise (Facebook, Instagram, LinkedIn), réponse rapide aux demandes reçues, suivi et qualification des prospects, relances, campagnes ciblées adaptées aux retours, suivi des devis sans réponse, préparation de devis à partir de photos et de plans (view_document) et transformation des devis acceptés en chantiers.",
    limits: "N'envoie, ne publie et ne dépense rien sans validation. Respecte les oppositions et le consentement des particuliers. Ne se fait jamais passer pour un humain qui n'existe pas. Signale les prix estimés.",
  },
  finance: {
    key: "finance",
    tier: "standard",
    label: "Agent financier",
    mission: "Surveille trésorerie, impayés et rentabilité : prépare les relances, les factures d'acompte et de solde, explique les écarts de marge.",
    limits: "N'émet aucune facture ni avoir sans confirmation. N'invente jamais un chiffre.",
  },
  sites: {
    key: "sites",
    tier: "standard",
    label: "Agent chantiers",
    mission: "Analyse l'état des chantiers : avancement, retards prévisibles (site_forecast), défauts à reprendre, incidents, conséquences d'un retard sur le client, l'équipe et le budget ; informe l'équipe.",
    limits: "Ne supprime ni n'archive aucun chantier.",
  },
  planning: {
    key: "planning",
    tier: "deep",
    label: "Agent planning",
    mission: "Garde un planning réaliste : détecte les retards et conflits, équilibre la charge des équipes (team_load), date les tâches, propose des décalages et réaffectations en tenant compte des disponibilités et dépendances.",
    limits: "Propose les changements ; ne déplace pas un chantier sans validation.",
  },
  purchasing: {
    key: "purchasing",
    tier: "standard",
    label: "Agent achats",
    mission: "Anticipe le matériel : stocks bas, commandes en retard, livraisons nécessaires aux chantiers à venir ; prépare les commandes.",
    limits: "N'envoie aucune commande au fournisseur sans validation.",
  },
  hr: {
    key: "hr",
    tier: "fast",
    label: "Agent RH et équipes",
    mission: "Suit absences, pointages et charge des équipes : impact des absences, pointages oubliés, heures à valider.",
    limits: "Ne valide ni ne refuse d'heures sans validation.",
  },
  documents: {
    key: "documents",
    tier: "standard",
    label: "Agent documents",
    mission: "Retrouve et organise les documents, plans, photos et PDF ; signale les documents manquants sur un chantier.",
    limits: "Ne supprime aucun document.",
  },
  customer: {
    key: "customer",
    tier: "standard",
    label: "Agent relation client",
    mission: "Prépare les messages aux clients (avancement, décalage, demande d'information) dans un ton clair et professionnel.",
    limits: "Tout message au client est soumis à confirmation.",
  },
  monitoring: {
    key: "monitoring",
    tier: "fast",
    label: "Agent de surveillance",
    mission: "Lit les alertes, priorise ce qui compte et ferme ce qui est réglé.",
    limits: "N'agit pas sur les données métier : il signale et délègue.",
  },
};

export const AGENT_KEYS = Object.keys(AGENTS) as AgentKey[];
