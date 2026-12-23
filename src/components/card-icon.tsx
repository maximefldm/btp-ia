import {
  AlertTriangle, Banknote, BarChart3, Bell, BookOpen, Bot, Box, Building2, CalendarDays, CalendarX2, ChartColumn, ClipboardCheck, Clock, FileText, FolderOpen, HardHat, History, Info, Landmark, LayoutGrid, Link2, ListChecks, Mail, MapPinned,
  Megaphone, MessageSquare, Package, PenLine, Plus, QrCode, Receipt, Ruler, Scale, Send, Settings, ShieldCheck, Sparkles, Target, Trash2, Truck, Upload, UserRound, Users, UsersRound, Zap, type LucideIcon,
} from "lucide-react";

/** Icône d'une carte d'après son titre : un même sujet garde le même repère sur toutes les pages. La première règle qui correspond gagne. */
const RULES: [RegExp, LucideIcon][] = [
  [/^(supprimer|effacer|zone sensible|fermer l'|fermeture|refuser|cette personne a quitté)/i, Trash2],
  [/^alerte|à vérifier|fuite/i, AlertTriangle],
  [/^(import|charger)/i, Upload],
  [/^(modifier|corriger|noter|notes)/i, PenLine],
  [/défaut|contrôle|qualité/i, ClipboardCheck],
  [/absence|absent/i, CalendarX2],
  [/automatiquement|automatique|relances/i, Zap],
  [/projection|assistant|mémoire/i, Sparkles],
  [/agent|\bIA\b|mission|autonomie|programmées/i, Bot],
  [/terrain|parcelle|urbanisme|étude/i, MapPinned],
  [/qr/i, QrCode],
  [/plan\b|plans|maquette|3d/i, Box],
  [/envoyer|envoi|émettre|mise en ligne|diffusion|à remettre/i, Send],
  [/publicit|campagne|annonce/i, Megaphone],
  [/prospect|cherchez/i, Target],
  [/rentabilité|marge|facturé, encaissé|coûts|comparaison/i, ChartColumn],
  [/scénario|simulation/i, Scale],
  [/relevé|trésorerie|plafond|dépense/i, Banknote],
  [/facture|facturer|avoir|formule/i, Receipt],
  [/devis|variante|lignes|ouvrages|métré/i, FileText],
  [/prix|tarif|grille/i, Ruler],
  [/commande|livraison|fournisseur/i, Truck],
  [/article|stock|mouvement/i, Package],
  [/tâche|décision|valider|progression|récapitulatif|suivi|statut/i, ListChecks],
  [/heure|pointage|semaine/i, Clock],
  [/rendez-vous|créneau|calendrier/i, CalendarDays],
  [/chantier|affectation/i, HardHat],
  [/équipe|intervenant|membres|salarié/i, UsersRound],
  [/historique|dernier|registre|durée/i, History],
  [/conversation|commentaire|écrit|résultats/i, MessageSquare],
  [/notification/i, Bell],
  [/support|demande/i, Mail],
  [/exception|accord|accès|sécurité|données/i, ShieldCheck],
  [/portail|connex/i, Link2],
  [/document|fichier/i, FolderOpen],
  [/mentions|légal/i, Landmark],
  [/module/i, LayoutGrid],
  [/entreprise|métiers/i, Building2],
  [/client/i, Users],
  [/fiche/i, UserRound],
  [/réglage/i, Settings],
  [/commencer/i, BookOpen],
  [/actions/i, Zap],
  [/^(nouve|ajouter|enregistrer)/i, Plus],
  [/mois|période/i, BarChart3],
];

export function cardIcon(title: string) {
  const Icon = RULES.find(([r]) => r.test(title))?.[1] ?? Info;
  return <Icon size={17} />;
}
