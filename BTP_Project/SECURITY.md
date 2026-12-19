# Sécurité

## En place
- Isolation des entreprises par RLS PostgreSQL FORCE (48 tables).
- Permissions vérifiées côté serveur à chaque service ; champs sensibles masqués.
- Mots de passe argon2id ; sessions par jeton aléatoire stocké haché (SHA-256), cookie httpOnly, SameSite=Lax, Secure en production, durée 14 jours.
- 2FA TOTP, obligatoire pour patron et administrateur ; secret chiffré AES-256-GCM.
- Validation zod de toutes les entrées.
- Journal d'audit append-only (trigger).
- Factures émises protégées par trigger.
- En-têtes : X-Frame-Options DENY, nosniff, Referrer-Policy, Permissions-Policy ; `poweredByHeader` désactivé.
- Chat : contrôle d'origine, permission `ai.use`, limite de débit.
- Server actions Next.js : protection CSRF native (origine). Taille maximale d'envoi 26 Mo.
- Fichiers : type déterminé sur les premiers octets (le type annoncé est ignoré), liste blanche (PDF, images, DWG, Office), clé de stockage générée par le serveur, téléchargement uniquement via `/api/documents/<id>` après contrôle d'accès, `Content-Disposition` attachment hors images/PDF, CSP `sandbox`, `nosniff`, aucune URL publique.
- Paramètres entreprise validés par zod (SIRET, IBAN, préfixes).

- Portail client : le rôle client ne voit que ses fiches (lien `portal_membership_id`), jamais les coûts ni marges ; pages internes redirigées ou refusées.
- Erreurs de rendu : page neutre sans détail technique.

## Points ouverts
- Limite de débit en mémoire : à remplacer par Redis/Postgres en multi-instance.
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
- **CSP stricte** (`src/proxy.ts`) : nonce par requête et `strict-dynamic` pour les scripts, `frame-ancestors 'none'`, `form-action 'self'`, `object-src 'none'`, `connect-src 'self'`. `upgrade-insecure-requests` dès que `APP_URL` est en HTTPS. Les routes `/api/documents` gardent leur propre CSP (bac à sable).
- **Limite de débit partagée** en PostgreSQL (`rate_limits`, clés hachées SHA-256) : valable avec plusieurs instances. Connexion : 8 essais / 15 min par email et IP, 40 par IP ; 2FA : 6 / 15 min ; inscription : 5 / h par IP ; IA : 30 / min ; synchronisation : 60 / min.
- **Verrouillage de compte** : 10 échecs consécutifs bloquent le compte 15 minutes, même avec le bon mot de passe ; remise à zéro à la connexion réussie. Le hachage est toujours calculé (pas de fuite par le temps de réponse).
- Le worker purge chaque heure les compteurs et les sessions expirés.

