# Permissions

Vérifiées uniquement côté serveur (`src/server/permissions/`). Résolution, dans l'ordre :

1. Module actif pour l'entreprise (`settings.disabledModules`).
2. Droits par défaut du rôle (`ROLE_DEFAULTS`), remplacés par `role_permissions` de l'entreprise.
3. Surcharges individuelles (`member_permission_overrides`).
4. Portée : `all`, `assigned` (chantiers affectés, dirigés, ou partagés via `resource_shares`), `own`.
5. Champs sensibles masqués par `redact()` : `field.site.budget`, `field.worker.cost`.

## Les 7 niveaux

| Niveau | Rôle | Portée type |
|---|---|---|
| 1 | Admin SaaS (plateforme) | Hors entreprise, accès support consenti et limité dans le temps (à développer) |
| 2 | Patron (`owner`) | Tout, 2FA obligatoire |
| 3 | Administrateur (`admin`) | Tout sauf transfert de propriété, 2FA obligatoire |
| 4 | Chef de chantier (`site_manager`) | Ses chantiers |
| 5 | Ouvrier (`worker`) | Ses chantiers en lecture, ses heures |
| 6 | Sous-traitant (`subcontractor`) | Chantiers partagés |
| 7 | Client (`client`) | Ses chantiers, devis et factures (portail à développer) |

La 2FA peut être désactivée en développement avec `BTP_ALLOW_NO_MFA=1`. Ne jamais l'activer en production.

L'IA utilise le contexte de l'utilisateur qui lui parle : elle ne peut rien faire que l'utilisateur ne puisse faire.
