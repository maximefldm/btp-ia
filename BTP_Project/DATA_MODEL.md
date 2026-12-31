# Modèle de données

Toutes les tables métier portent `company_id` et sont protégées par RLS (politique `tenant_isolation`). Montants en centimes (`integer`). Suppression logique (`deleted_at`) sur les entités principales. Verrouillage optimiste par `version` sur les chantiers.

## Identité (`schema/identity.ts`)
users, sessions (hash SHA-256 du jeton), companies (`settings` JSON : modules désactivés, autonomie, TVA, préfixes, délais de paiement, heure du brief, coût horaire ; `trial_ends_at` : fin de l'essai, vide = jamais bloqué ; `trial_notice` : dernier rappel envoyé), memberships (rôle par entreprise), invitations, role_permissions, member_permission_overrides, resource_shares, audit_logs (append-only par trigger).

## Cœur (`schema/core.ts`)
clients, sites (statuts, adresse géocodée, budget, avancement), workers (salarié ou sous-traitant, lien facultatif vers un compte), site_assignments, tasks, task_assignees, task_dependencies, absences, time_entries, appointments, site_events (incidents, blocages, journal).

## Finance (`schema/finance.ts`)
price_items, price_history, number_sequences, quotes, quote_lines, invoices (type facture/acompte/avoir, immuable une fois émise), invoice_lines, payments, expenses, payment_schedules.

## Opérations (`schema/operations.ts`)
suppliers, stock_items, stock_movements, purchase_orders, purchase_order_lines, folders, documents, document_comments, channels, channel_members, messages, calls (sonnerie, mise en relation et historique ; descriptions de connexion effacées à la fin), call_notes (appel écrit avec l'accord des deux personnes, ou brief d'un appel de l'agent vocal).

## IA et automatisations (`schema/ai.ts`)
domain_events (outbox), notifications, notification_preferences, alerts (dédupliquées par clé), ai_conversations, ai_messages, ai_pending_actions, ai_memories, automations, automation_runs, scheduled_jobs, daily_briefs, ai_usage.

## Plateforme (`schema/platform.ts`)
plans, subscriptions, support_tickets, support_access_grants (accès support limité dans le temps et consenti).

## Ajouts de la migration 0031
`agencies` (établissements), `client_notes` et `opportunities` (suivi commercial), `task_comments`, `worker_certifications` (habilitations), `quote_templates`. Colonnes : dates réelles et établissement des chantiers, responsable et preuve exigée des tâches, versions et rattachements des documents (`version_group_id`, `version_no`, `replaced_at`, `client_id`, `task_id`), nature des lignes de devis, règles d'accès des conversations (`audience`, `read_only`). Les six tables ont la même règle `tenant_isolation` que les autres.

## Ajouts de la migration 0033
`quote_signatures` : une ligne par version de devis présentée à la signature (PDF présenté et signé, empreintes, code haché, journal des étapes, rétractation) ; une seule ligne ouverte par devis, même règle d'isolation que les autres. `seal_keys` : clé du cachet des PDF, une seule ligne, chiffrée, lisible par le système seulement.

## BTP IA Connect (T-104)

- `connect_devices` : inventaire, liaison (empreinte de clé ou passerelle), rattachements, limites, dernier état.
- `connect_readings` : relevés, positions, alertes, photos, cotes. Clé unique par entreprise contre les doublons.
- `connect_orders` : demandes et commandes.
- `connect_offers` : fournisseur, prix d'achat et marge propre de chaque produit ; lue et écrite par la plateforme seule (0039).
- `connect_settings` : une ligne, marge générale, vendeur, ouverture du paiement ; plateforme seule.
- `connect_sales` : une ligne par paiement Stripe, avec notre achat réel ; plateforme seule, gardée si l'entreprise ferme son compte.
- `payment_settings` : compte Stripe, logo et réglages d'encaissement d'une entreprise ; `online_payments` : un paiement ouvert par un client sur une facture, avec trop-perçu, remboursement et contestation. Aucune donnée de carte.
- `payment_plans` : facture payée en 2 ou 3 fois, dates et montants acceptés par le client, prochaine échéance ; la carte reste chez Stripe, on n'en garde que l'identifiant. `quotes.deposit_percent`, `signing_place`, `deposit_asked_at` : acompte à la signature ; `invoices.max_times` : nombre de paiements proposé pour une facture
- `connect_photos` : table globale (0038), une photo WebP par produit envoyée par l'administration ; servie par `/api/connect/photos/[key]`.

## Fonctions IA prioritaires (T-103, migration 0034)
- `site_findings` : incohérences et travaux hors devis, avec sources, certitude, décision. `need` : permission exigée pour lire le point.
- `site_snapshots` : un relevé par jour et par chantier (avancement, retard, heures, dépenses).
- `lessons` : mémoire de l'entreprise.

## Qualité, fournisseurs, matériaux, clôture, litiges, risques, vigie (0036)
`site_zones`, `photo_comparisons` ; `supplier_reviews`, `supplier_comparisons` ; `material_surplus`, `surplus_moves`, `waste_records` ; `installed_equipment`, `site_handovers` ; `disputes`, `dispute_items` ; `risks` ; `regulations`, `regulation_follows`. Toutes portent `company_id` et la règle d'isolation. Exception : `regulations.company_id` vide = texte officiel commun, lisible par tous et modifiable par personne depuis l'application.

## Jumeau, passeport, relevés de terrain (T-107, migration 0037)
`zone_progress` (une ligne par déclaration, jamais écrasée), `zone_materials`, `drawing_versions` (état d'un plan avant modification, 50 au plus) ; `buildings`, `building_events` ; `site_captures`. `zone_id` ajouté aux tâches, événements, appareils, relevés et équipements ; `site_zones.drawing_id` et `room_id` ; `sites.building_id` ; `installed_equipment` appartient à un chantier ou à un bâtiment (contrainte), avec `care_months` et `last_care_on`. Toutes les tables sont sous RLS par entreprise.

## Photos et vidéos d'origine (T-119, migration 0043)
`documents` : `storage_key` reste le fichier d'origine ; `preview_key` (2048 px) et `thumb_key` (480 px) sont ses versions légères, faites à la première demande et effacées avec lui ; `width`, `height`, `duration_s` ; `original_pending` tant que l'original n'est pas arrivé. Genre `video` ajouté.
