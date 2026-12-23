import {
  AlertTriangle, Banknote, BarChart3, Bell, BookOpen, Bot, Box, Building2, CalendarDays, CalendarX2, ChartColumn, ClipboardCheck, Clock, FileText, FolderOpen, HardHat, History, Info, Landmark, LayoutGrid, Link2, ListChecks, Mail, MapPinned,
  Megaphone, MessageSquare, Package, PenLine, Plus, QrCode, Receipt, Ruler, Scale, Send, Settings, ShieldCheck, Sparkles, Target, Trash2, Truck, Upload, UserRound, Users, UsersRound, Zap, type LucideIcon,
} from "lucide-react";

/** Icône et couleur d'une carte d'après son titre : un même sujet garde le même repère sur toutes les pages. La première règle qui correspond gagne. */
const RULES: [RegExp, LucideIcon, string][] = [
  [/^(supprimer|effacer|zone sensible|fermer l'|fermeture|refuser|cette personne a quitté)/i, Trash2, "#9a4a42"],
  [/^alerte|à vérifier|fuite/i, AlertTriangle, "#9a4a42"],
  [/^(import|charger)/i, Upload, "#5b6573"],
  [/^(modifier|corriger|noter|notes)/i, PenLine, "#5b6573"],
  [/défaut|contrôle|qualité/i, ClipboardCheck, "#3e7368"],
  [/absence|absent/i, CalendarX2, "#9a4a42"],
  [/automatiquement|automatique|relances/i, Zap, "#8a6d2f"],
  [/projection|assistant|mémoire/i, Sparkles, "#5f5a8a"],
  [/agent|\bIA\b|mission|autonomie|programmées/i, Bot, "#5f5a8a"],
  [/terrain|parcelle|urbanisme|étude/i, MapPinned, "#8a6a4a"],
  [/qr/i, QrCode, "#5b6573"],
  [/plan\b|plans|maquette|3d/i, Box, "#4a6b94"],
  [/envoyer|envoi|émettre|mise en ligne|diffusion|à remettre/i, Send, "#3f5f8a"],
  [/publicit|campagne|annonce/i, Megaphone, "#83566a"],
  [/prospect|cherchez/i, Target, "#83566a"],
  [/rentabilité|marge|facturé, encaissé|coûts|comparaison/i, ChartColumn, "#3f7a5a"],
  [/scénario|simulation/i, Scale, "#3e6f6a"],
  [/relevé|trésorerie|plafond|dépense/i, Banknote, "#8a6a4a"],
  [/facture|facturer|avoir|formule/i, Receipt, "#3f7a5a"],
  [/devis|variante|lignes|ouvrages|métré/i, FileText, "#3f6585"],
  [/prix|tarif|grille/i, Ruler, "#3f6585"],
  [/commande|livraison|fournisseur/i, Truck, "#8a6a4a"],
  [/article|stock|mouvement/i, Package, "#8a6a4a"],
  [/tâche|décision|valider|progression|récapitulatif|suivi|statut/i, ListChecks, "#9a5f3e"],
  [/heure|pointage|semaine/i, Clock, "#5f5a8a"],
  [/rendez-vous|créneau|calendrier/i, CalendarDays, "#4f5b8a"],
  [/chantier|affectation/i, HardHat, "#9a5f3e"],
  [/équipe|intervenant|membres|salarié/i, UsersRound, "#3e7368"],
  [/historique|dernier|registre|durée/i, History, "#5b6573"],
  [/conversation|commentaire|écrit|résultats/i, MessageSquare, "#3f5f8a"],
  [/notification/i, Bell, "#9a4a42"],
  [/support|demande/i, Mail, "#3f6f8a"],
  [/exception|accord|accès|sécurité|données/i, ShieldCheck, "#3e7368"],
  [/portail|connex/i, Link2, "#3e6f78"],
  [/document|fichier/i, FolderOpen, "#8a6d2f"],
  [/mentions|légal/i, Landmark, "#5b6573"],
  [/module/i, LayoutGrid, "#4f5b8a"],
  [/entreprise|métiers/i, Building2, "#3f5f8a"],
  [/client/i, Users, "#3e6f78"],
  [/fiche/i, UserRound, "#3e6f78"],
  [/réglage/i, Settings, "#5b6573"],
  [/commencer/i, BookOpen, "#3f5f8a"],
  [/actions/i, Zap, "#8a6d2f"],
  [/^(nouve|ajouter|enregistrer)/i, Plus, "#3f5f8a"],
  [/mois|période/i, BarChart3, "#3f7a5a"],
];

export function cardIcon(title: string): { icon: React.ReactNode; color: string } {
  const [, Icon, color] = RULES.find(([r]) => r.test(title)) ?? [null, Info, "#3f5f8a"];
  return { icon: <Icon size={17} />, color };
}
