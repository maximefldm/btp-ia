# RGPD

## Qui est responsable
- L'entreprise cliente est responsable de traitement pour ses clients, salariés et prospects. BTP IA est son sous-traitant (art. 28).
- L'éditeur est responsable de traitement pour ses propres clients (comptes, abonnements, support, prospection).

## Durées appliquées par `applyRetention` (chaque jour)
| Donnée | Défaut | Réglable |
|---|---|---|
| Position GPS des pointages | 60 jours (les heures restent) | 1 à 365 |
| Appels (transcriptions : clients, et collègues qui l'ont accepté) | 180 jours | 1 à 180 |
| Brief d'un appel entre collègues (résumé, décisions, tâches) | 1 an, avec l'appel | non |
| Emails, SMS, WhatsApp | 3 ans | 90 jours à 5 ans |
| Conversations avec l'assistant | 1 an après le dernier message | 7 jours à 3 ans |
| Notifications, briefs, exécutions d'agents et d'automatisations | 1 an | non |
| Appels entre collègues (qui, quand, durée ; jamais le son) | 1 an | non |
| Adresse IP du journal | 1 an | non |
| Journal d'activité, événements | 3 ans | non |
| Dossiers transmis aux bureaux d'études | 3 ans (lien coupé après 30 jours) | non |
| Prospects sans contact | 3 ans (`purgeStaleProspects`) | non |
| Corbeille des documents | 30 jours (`DOCUMENT_RETENTION_DAYS`) | variable |

Non purgés automatiquement : clients, chantiers, documents, pointages, messagerie interne (dont une position partagée dans un message), mémoire de l'assistant.

## Appels entre collègues mis par écrit (T-168, D-086)
- Droit : enregistrer des paroles privées sans accord est puni par l'article 226-1 du code pénal ; un dispositif qui collecte des données sur un salarié doit lui être annoncé avant (code du travail, L. 1222-4) ; à partir de 50 salariés, le CSE est consulté. La CNIL interdit l'enregistrement permanent des appels des salariés et recommande 6 mois au plus pour les enregistrements, 1 an pour les documents d'analyse ([page de la CNIL](https://www.cnil.fr/fr/lecoute-et-lenregistrement-des-appels-sur-le-lieu-de-travail), signalée par elle comme en cours de mise à jour). Au 31/12/2026, nous n'avons pas trouvé de recommandation de la CNIL propre à la transcription par IA : à relire quand elle paraîtra.
- Base légale : intérêt légitime de l'entreprise. L'accord demandé à chaque appel est une garantie de plus, pas la base : un salarié n'est pas toujours libre face à son employeur. D'où un refus sans justification, définitif pour l'appel, et jamais signalé à la direction.
- Ce que fait l'application : rien n'est transcrit avant les deux accords, chaque téléphone ne transcrit que son propre micro, arrêt possible par chacun, son oublié après transcription, texte et brief lus par les deux personnes seulement, effaçables par l'une ou l'autre, aucun jugement sur le travail ni l'humeur, santé et vie privée écartées du brief.
- À faire par chaque entreprise : remettre le modèle d'information aux salariés (Paramètres > Données personnelles). Le patron peut couper la fonction au même endroit.
- Appels pris par l'agent vocal : l'accueil annonce la transcription et le résumé.

## Effacement
- Client : `eraseClient`. Les signatures en ligne non finies sont effacées, la preuve d'un devis signé est gardée avec le contrat (nom, email ou téléphone, adresse IP, appareil, dessin). Les photos et documents de ses chantiers, la messagerie interne et les conversations IA qui le citent ne sont pas triés automatiquement.
- Ancien salarié : `eraseWorker` (nom et heures gardés).
- Compte personnel : `deleteMyAccount`. Entreprise : `requestClosure`, puis `eraseClosedCompanies` après 30 jours.
- Compte arrêté (essai ou abonnement fini, vente ouverte) : `expireCompanies` prévient le patron par email à 11 mois et programme la même fermeture à 12 mois, 31 jours au moins après l'email. Sans email parti, rien n'est effacé. Un abonnement ou un essai prolongé l'annule. Jamais les comptes sans fin d'essai.
- Les sauvegardes de l'hébergeur gardent les données effacées jusqu'à leur expiration.

## Prestataires (vérifié le 2026-12-22)
| Prestataire | Contrat de sous-traitance | Point d'attention |
|---|---|---|
| Supabase | Proposé, à demander ou consulter sur supabase.com/legal/dpa | Base en eu-west-1 (Irlande). Sauvegardes quotidiennes avec l'offre Pro ; les fichiers n'y sont pas inclus |
| Cloudflare (appels entre collègues) | À accepter à la création du compte | Relais des appels : voit l'adresse IP et des paquets chiffrés, jamais la conversation. Société américaine, réseau mondial |
| Vercel | S'applique aux offres Pro et Enterprise ; Hobby n'est pas cité | Société américaine, clauses contractuelles types. L'app est encore sur Hobby |
| Anthropic (API) | Inclus dans les conditions commerciales | Pas d'entraînement sur les données. API directe : traitement « us » ou « global », pas d'option Europe. Europe possible via AWS Bedrock ou Google Cloud. Un abonnement Claude Max ne peut pas alimenter l'application |
| Google (Gemini API) | Inclus pour les services payants | Dans l'EEE, services payants obligatoires. Données possibles dans tout pays où Google est présent |
| Mistral (transcription) | À accepter dans la console | Serveur européen `api.eu.mistral.ai` par défaut : disponibilité du modèle à vérifier à l'activation. Désactiver l'entraînement sur les données dans la console ; conservation possible 30 jours contre les abus, « rétention zéro » sur demande |
| ElevenLabs (voix de l'assistant) | À accepter à l'ouverture du compte | Reçoit le texte des réponses lues à voix haute, et la voix des utilisateurs et des messages vocaux si Mistral n'est pas activé. Société américaine : transfert hors UE à encadrer, serveur européen et absence de conservation réservés aux contrats Entreprise. Désactiver l'entraînement dans le compte. Préférer Mistral pour la transcription |
| Telnyx (téléphone, SMS, WhatsApp) | À vérifier avant activation | Enregistrement et conservation des conversations coupés dans les réglages de l'assistant. Reçoit le Kbis et le justificatif d'adresse de l'entreprise pour attribuer un numéro ; l'app ne les garde pas |
| Resend, Stripe, Meta | À vérifier avant activation | |

## En cas de fuite
1. Couper : désactiver le compte touché, révoquer ses sessions, changer la clé concernée (`APP_SECRET`, base, API). Changer `APP_SECRET` rend illisibles les secrets chiffrés (2FA, connexions).
2. Constater : qui, quelles données, combien de personnes, depuis quand (journal d'activité, journaux Vercel et Supabase). Noter l'heure de découverte.
3. Prévenir les entreprises clientes touchées dans les meilleurs délais, avec ces éléments : c'est à elles de notifier la CNIL sous 72 heures s'il y a un risque. L'éditeur notifie lui-même pour les données dont il est responsable.
4. Inscrire l'incident au registre des violations, même sans notification.

## Appareils connectés (T-104)

Information des personnes à confirmer avant toute caméra, balise ou appareil porté. Heures de collecte réglables. Position d'une personne gardée seulement avec une alerte. Positions effacées selon la durée « position » (60 jours par défaut), relevés après un an, photos comme les documents du chantier.

## Vente d'appareils (T-109)

Adresse de livraison et téléphone demandés au paiement, donnés au fournisseur et au transporteur pour livrer. Effacés avec l'entreprise. La vente (nom de l'entreprise, produit, montants) reste gardée comme pièce comptable. Carte bancaire : chez Stripe seulement.

## Paiements (T-126)

Un paiement enregistré ne se modifie ni ne s'efface tant que l'entreprise est cliente : obligation fiscale (six ans, LPF art. L102 B). Il part avec la fermeture complète de l'entreprise, prévenue de télécharger son Journal des paiements avant.

## Envois automatiques (T-128)

`auto_messages` contient l'adresse et le texte des messages partis seuls. Conservés un an, effacés avec la fiche du client ou du sous-traitant, présents dans l'export de l'entreprise.
