# Check-list légale

| Sujet | État |
|---|---|
| Numérotation de factures continue et sans trou | Développé |
| Factures émises non modifiables, corrections par avoir | Développé |
| Mentions obligatoires sur devis et factures (SIRET, TVA, RCS, assurance décennale, pénalités, indemnité forfaitaire de 40 €, absence d'escompte, franchise de TVA) | Développé, à faire relire par un expert-comptable |
| Conservation de l'exemplaire émis de chaque facture | Développé (PDF archivé à l'émission) |
| Géolocalisation du pointage : consentement, information des salariés, pas de suivi continu | Sans objet : le pointage n'utilise plus la position. Seule la carte la lit, à la demande, sans l'envoyer |
| Facturation électronique (Factur-X, réforme 2026-2027) | Factur-X 1.0 profil EN 16931 développé (XML joint à chaque facture/avoir émis, PDF/A-3B). XML validé par le schéma XSD Factur-X et les règles officielles EN 16931 (0 erreur). Reste : validation PDF/A par veraPDF, choix et raccordement d'une plateforme agréée (PA) pour la transmission et l'e-reporting. SIREN client requis en B2B (champ ajouté à la fiche client) |
| RGPD : registre des traitements | Développé pour les entreprises clientes (prérempli, export CSV). Registre de l'éditeur (sous-traitant, art. 30.2) : à tenir par l'éditeur, voir RGPD.md |
| RGPD : contrats de sous-traitance (art. 28) avec les fournisseurs et avec les entreprises clientes | À signer et à faire valider par un juriste, voir RGPD.md |
| RGPD : effacement d'un client, d'un ancien salarié, fermeture complète d'une entreprise | Développé (T-082) |
| RGPD : export et suppression des données d'un utilisateur | Développé : export personnel (JSON), export complet de l'entreprise par le patron, suppression du compte par anonymisation (refusée au seul patron), pièces comptables conservées |
| Durées de conservation | Développé (T-082) : réglables par le patron, purge quotidienne, liste dans RGPD.md |
| Transparence sur l'usage de l'IA (AI Act, art. 50, applicable depuis le 2 août 2026) | Développé : l'agent vocal annonce qu'il est automatique et que l'appel est transcrit et résumé, accord des deux personnes avant d'écrire un appel entre collègues (RGPD.md), page « Données personnelles », IA coupée entièrement si le module est désactivé. Marquage technique des images générées : à vérifier avec le fournisseur avant d'activer les projections |
| Mentions légales de l'éditeur (LCEN, art. 1-1) | Page `/mentions-legales` développée (T-126). À remplir : LEGAL_NAME, LEGAL_ADDRESS, LEGAL_SIRET, LEGAL_EMAIL, LEGAL_PHONE, LEGAL_REGISTER, LEGAL_VAT, LEGAL_DIRECTOR. Le téléphone de l'hébergeur, exigé par la loi, n'est pas publié par Vercel : à lui demander. Les ventes ne s'ouvrent pas sans ces mentions |
| CGU / CGV SaaS, contrat de sous-traitance des données | Publiés sur `/conditions` (T-169), écrits par Claude, sans avis d'avocat (choix de FLORENCE, D-087). Acceptés à la création du compte et avant tout paiement : date, version, empreinte du texte. Data Act : `/confidentialite#serveurs` et `#reprendre`. Avant la première vente : LEGAL_*, boîte contact@btpia.eu, offre Supabase Pro (les sauvegardes quotidiennes sont promises aux abonnés) |
| Rétractation des professionnels de cinq salariés au plus, contrat signé en personne (C. conso. L221-3) | Formulaire type sur `/retractation` |
| Attestation des paiements | Version et licence dans le Journal des paiements (`lib/version.ts`). Ne pas signer avant un contrôle technique |
| Prospection : email aux particuliers seulement avec consentement, intérêt légitime pour les professionnels, identité de l'expéditeur et lien d'opposition dans chaque email, opposition définitive (empreinte gardée après effacement), purge à 3 ans, pas de scraping | Développé |
| Signature des devis en ligne : code envoyé au client, signature, date, IP, empreinte et PDF scellé, dossier de preuve | Développé (T-102) : signature électronique simple (eIDAS, C. civ. 1366 et 1367), non certifiée par un tiers. La preuve revient à l'entreprise. À faire relire par un avocat avant d'en faire un argument commercial |
| Rétractation des particuliers : information et formulaire joints au devis, 14 jours reportés au jour ouvré suivant, bouton « Renoncer au contrat ici » et accusé de réception (C. conso. L221-18 à L221-21, obligatoire depuis le 19 juin 2026), pas d'acompte avant 7 jours hors établissement (L221-10) | Développé (T-102). L'acompte trop tôt est signalé, pas bloqué. À vérifier au cas par cas : professionnels de 5 salariés au plus démarchés hors établissement, qui peuvent avoir le même droit, et travaux urgents, qui en sont exclus |
| Accès support à un compte client : consentement et durée limitée | Développé (demande, accord du patron, révocation, journal) |
| Dictée vocale | La reconnaissance vocale du navigateur peut envoyer l’audio à l’éditeur du navigateur (Google pour Chrome, Apple pour Safari). À mentionner dans la politique de confidentialité ; la dictée reste facultative (bouton micro). Avec MISTRAL_API_KEY, le bouton « Appuyer et parler » passe par Mistral et non par le navigateur ; le micro n'écoute qu'après un appui. En conversation à voix haute, il reste ouvert tant que l'écran est affiché et se coupe après une minute sans parole ou dès que l'écran s'éteint. Les vocaux WhatsApp des clients sont gardés et transcrits : à écrire dans l'information donnée aux clients |
| Vente d'appareils (Connect) : société immatriculée, conditions générales de vente, accord de revente de chaque fournisseur, facture avec TVA (activer l'envoi des factures par email dans Stripe), éco-participation et garantie | À faire avant d'ouvrir le paiement, à valider par un juriste |

## Vérifié le 29 décembre 2026 (T-126)

| Règle | Dans l'app |
|---|---|
| TVA : le CIBS remplace le CGI au 1er janvier 2027 (franchise : L. 233-3 ; autoliquidation du bâtiment : L. 231-38). Anciennes références tolérées jusqu'au 30 juin 2028 | La date du document choisit le texte, PDF et Factur-X |
| TVA à 10 et 5,5 % : certification du client sur le devis ou la facture, l'attestation Cerfa a disparu en février 2025 (CGI, art. 278-0 bis A, 279-0 bis) | Écrite d'office, cas du logement à confirmer par l'entreprise |
| Devis : prix du devis, lieu, date et durée, déchets (C. env. D541-45-1) | Champs du devis et des paramètres, manques signalés |
| Médiateur de la consommation (C. conso. L616-1, L641-1) | Devis, factures, site de l'artisan |
| Travaux d'énergie : RGE et sous-traitants dits avant signature (loi n° 2025-594) | Écrits sur le devis. La preuve RGE et sa validité restent à l'entreprise |
| Paiements de particuliers : logiciel inaltérable, sécurisé, conservé, archivé (CGI, art. 286, I, 3° bis) | Chaînage en base, Journal des paiements. L'attestation (modèle BOI-LETTRE-000242) est à signer par l'éditeur, version par version |
| Délai de paiement entre professionnels : 60 jours, ou 45 jours fin de mois (C. com. L441-10) | Bloqué au-delà |
| Taux légal du 1er semestre 2027 : 3,33 % (arrêté du 17 décembre 2026) | Relances et mises en demeure |
| Démarchage par téléphone : accord préalable d'un an au plus, horaires, 4 appels en 30 jours ; interdit pour l'énergie et l'adaptation du logement | Numéro non cliquable et motif affiché ; campagnes vers des particuliers coupées sur ces sujets (mots repérés, une formulation inhabituelle peut passer) |
| Factures électroniques : nouvelles mentions (SIREN du client, catégorie d'opération, option débits) | Imprimées dès maintenant. Émission obligatoire le 1er septembre 2027 pour les PME : plateforme agréée à choisir |

Limites : l'app ne sait pas si une réponse de l'entreprise est vraie (âge du logement, label, assurance). Garantie légale de conformité pour les ventes de matériel sans pose : mention à valider par l'avocat.
