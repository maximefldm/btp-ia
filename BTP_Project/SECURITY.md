# Sécurité

## En place
- Isolation des entreprises par RLS PostgreSQL FORCE (48 tables).
- Permissions vérifiées côté serveur à chaque service ; champs sensibles masqués.
- Mots de passe argon2id ; sessions par jeton aléatoire stocké haché (SHA-256), cookie httpOnly, SameSite=Lax, Secure en production, durée 14 jours.
- Double authentification facultative (application de codes TOTP, secret chiffré AES-256-GCM), à activer ou couper dans Paramètres > Sécurité du compte (D-083, décision de FLORENCE du 31/12). Elle n'est imposée qu'à l'administration SaaS (`/admin`). Aucun code sur un nouvel appareil. Conséquence : un mot de passe volé suffit pour entrer, d'où les limites d'essais et le verrouillage temporaire.
- `getCtx` (exports, PDF, documents, assistant) refuse comme les pages une session dont le code n'est pas encore donné, chez ceux qui ont activé la double authentification.
- Changer de mot de passe déconnecte les autres appareils. Décocher « En activité » sur une fiche coupe l'accès : compte désactivé, sessions, invitations et notifications supprimées ; le retour passe par une nouvelle invitation.
- Comptes rendus des agents : réservés à la direction, plus les missions que la personne a confiées elle-même.
- Mémoire de l'assistant : personnelle ou partagée. Seule la direction écrit une règle partagée (et le responsable d'un chantier, pour ce chantier).
- Validation zod de toutes les entrées.
- Journal d'audit append-only (trigger).
- Factures émises protégées par trigger.
- En-têtes : X-Frame-Options SAMEORIGIN (l'assistant affiche nos propres pages dans la conversation), nosniff, Referrer-Policy, Permissions-Policy ; `poweredByHeader` désactivé.
- Chat : contrôle d'origine, permission `ai.use`, limite de débit.
- Server actions Next.js : protection CSRF native (origine). Taille maximale d'envoi 26 Mo.
- Fichiers : type déterminé sur les premiers octets (le type annoncé est ignoré), liste blanche (PDF, images, DWG, Office), clé de stockage générée par le serveur, téléchargement uniquement via `/api/documents/<id>` après contrôle d'accès, `Content-Disposition` attachment hors images/PDF, CSP `sandbox`, `nosniff`, aucune URL publique.
- Paramètres entreprise validés par zod (SIRET, IBAN, préfixes).

- Portail client : le rôle client ne voit que ses fiches (lien `portal_membership_id`), jamais les coûts ni marges ; pages internes redirigées ou refusées.
- Erreurs de rendu : page neutre sans détail technique.

## Points ouverts
- CSP stricte à ajouter.
- Limite de tentatives de connexion par compte et verrouillage.
- Rotation de `APP_SECRET` (rechiffrement des secrets TOTP).
- Fichiers orphelins si la transaction échoue après l'écriture du fichier : purge à prévoir.
- Antivirus : chaque dépôt est analysé par ClamAV (INSTREAM) avant stockage ; fichier infecté refusé et journalisé ; `CLAMAV_REQUIRED=1` en production refuse les dépôts si l’analyse est impossible.
- Campagne de tests d'intrusion finale avec Strix sur notre propre instance (voir TESTS.md).

## Administration SaaS

- Espace `/admin` réservé aux comptes `is_platform_admin` (attribués par `npm run platform:admin -- email`), 2FA obligatoire. Les autres comptes reçoivent une 404.
- L'admin voit l'usage (membres, chantiers, stockage, jetons IA) et les contacts des patrons, jamais les données métier par défaut.
- Accès support : demandé par l'admin avec un motif et une durée (1 à 72 h), accordé ou refusé par le patron, révocable à tout moment, en lecture seule. IBAN masqué même pendant l'accès.
- Chaque action admin (suspension, abonnement, réponse, demande, consultation) est inscrite au journal d'audit de l'entreprise avec l'acteur `platform_admin` et l'IP.
- Entreprise suspendue : plus d'accès pour ses membres (page `/suspended`), agents, automatisations et brief arrêtés ; données conservées.
- Plafonds de formule appliqués côté serveur : invitations (clients du portail non comptés), envoi de fichiers, assistant et agents IA.

## Protections ajoutées (T-040)
- **CSP stricte** (`src/proxy.ts`) : nonce par requête et `strict-dynamic` pour les scripts, `frame-ancestors 'self'` (aucun autre site ne peut encadrer l'application), `form-action 'self'`, `object-src 'none'`, `connect-src 'self'`. `upgrade-insecure-requests` dès que `APP_URL` est en HTTPS. Les routes `/api/documents` gardent leur propre CSP (bac à sable).
- **Limite de débit partagée** en PostgreSQL (`rate_limits`, clés hachées SHA-256) : valable avec plusieurs instances. Connexion : 8 essais / 15 min par email et IP, 40 par IP ; 2FA : 6 / 15 min ; inscription : 5 / h par IP ; code de vérification de l'email : 6 envois / h par compte et par adresse, 6 essais par code, empreinte seule gardée ; recherche d'entreprise avant inscription : 80 / 10 min par IP ; IA : 30 / min ; synchronisation : 60 / min.
- **Verrouillage de compte** : 10 échecs consécutifs bloquent le compte 15 minutes, même avec le bon mot de passe ; remise à zéro à la connexion réussie. Le hachage est toujours calculé (pas de fuite par le temps de réponse).
- Le worker purge chaque heure les compteurs et les sessions expirés.

## Limites, budgets et accord de contact (T-077)
- **Débit** (`server/lib/limits.ts`) : chaque route d'API et chaque action serveur a une limite par utilisateur ou par IP, réponse 429. Webhooks limités avant la vérification de signature.
- **Budget IA** (`server/ai/budget.ts`) : quota de jetons de la formule (2 millions sans formule), puis `AI_BUDGET_DAILY_USD` et `AI_BUDGET_MONTHLY_USD`, vérifiés avant chaque appel. Modèle inconnu compté au prix fort. Les tarifs sont dans `PRICES` : les mettre à jour quand un modèle change.
- **Envois** : `SMS_DAILY_LIMIT`, `WHATSAPP_DAILY_LIMIT`, `EMAIL_DAILY_LIMIT`, `CALL_DAILY_LIMIT`, par entreprise et par 24 h. WhatsApp a aussi un plafond par mois (reçus et envoyés), réglable par formule dans l'administration, sinon `WHATSAPP_MONTHLY_LIMIT` (3 000).
- **Boucles** : chaque événement porte la chaîne des automatisations traversées ; une automatisation ne se redéclenche pas elle-même, 5 au maximum en cascade, 500 exécutions par jour puis désactivation. Un seul passage d'arrière-plan à la fois.
- **Accord et STOP** (`server/services/contacts.ts`) : `contact_permissions` garde la décision, la date et la source, avec une empreinte de l'adresse. Tout nouvel envoi doit passer par `sendEmail` (avec `companyId`) ou `assertCanReply`.
- **RLS** : toutes les tables à `company_id` sont bornées à l'entreprise. `memberships`, `invitations`, `sessions`, `billing_events` et `companies` le sont aussi dès que l'entreprise est connue (migration 0040) ; hors transaction bornée (connexion, invitation), elles sont lues par jeton ou par personne. `users`, `plans` et `rate_limits` sont communs à toutes les entreprises.
- **À régler chez les prestataires** : pare-feu Vercel, plafond de dépense Vercel (Pro), plafond mensuel dans la console Anthropic, solde prépayé Telnyx sans recharge automatique.

## Données personnelles (T-082)
- Détail, durées et conduite en cas de fuite : RGPD.md.
- `app.erase = 'on'` lève les protections des factures émises et du journal, le temps d'une transaction. À n'utiliser que dans `services/privacy.ts`.
- Une nouvelle table avec `company_id` est effacée à la fermeture et exportée sans rien faire. Si elle contient des données d'une personne, l'ajouter à `eraseClient` ou `eraseWorker`, et à `applyRetention` si elle grossit avec le temps.
- **Avant le premier vrai client** : ne pas régler `BTP_ALLOW_NO_MFA` (il ouvrirait `/admin` sans double authentification), supprimer le compte de démonstration ou changer son mot de passe public, renseigner `DATABASE_CA_CERT` (certificat de la base vérifié), brancher un stockage S3 privé dans l'Union européenne.

## Signature des devis
- Le lien de signature porte une empreinte HMAC calculée avec `APP_SECRET` : il ne se devine pas et ne donne accès qu'à un devis. Il ouvre le devis sans compte, il se transmet donc comme un courrier.
- Code à 6 chiffres haché, valable 10 minutes, 5 essais, 6 envois par heure. Il vaut pour la version exacte du devis affichée.
- Le PDF signé porte un cachet PKCS#7 (RSA, SHA-256) qui interdit toute modification. La clé est créée à la première signature et chiffrée avec `APP_SECRET`.
- **Ne jamais changer `APP_SECRET` en production** : les liens déjà envoyés cesseraient de marcher et la clé du cachet serait illisible.
- Le certificat est le nôtre : un lecteur de PDF voit qu'un document a été modifié, mais affiche un auteur non reconnu.
- Effacement d'un client : les signatures jamais finies partent, celles qui prouvent un contrat restent. L'export de l'entreprise contient les preuves sans les PDF.

## Entrée des appareils (T-104)

`POST /api/connect/ingest` : clé par appareil (empreinte SHA-256 en base, montrée une fois, révocable), jamais dans l'adresse. Limites de débit par adresse et par appareil, 512 Ko de JSON ou 4 Mo d'image. Un appareil relayé inconnu reste « à identifier » et ses données sont jetées. Aucune commande n'est envoyée à un appareil.

## Fiches citées et montants limités (T-113)

- Une clé étrangère ne suffit pas : PostgreSQL la vérifie sans RLS. Toute fiche citée par son identifiant dans une création ou une modification passe par `assertRefs` (`services/_base.ts`) ou un contrôle équivalent.
- Droit « finances » limité à ses chantiers : bilan, séries mensuelles, impayés et devis en attente ne comptent que ces chantiers. Simulations, banque et alertes d'entreprise demandent la portée « tous ».
- Toute lecture de `documents` pour une personne passe par `visibleDocumentScope` (chantiers, partage et montants), ou au moins par `moneyScope`.

## Données gardées sur l'appareil (T-154)
Chiffrées par compte avec une clé non exportable, limitées aux droits de la personne, effacées après 7 jours sans contact, à la déconnexion, à la coupure d'accès ou après 10 codes faux. Le code de l'appareil est facultatif. Un appareil volé, déverrouillé et sans code reste lisible jusqu'à ce qu'il retrouve du réseau, 7 jours au plus. Détail : `OFFLINE_SYNC.md`.
