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
- Antivirus sur les fichiers déposés (ClamAV ou service) à brancher.
- Campagne de tests d'intrusion finale avec Strix sur notre propre instance (voir TESTS.md).
