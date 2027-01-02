# Assistant IA et agents

## Principe
Le chatbot est un centre de commande : chaque action passe par un outil (`src/server/ai/tools.ts`), qui appelle un service métier. Aucun accès direct à la base.

## Outils
Lecture (18) : tableau de bord, recherche clients/chantiers, disponibilités, tâches, prix, devis, factures, rentabilité, synthèse, trésorerie, simulation de décalage, alertes, automatisations.
Écriture (≈24) : créer/modifier clients, chantiers, tâches, devis, factures, salariés, absences, dépenses, paiements, affectations, décalages, événements chantier, automatisations, mémoire.
Modules ajoutés au lot 2 : documents (recherche, lien PDF), pointage (lecture, saisie, validation), messagerie (message à l'équipe), stock et achats (lecture, mouvements, commandes).
Sensibles : suppression de chantier, émission de facture, avoir, relance externe, message au client, envoi de commande au fournisseur. Toujours confirmées. Seule exception : les envois automatiques activés par le patron (D-062), que l'IA ne déclenche jamais.

Métiers du BTP (T-080) : métrés (calcul par formules, devis depuis un métré), variantes de devis, prévision de retard et de coût, charge des équipes, planning automatique d'un chantier, défauts et contrôle de photo.

## Contrôle qualité par photo
`src/server/ai/inspect.ts` : le modèle `deep` regarde une photo de chantier et propose des défauts (endroit, gravité, position). Ils restent « à confirmer » par une personne : l'IA ne crée ni tâche ni réserve seule, et ne donne pas d'avis sur la structure. Contrôle automatique des nouvelles photos désactivé par défaut (`autoInspectPhotos`), soumis au budget IA (D-014). Vérifié avec un faux modèle seulement.

## Plans, avancement, terrain, projections (T-081)
`ai/vision.ts` porte l'appel commun (droits, budget, réponse structurée). `ai/plan.ts` relève des cotes, le calcul reste dans `lib/takeoff.ts` et chaque ouvrage garde un champ `check` qui bloque le devis. `ai/progress.ts` propose un avancement, appliqué par `services/progress.ts` après accord. `ai/render.ts` crée des images (Gemini) seulement si `GEMINI_API_KEY` est défini. `confirm_progress` et `create_project_renders` sont toujours confirmés.

## Autonomie
| Niveau | Comportement |
|---|---|
| 1 | Suggère seulement |
| 2 | Prépare l'action, l'utilisateur valide (`ai_pending_actions`) |
| 3 | Exécute et rend compte |

Défaut : 3 en conversation, 2 en arrière-plan, réglable par module dans Paramètres. Les outils sensibles demandent toujours validation.

## Fournisseurs
- `AI_PROVIDER=anthropic` (défaut) : SDK officiel, réflexion adaptative, bascule serveur en cas de refus (sauf Haiku), cache de prompt. Trois niveaux de modèle (D-011, `providers/index.ts`) :
  - `fast` → `claude-haiku-5-5`, effort bas : tri des messages de chantier, relances de factures et de devis, pointages oubliés, agents RH et surveillance ;
  - `standard` → `claude-sonnet-5-5`, effort moyen : assistant par défaut, agents commercial, financier, chantiers, achats, documents, relation client, administratif ;
  - `deep` → `claude-opus-5-5`, effort élevé : assistant quand le message parle de plans, photos, PDF, pièces jointes, analyses, simulations ou réorganisation ; agent planning ; analyse de dépassement de budget.
  Réglables par `AI_MODEL_FAST`, `AI_MODEL_STANDARD`, `AI_MODEL_DEEP` (`AI_MODEL` force un modèle unique).
- `AI_FAST_ROUTE=openai-compatible` (option) : le niveau `fast` passe d'abord par la passerelle `OPENAI_COMPAT_*` (OmniRoute), en lecture seule. Dès que le modèle veut modifier une donnée, ou si la passerelle échoue, la tâche est refaite entièrement sur Claude. Les écritures ne sont donc jamais confiées à un autre modèle.
- `AI_PROVIDER=openai-compatible` : toute passerelle compatible (OmniRoute, auto-hébergée). Pas de rotation de quotas.

Consommation enregistrée dans `ai_usage`.

## Mémoire et brief
`remember` enregistre des faits injectés dans le prompt (`services/ai-memory.ts`). Avec `user_id`, le fait ne vaut que pour son auteur ; sans, il est lu par l'assistant de toute l'équipe, et seule la direction peut l'écrire. Le brief quotidien est généré à l'heure configurée.

## Agents spécialisés et orchestrateur
Code : `src/server/ai/agents.ts` (missions, limites), `src/server/ai/orchestrator.ts`.

- 10 agents : administratif, commercial, financier, chantiers, planning, achats, RH, documents, relation client, surveillance. Chacun ne voit que ses outils d'écriture + les lectures communes ; un outil hors périmètre est refusé même si le modèle l'appelle.
- Ils agissent avec les permissions de l'utilisateur représenté : le patron pour les missions sur alerte, l'utilisateur lui-même pour une mission déléguée depuis le chat (`delegate_to_agent`).
- Demandes directes : réglage de l'entreprise (`autonomy.chat`), abaissé à « validation » pour les familles d'actions que la personne veut contrôler (`memberships.preferences.assistantTrust`, `lib/assistant-trust.ts`).
- Mode arrière-plan : leurs écritures passent par l'autonomie du module (défaut 2 = validation) ; les actions sensibles demandent toujours confirmation.
- Orchestrateur : enchaînements par type d'alerte (ex. retard de chantier : planning → chantiers → achats), chaque agent reçoit les conclusions des précédents ; une seule chaîne active par chantier (index unique partiel sur `agent_runs`) ; une alerte n'est traitée qu'une fois ; limite d'exécutions par 24 h réglable.
- Compte rendu envoyé en notification, historique et actions à valider sur la page Agents.
- Sans clé IA explicite, les agents d'arrière-plan ne tournent pas.
- Dessin et études (T-083) : `create_drawing` n'invente aucune dimension, `suggest_team_moves` ne modifie rien, `send_to_expert` est sensible (validation obligatoire).
- Vérifié avec un faux modèle compatible OpenAI : chaîne planning → achats, décalage mis en attente de validation, outil hors périmètre refusé.

## Assistants individuels
Le prompt système adapte les priorités au rôle (patron, administrateur, chef de chantier, ouvrier, sous-traitant). Les permissions restent appliquées par les outils.

## Rédaction
Les textes générés suivent les règles humanizer (pas de formules creuses, phrases directes) intégrées au prompt système.

## État
Non testé avec une vraie clé dans cet environnement.

## Agent commercial (prospection)
Outils : `list_prospects`, `prospect_stats` (lecture), `create_prospect`, `log_prospect_touch`, `set_prospect_status`, `draft_prospect_campaign` (écriture, selon l'autonomie « prospection »), `send_prospect_campaign` (sensible : confirmation obligatoire). Publicités : `list_ads` (lecture), `draft_ad`, `pause_ad` (écriture), `launch_ad` (sensible, montant recontrôlé). Annonces de travaux : `list_job_ads` (lecture), `write_job_ad_reply` (écriture), `send_job_ad_reply` (sensible, texte exact confirmé). Le texte d'une annonce est traité comme une donnée.
Avis Google : `list_google_reviews` (lecture), `write_google_review_reply` (écriture, rien de publié), `publish_google_review_reply` (sensible). La réponse automatique ne passe pas par l'agent : `services/reviews.ts` (D-055). Limite connue : un avis cité dans une conversation avec l'assistant y reste selon la durée réglée pour les conversations.
Réseaux de l'entreprise : `list_social_posts` (lecture), `draft_social_post` (écriture, rien de publié), `schedule_social_post` (sensible : texte exact, date et accord des personnes photographiées confirmés). Les textes rédigés depuis le formulaire passent par `ai/social.ts`, sans agent (D-063).
Règles : email en priorité ; les messages privés LinkedIn sont journalisés à la main (aucune API ne les permet) ; aucun scraping ; jamais d'identité inventée ; oppositions et consentement vérifiés côté serveur, pas seulement dans le prompt.


## Lecture croisée d'un chantier (T-103)
`ai/site-review.ts` compare jusqu'à 8 documents aux devis, métrés, commandes, tâches et messages. Citations vérifiées dans le texte, points toujours « à vérifier ». Automatique seulement si `autoReviewSites` est activé, une fois par jour et par chantier. `autonomyRoles` plafonne l'autonomie par rôle, sans jamais l'augmenter.

## Outils ajoutés (T-105)
Lecture : `materials_overview`, `handover_status`, `get_dispute`, `check_capacity`, `list_risks`, `list_regulations`. Écriture, selon l'autonomie : `compare_photos`, `compare_suppliers`, `declare_surplus`, `propose_surplus_transfer`, `record_waste`, `record_equipment`, `decide_risk`. La remise d'un dossier au client et l'export d'un litige n'ont volontairement pas d'outil : une personne les fait. Une citation introuvable ou une phrase sans élément à l'appui est écartée.

## « Montrer et dire » (T-107)
`ai/understand.ts` : une question par fiche (14 images, 2 PDF, texte Word, Excel, OpenDocument, CSV), réponse contrôlée (phrase citée retrouvée dans les propos, sinon retirée et confiance basse). Actions possibles : `create_task`, `set_task_status`, `report_site_event`, `report_defect`, `declare_zone_progress`, `note_placed_material`, `record_equipment`, `report_extra_work`, `send_site_message`, `declare_surplus`, toujours à valider par l'auteur, avec ses droits.
Outils ajoutés à l'assistant : `site_twin`, `building_passport` (lecture) ; `declare_zone_progress`, `note_placed_material`, `link_to_zone`, `add_building_event` (écriture, selon l'autonomie).

## Tout faire dans la conversation (T-177)
- Outils de conversation : `setup_status` (ce qui est relié et réglé), `offer_connection` (bouton pour relier), `offer_setting` (réglage avec « Valider »), `show_page` (vraie page de l'application, liste fermée), `show_3d`. Ils n'écrivent rien : seul l'appui de la personne relie ou règle, avec ses droits.
- `change_drawing` ajoute, déplace ou retire un meuble ; si le mur est pris, ce qui gêne change de mur (`makeRoom`).
- Retour de Gmail ou d'Outlook : la conversation se rouvre et une phrase fixe relance l'assistant. Un texte venu de l'adresse de la page n'est jamais envoyé à l'IA.
- « Pas maintenant » : sujet laissé de côté 30 jours. Messages spontanés : `services/nudges.ts`, sans appel à l'IA, tâche de fond `nudges`.
- Nouvelle connexion : l'ajouter à `linkViews`. Nouveau réglage : l'ajouter à `GUIDE` (`lib/guide.ts`), il devient réglable dans la conversation.
