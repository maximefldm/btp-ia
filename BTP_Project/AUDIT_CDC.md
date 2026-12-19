# Relecture du cahier des charges contre le code (19/12/2026)

Chaque section du cahier a été relue et comparée au code. Les écarts qui pouvaient être comblés sans compte extérieur ont été codés le même jour (T-064 à T-070). Ce qui reste figure en bas, avec la raison.

## État par section

| § | Sujet | État |
|---|---|---|
| 2 | Interconnexion, chantier au centre | Fait. Fiche chantier complète. Les déclencheurs d'automatisation sont maintenant alignés sur les événements réellement émis (T-065) |
| 3 | Chatbot centre de commande | Fait (≈ 90 outils, mêmes services que l'interface). Ajouts : rendez-vous, créneaux, classement de documents (T-064, T-067) |
| 4 | IA proactive | Fait : surveillance, alertes groupées et refermées. Ajout : dépenses inhabituelles (T-065) |
| 5 | Mémoire | Fait (consultable et supprimable) |
| 6, 8 | Imprévus, conversations → actions | Messages de chantier analysés par l'agent chantier, actions toujours à valider (T-070). Emails, WhatsApp et téléphone : voir « Reste » |
| 7 | Directeur financier | Fait. Ajouts : rapports hebdomadaire et mensuel, raccourcis de période (T-070), rapprochement bancaire (T-063) |
| 8.2 | Brief quotidien | Fait. Ajouts : rendez-vous et livraisons du jour (T-064) |
| 9 | Centre de contrôle | Fait. Personnalisable par utilisateur, nouveaux blocs (T-069) |
| 10 | Simulations | Fait |
| 11 | Tâches en arrière-plan | Fait. Consultables et suspendables (T-070) |
| 12, 13 | Autonomie, 10 agents, orchestrateur | Fait |
| 14 | Automatisations | Fait. Éditeur visuel sans code ajouté (T-066) |
| 15 | Onboarding | Fait (conversationnel, import CSV, vocal) |
| 15.2 | Adaptation par entreprise | Modules activables ajoutés (T-069) |
| 16 | 13 modules | Tous présents. Ajouts : calendrier et rendez-vous (T-064), annotation photo et classement automatique (T-067), recherche, vocal et adresses GPS en messagerie (T-068), QR matériel (T-062) |
| 17 | Base de prix, devis intelligents | Fait (tarifs fournisseurs, devis depuis photos et plans) |
| 18 | Prospection | Email fait. LinkedIn, WhatsApp et réseaux : voir « Reste » |
| 19, 20 | Permissions 7 niveaux, multi-entreprises | Fait |
| 21 | Hors ligne | Fait côté web (Terrain). Applications natives : voir « Reste » |
| 23 | Sécurité, RGPD | Fait. Sauvegardes immuables : voir « Reste » |
| 25 | Notifications | Fait (application, téléphone, email, plages horaires) |
| 31 | Administration SaaS | Fait |

## Reste (ne peut pas être terminé sans vous)

1. **Clé IA (Anthropic)** : rien n'a encore tourné avec un vrai modèle. Il faudra revalider l'assistant, les agents et l'analyse des messages, puis corriger.
2. **LinkedIn, WhatsApp, Instagram, Facebook, X** (prospection et publications programmées) : il faut des comptes développeur et l'accord de chaque plateforme.
3. **Lecture des emails entrants** : il faut choisir la boîte (Gmail, Outlook ou IMAP) et autoriser l'accès.
4. **Agent téléphonique** : il faut un opérateur de téléphonie (numéro, API voix).
5. **Facture électronique** : il faut choisir une plateforme agréée et s'y raccorder (le Factur-X est déjà généré et validé). La validation veraPDF reste à faire.
6. **Applications iPhone et Android** : Capacitor est prêt, mais la génération demande Xcode, le SDK Android et les comptes Apple et Google.
7. **Clés des services** : email d'envoi, Stripe, notifications push (VAPID), antivirus ClamAV, stockage S3 avec verrouillage des objets pour des sauvegardes immuables.
8. **Tests complets et tests d'intrusion (Strix)** : prévus de votre côté.
