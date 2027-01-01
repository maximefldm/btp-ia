# Déploiement

## Composants
- App Next.js (`npm run build && npm start`), plusieurs instances possibles.
- Worker (`npm run worker`), une instance (le verrouillage SKIP LOCKED permet d'en ajouter).
- PostgreSQL 16 managé, sauvegardes quotidiennes et PITR.
- Stockage objet compatible S3 (module Documents).

## Base de données
Deux rôles : un rôle de migration (propriétaire des tables, `DATABASE_MIGRATION_URL`) et un rôle applicatif sans `BYPASSRLS` (`DATABASE_URL`).

## Variables
Voir `.env.example`. Obligatoires : `DATABASE_URL`, `APP_SECRET` (32+ caractères aléatoires), `APP_URL`. IA : `ANTHROPIC_API_KEY` ou `OPENAI_COMPAT_*`. Email : `EMAIL_PROVIDER=resend`, `RESEND_API_KEY`, `EMAIL_FROM`. Ne jamais définir `BTP_ALLOW_NO_MFA` en production.

Inscription : dès que `EMAIL_PROVIDER=resend`, `RESEND_API_KEY` et `EMAIL_FROM` (domaine vérifié chez Resend) sont réglés, un code vérifie l'adresse des nouveaux comptes. Avant, personne n'est bloqué (D-073). Les mêmes réglages ouvrent « Mot de passe oublié » (`/login/oubli`).

Signature des devis : le code part par `EMAIL_PROVIDER` si le service est réglé (conseillé, l'entreprise ne peut pas lire le code), sinon par la boîte mail reliée de l'entreprise, ce que le dossier de preuve mentionne. Sans l'un ni l'autre, le client ne peut pas signer en ligne. Ne jamais changer `APP_SECRET` après la mise en service.

## Adresse de l'application : app.btpia.eu (D-095)
Bascule préparée, à faire dans cet ordre. `https://btp-pro-liard.vercel.app` reste branchée et continue de marcher : même application, mêmes données, liens et QR codes déjà envoyés compris.
1. Vercel, projet btp-pro, Settings, Environment Variables : ajouter `APP_URL` = `https://btp-pro-liard.vercel.app`, Production seulement, puis redéployer. **Avant tout ajout de domaine** : sans `APP_URL`, le déploiement suivant prend seul le domaine le plus court, donc une adresse peut-être pas encore prête.
2. Déployer le code qui reconnaît `btpia.eu` (`src/lib/own-domain.ts`). Avant lui, app.btpia.eu serait pris pour le site d'un artisan.
3. Vercel, Settings, Domains, Add Existing : `app.btpia.eu`, en Production, sans redirection. Ne pas ajouter `btpia.eu` ici (site vitrine). Copier la valeur CNAME affichée, propre au projet.
4. Hostinger, zone DNS de btpia.eu : ajouter un enregistrement CNAME, nom `app`, cible = valeur copiée, TTL proposé. Supprimer seulement un éventuel A, AAAA ou CNAME déjà nommé `app`. Ne toucher ni aux serveurs de noms, ni aux MX, ni aux TXT : l'email et le site en dépendent. Si Vercel demande un TXT `_vercel`, l'ajouter aussi.
5. Attendre « Valid Configuration » dans Vercel (quelques minutes en général, 24 h au plus), puis ouvrir https://app.btpia.eu/login et se connecter.
6. `APP_URL` = `https://app.btpia.eu`, redéployer. Les nouveaux liens, emails et retours de paiement prennent alors cette adresse. Contrôler un lien d'invitation, un lien de devis, `/s/<site>` d'un artisan, et l'ancienne adresse.
7. Services déjà réglés seulement : ajouter les adresses de retour et webhooks à la nouvelle adresse chez Google, Microsoft, Meta, LinkedIn, Stripe, Telnyx (liste dans « Branchements »), sans retirer les anciennes.
8. GitHub, Settings, Secrets and variables, Actions, Variables : `CAP_SERVER_URL` = `https://app.btpia.eu`, avant la première version signée iPhone et Android. Mettre aussi la nouvelle adresse par défaut dans `.github/workflows/windows.yml` et `ios/App/App/Info.plist`, puis relancer l'essai Windows.

Chaque adresse a sa propre connexion : sur la nouvelle, chacun se reconnecte, réactive ses notifications et Face ID ou l'empreinte (la clé est liée à l'adresse, D-085 ; après l'étape 6 elle ne marche plus sur l'ancienne, le mot de passe si), et envoie d'abord ce qui attend hors ligne sur l'ancienne. Une application Windows installée depuis l'ancienne adresse continue de marcher sur l'ancienne ; pour passer à la nouvelle, la réinstaller depuis app.btpia.eu. Après l'étape 6, un paiement ou un branchement commencé sur l'ancienne revient sur la nouvelle et peut demander de se reconnecter.
Retour en arrière : remettre `APP_URL` à l'ancienne valeur et redéployer. Garder le CNAME tant que des liens en app.btpia.eu circulent.

## Sauvegardes et restauration
- **Base** : en plus des sauvegardes et du PITR de l'hébergeur, `npm run db:backup -- /chemin` (script `ops/backup.sh`) produit une archive `pg_dump` (format custom) vérifiée par `pg_restore --list`, une archive des fichiers si le stockage est local, et un fichier de sommes SHA-256. Rétention `BACKUP_RETENTION_DAYS` (14 j). `BACKUP_GPG_RECIPIENT` chiffre les archives. Les tables étant en `FORCE ROW LEVEL SECURITY`, le script passe `app.system=on` et `--enable-row-security`.
- À planifier chaque nuit (cron ou tâche planifiée de l'hébergeur) et à copier hors du site (autre région ou autre fournisseur).
- **Taille des originaux** : `STORAGE_MAX_FILE_MB` (50 par défaut, la limite de Supabase gratuit). Avec Supabase Pro, relever d'abord la limite dans Supabase (Storage > Settings), puis mettre 2000 : les vidéos passent alors en 4K par défaut.
- **Gros fichiers** : Vercel refuse les envois de plus de 4,5 Mo. Avec `STORAGE_DRIVER=s3`, le navigateur envoie directement au stockage (100 Mo maximum) : autoriser en CORS sur le bucket la méthode `PUT` et l'en-tête `Content-Type` depuis l'adresse de l'application.
- **Fichiers S3** : activer le versionnement du bucket et la réplication vers une autre région ; règle de cycle de vie pour les anciennes versions (90 j).
- **Restauration** : `RESTORE_DATABASE_URL=... npm run db:restore -- btp-db-XXXX.dump [btp-files-XXXX.tar.gz]` (script `ops/restore.sh`). Le script vérifie les sommes, refuse une base ou un dossier non vide, puis restaure. Recréer ensuite le rôle applicatif sans `BYPASSRLS` et ses droits, faire pointer `DATABASE_URL` sur la base restaurée, redémarrer l'application et le worker.
- **Exercice** : tester une restauration complète au moins une fois par trimestre dans une base vide (vérifié en développement le 2026-12-19 : 55 politiques RLS, données et fichiers restaurés).
- **Objectifs** : perte de données maximale 24 h avec les sauvegardes nocturnes (quelques minutes avec le PITR), remise en service visée en moins de 4 h.

## Fichiers déposés
- **Antivirus** : chaque dépôt est analysé par ClamAV (`CLAMAV_HOST`, `CLAMAV_PORT`) avant stockage. Fichier infecté refusé et journalisé (`document.virus_blocked`). En production, définir `CLAMAV_REQUIRED=1` pour refuser les dépôts si ClamAV est injoignable, et maintenir les signatures à jour (`freshclam`).
- **Corbeille** : un document supprimé reste récupérable `DOCUMENT_RETENTION_DAYS` jours (30), puis le worker efface le fichier et la fiche. Les fichiers orphelins (dépôt interrompu) de plus de 24 h sont effacés. Les PDF de factures émises ne sont jamais supprimés.

## Hébergement
À décider (hébergeur européen recommandé pour le RGPD).

## Démo en ligne : Vercel + Supabase

Base Supabase « BTP IA dev » (eu-west-1) préparée le 2026-12-20 : schéma identique aux migrations 0000 à 0016 (journal Drizzle rempli), rôle applicatif `btp_app` sans contournement RLS, API REST automatique de Supabase privée de tout droit sur les tables (`anon`, `authenticated` révoqués).

Particularité Supabase : RLS est activée d'office sur toute nouvelle table. Les tables globales (non cloisonnées par entreprise) ont donc une règle `app_access` réservée à `btp_app`. Toute nouvelle table globale ajoutée par une migration doit recevoir la même règle, sinon l'application ne la voit pas.

Ordre à respecter : appliquer une migration sur Supabase avant de pousser la branche. La construction d’aperçu de Vercel lance `db:seed` sur cette base et échoue si une colonne manque.

1. Mot de passe du rôle (éditeur SQL Supabase) : `ALTER ROLE btp_app WITH PASSWORD '<lettres et chiffres uniquement>';`
2. Vercel, projet importé depuis GitHub, variables :
   - `DATABASE_URL` : URL « Transaction pooler » (port 6543) de Supabase, avec `btp_app.<ref>` comme utilisateur et le mot de passe ci-dessus. Connexion chiffrée automatiquement (`DATABASE_CA_CERT` en option pour vérifier le certificat).
   - `DATABASE_PREPARE=1` : seulement avec le pooler dédié (offre Pro) ou une connexion directe. Le pooler partagé (`*.pooler.supabase.com:6543`) refuse les requêtes préparées : l'application tomberait en erreur.
   - `APP_SECRET` : 32 caractères ou plus, aléatoires.
   - Plus tard : `ANTHROPIC_API_KEY`, puis S3 (Supabase Storage) pour garder les fichiers. La clé Anthropic doit être limitée à un seul espace de travail (« Scope ») : le code n'envoie pas l'en-tête `anthropic-workspace-id`, une clé d'organisation serait refusée (erreur 400). Après la saisie, remettre en ligne, puis vérifier qu'Anthropic apparaît dans `/confidentialite`.
3. Le script `vercel-build` crée les données de démo au premier déploiement (idempotent, jamais d'admin plateforme sur Vercel). `APP_URL` prend l'adresse de production Vercel par défaut.

Limites de la démo : fichiers déposés stockés dans `/tmp` (perdus au redémarrage) tant que S3 n'est pas configuré ; pas de worker (automatisations, brief du matin, relances) ; migrations futures à appliquer sur Supabase avec le rôle propriétaire.

## Branchements (Paramètres > Connexions)
Variables listées dans `.env.example` (section « Branchements par entreprise »). Adresses à déclarer chez les fournisseurs, avec APP_URL = adresse publique :
- Google : `APP_URL/api/integrations/oauth/gmail/callback` (scopes gmail.readonly, gmail.send ; validation Google requise pour les scopes restreints avant ouverture au public).
- Microsoft : `APP_URL/api/integrations/oauth/outlook/callback` (Mail.Read, Mail.Send, offline_access).
- WhatsApp (Telnyx, D-070) : application Meta approuvée comme Tech Provider (entreprise vérifiée), en mode « Live », reliée au compte Telnyx par leur support (`GET /v2/whatsapp/foreign_apps` doit la montrer `enabled`). Remplir `TELNYX_API_KEY`, `TELNYX_PUBLIC_KEY` et `META_APP_ID` : le profil de messagerie est créé par l'app. Mettre un plafond de dépense chez Telnyx.
- Meta Ads : redirection `APP_URL/api/integrations/oauth/meta_ads/callback`, webhook objet Page (champ leadgen) `APP_URL/api/webhooks/meta-leads`, configuration Facebook Login for Business dans META_ADS_CONFIG_ID. Validation de l'application par Meta requise pour servir d'autres entreprises.
- Google Ads : redirection `APP_URL/api/integrations/oauth/google_ads/callback`, API Google Ads activée dans le projet Google Cloud, accès Basic (vérification de la marque), puis GOOGLE_ADS_ENABLED=1.
- Avis Google : redirection `APP_URL/api/integrations/oauth/google_business/callback`, portée `business.manage`. Dans le projet Google Cloud, demander l'accès aux API Business Profile (https://support.google.com/business/contact/api_default, « Application for Basic API Access ») avec l'adresse propriétaire ou gestionnaire d'une fiche validée depuis plus de 60 jours et dotée d'un site web. Une fois le quota passé de 0 à 300, activer Google My Business API, My Business Account Management API et My Business Business Information API, puis GOOGLE_BUSINESS_ENABLED=1. L'écran d'autorisation Google doit aussi être vérifié avant d'ouvrir au public.
- Publications Facebook et Instagram : même application Meta, configuration Facebook Login for Business dans META_SOCIAL_CONFIG_ID (autorisations pages_show_list, pages_read_engagement, pages_manage_posts, instagram_basic, instagram_content_publish), redirection `APP_URL/api/integrations/oauth/meta_social/callback`. Vérification de l'entreprise puis validation de chaque autorisation par Meta (vidéo de démonstration) avant de servir d'autres entreprises. Instagram télécharge les photos : `APP_URL` doit être l'adresse publique.
- Publications LinkedIn : application rattachée à la page LinkedIn de BTP IA et vérifiée par son administrateur, produit Community Management API demandé seul sur une application neuve (société immatriculée, email professionnel, site et politique de confidentialité exigés). Accès « développement » d'abord, puis « standard » avec une vidéo. Portées w_organization_social et r_organization_admin, redirection `APP_URL/api/integrations/oauth/linkedin/callback`. LinkedIn retire chaque version d'API après environ un an : avancer LINKEDIN_VERSION. Un client relie sa page à nouveau chaque année au plus tard.
- Sites web des artisans : `/admin/sites` pour ouvrir le paiement (société, SIRET, conditions de vente, STRIPE_SECRET_KEY et STRIPE_WEBHOOK_SECRET). Avant la première adresse d'artisan, écrire `APP_URL` dans Vercel : sans elle, Vercel peut prendre l'adresse d'un artisan pour celle de BTP IA. Pour chaque vente : acheter l'adresse au nom de l'artisan, l'ajouter dans Vercel (Settings, Domains), puis l'enregistrer dans `/admin/sites`. L'offre gratuite de Vercel est réservée à un usage non commercial : passer à Pro avant la première vente.
- Paiements : `STRIPE_SECRET_KEY`, puis deux webhooks vers `/api/billing/webhook`, un pour le compte BTP IA (`STRIPE_WEBHOOK_SECRET`) et un pour les comptes connectés (`STRIPE_CONNECT_WEBHOOK_SECRET`) ; événements listés dans `.env.example`. Activer Connect dans Stripe. Le paiement des factures s'ouvre dès que les deux clés Connect existent ; l'abonnement s'ouvre dans `/admin/plans` (société, SIRET, conditions de vente).
- BTP IA Paiements (D-072) : ajouter `STRIPE_PUBLISHABLE_KEY`. Dans Stripe, Connect : écrire le nom et le logo BTP IA, l'adresse des pages du compte (`/settings/payments/compte`), choisir « Stripe gère les frais et les pertes ». Apple Pay et Google Pay : actifs d'office sur la page de Stripe. Klarna est ouvert dès que Stripe est branché (D-087), `KLARNA_OPEN=0` le ferme partout. Échéances et acomptes : tâches `payment-plans` et `deposits` du planificateur, de 8 h à 20 h
- Essai gratuit : le blocage ne commence qu'à l'ouverture de l'abonnement dans `/admin/plans`. Chez Stripe, régler les relances de paiement pour annuler l'abonnement après le dernier échec, sinon l'accès reste ouvert. Les rappels par email demandent le service d'envoi de la plateforme.
- Téléphone et SMS (Telnyx, D-071) : saisir `TELNYX_API_KEY` et `TELNYX_PUBLIC_KEY`, puis demander un numéro dans Paramètres > Connexions. L'app crée chez Telnyx le profil de messagerie, l'application vocale et l'assistant nommés « BTP IA », avec les adresses `APP_URL/api/telephony/*` et `APP_URL/api/webhooks/telnyx`. Un changement de consignes de l'assistant ou d'`APP_URL` est envoyé à la demande de numéro suivante. Premier essai : vérifier la voix française choisie (`TELNYX_VOICE` pour la changer), la signature des appels et les pièces demandées pour le numéro.
- Conversation à voix haute (D-077) : marche sans clé avec la voix du téléphone, dès que `ANTHROPIC_API_KEY` est là. Voix naturelle : saisir `ELEVENLABS_API_KEY` (clé limitée à « Text to Speech » et « Speech to Text », avec un plafond de crédits), désactiver l'usage des données pour l'entraînement dans le compte, puis écouter la voix choisie. Minutes par formule dans l'administration. Premier essai sur un vrai iPhone et un vrai Android : couper la parole, bruit de chantier, haut-parleur, appel reçu pendant la conversation, et un vocal WhatsApp dans chaque sens.
- La relève des boîtes mail et le suivi e-facture tournent dans le worker (`npm run worker`) ; sur la démo Vercel sans worker, bouton « Relever les emails ».

## Arrière-plan (automatisations, relances, surveillance)

- Point d'entrée : `GET/POST /api/cron/tick` avec `Authorization: Bearer $CRON_SECRET` (32 caractères minimum, sinon 401).
- Chaque tâche a sa cadence (événements à chaque passage, messages et agents toutes les 4 min, surveillance 14 min, e-facture 29 min, nettoyage horaire, documents quotidien), mémorisée dans `rate_limits`.
- Sur la démo : tâche pg_cron `btp-tick` (`*/5 * * * *`) dans Supabase, jeton lu dans Vault (`btp_cron_secret`). Suivi : `select * from cron.job_run_details order by start_time desc limit 10;` et `select status_code, content from net._http_response order by created desc limit 5;`.
- Changer le jeton : le modifier dans Vercel (CRON_SECRET, puis redéployer) et dans Vault (`vault.update_secret`).

## Appels entre collègues
- Relais : compte Cloudflare, Realtime > TURN Server > Create. Copier l'identifiant et le jeton dans `CLOUDFLARE_TURN_KEY_ID` et `CLOUDFLARE_TURN_API_TOKEN` (Vercel, Production), puis redéployer. Sans eux, l'appel ne marche que lorsque les deux réseaux acceptent une liaison directe.
- Coût : 1 000 Go gratuits par mois, puis 0,05 $ par Go.
- Transcription : après la saisie de `MISTRAL_API_KEY` (Production), remettre en ligne, vérifier que Mistral apparaît dans /confidentialite, puis dicter une phrase dans l'application. Une ligne `mistral` dans `ai_usage` prouve que la clé et le serveur européen répondent ; sinon, chercher `[speech]` dans les journaux de Vercel.
- Appels mis par écrit et brief (T-168) : le bouton « Écrire l'appel » apparaît dès que `MISTRAL_API_KEY` est là (à défaut `ELEVENLABS_API_KEY`) ; le brief et les actions demandent `ANTHROPIC_API_KEY`. Seules les paroles sont envoyées, pas les silences. Prix public de Voxtral Small Transcribe : 0,004 $ par minute, compté 0,0044 $ sur le serveur européen (`SPEECH_PRICE_USD`), plus quelques centimes de Claude par brief. Tout est compris dans le budget IA.
- Notifications du navigateur : clés déduites d'APP_SECRET si `VAPID_*` est vide.
- Sonnerie des applications, même fermées : `APNS_*` et `FCM_SERVICE_ACCOUNT` (voir MAGASINS.md). La même clé Apple sert aux notifications et aux appels.
