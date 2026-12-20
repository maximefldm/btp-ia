# Journal des décisions

| Id | Date | Décision | Raison |
|---|---|---|---|
| D-001 | 2026-12-19 | Monolithe modulaire Next.js 16 (App Router, server actions) + worker Node séparé | Un seul déploiement, typage de bout en bout, les modules restent séparés par dossiers de services. Le worker traite événements et tâches planifiées hors requête. |
| D-002 | 2026-12-19 | Drizzle ORM plutôt que Prisma | SQL explicite, migrations SQL lisibles, contrôle fin des transactions nécessaire pour RLS (`set_config` par transaction). |
| D-003 | 2026-12-19 | `cacheComponents` désactivé | Données toujours par utilisateur et par entreprise, rendu dynamique ; évite les fuites de cache entre locataires. |
| D-004 | 2026-12-19 | Isolation multi-entreprises par RLS PostgreSQL FORCE sur toutes les tables à `company_id`, contournement uniquement via `app.system='on'` (worker, inscription) | Défense en profondeur : même une requête oubliant le filtre ne voit pas les données d'une autre entreprise. |
| D-005 | 2026-12-19 | Autonomie IA : niveau 3 par défaut en conversation (l'utilisateur demande explicitement), niveau 2 par défaut pour les agents en arrière-plan ; actions « sensibles » (émission de facture, suppression, avoir, envoi externe) toujours soumises à confirmation | Le chatbot doit agir réellement, sans laisser une automatisation faire seule des actions irréversibles. |
| D-006 | 2026-12-19 | Couche IA indépendante du fournisseur : adaptateur Anthropic (Claude Opus 5.5, défaut) + adaptateur compatible OpenAI pour OmniRoute ou autre passerelle | Pas de dépendance à un fournisseur. Aucune rotation de quotas ni contournement de conditions d'utilisation. |
| D-007 | 2026-12-19 | Factures émises immuables (trigger SQL), numérotation séquentielle côté serveur, corrections par avoir | Exigences légales françaises de facturation. |
| D-008 | 2026-12-19 | Événements de domaine en outbox (même transaction que l'écriture), traités par le worker avec verrouillage SKIP LOCKED | Aucune automatisation perdue ni doublée ; idempotence par clé d'événement. |
| D-009 | 2026-12-19 | Email : intégration Resend optionnelle ; sans configuration, l'app n'annonce jamais un envoi | Pas de faux comportement. |
| D-010 | 2026-12-19 | Agent-Reach exclu du produit ; prospection future via API officielles | Conformité aux règles des plateformes. |
| D-011 | 2026-12-20 | IA sur trois niveaux : Haiku 5.5 (tri des messages, relances, pointages), Sonnet 5.5 (assistant et agents courants), Opus 5.5 (plans, photos, analyses, réorganisation du planning). Option : tâches simples d'abord sur OmniRoute, en lecture seule, avec repli automatique sur Claude | Coût adapté à la difficulté ; les actions qui modifient des données restent toujours sur Claude (fiabilité). Pas de fonctions OmniRoute de rotation de quotas ou de contournement de limites. |
