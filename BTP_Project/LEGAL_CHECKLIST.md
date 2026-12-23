# Check-list légale

| Sujet | État |
|---|---|
| Numérotation de factures continue et sans trou | Développé |
| Factures émises non modifiables, corrections par avoir | Développé |
| Mentions obligatoires sur devis et factures (SIRET, TVA, RCS, assurance décennale, pénalités, indemnité forfaitaire de 40 €, absence d'escompte, franchise de TVA) | Développé, à faire relire par un expert-comptable |
| Conservation de l'exemplaire émis de chaque facture | Développé (PDF archivé à l'émission) |
| Géolocalisation du pointage : consentement, information des salariés, pas de suivi continu | Développé côté produit (position demandée au clic, facultative) ; information CSE/salariés à rédiger |
| Facturation électronique (Factur-X, réforme 2026-2027) | Factur-X 1.0 profil EN 16931 développé (XML joint à chaque facture/avoir émis, PDF/A-3B). XML validé par le schéma XSD Factur-X et les règles officielles EN 16931 (0 erreur). Reste : validation PDF/A par veraPDF, choix et raccordement d'une plateforme agréée (PA) pour la transmission et l'e-reporting. SIREN client requis en B2B (champ ajouté à la fiche client) |
| RGPD : registre des traitements | Développé pour les entreprises clientes (prérempli, export CSV). Registre de l'éditeur (sous-traitant, art. 30.2) : à tenir par l'éditeur, voir RGPD.md |
| RGPD : contrats de sous-traitance (art. 28) avec les fournisseurs et avec les entreprises clientes | À signer et à faire valider par un juriste, voir RGPD.md |
| RGPD : effacement d'un client, d'un ancien salarié, fermeture complète d'une entreprise | Développé (T-082) |
| RGPD : export et suppression des données d'un utilisateur | Développé : export personnel (JSON), export complet de l'entreprise par le patron, suppression du compte par anonymisation (refusée au seul patron), pièces comptables conservées |
| Durées de conservation | Développé (T-082) : réglables par le patron, purge quotidienne, liste dans RGPD.md |
| Transparence sur l'usage de l'IA (AI Act, art. 50, applicable depuis le 2 août 2026) | Développé : l'agent vocal annonce qu'il est automatique et que l'appel est transcrit, page « Données personnelles », IA coupée entièrement si le module est désactivé. Marquage technique des images générées : à vérifier avec le fournisseur avant d'activer les projections |
| CGU / CGV SaaS, mentions légales | À concevoir |
| Prospection : email aux particuliers seulement avec consentement, intérêt légitime pour les professionnels, identité de l'expéditeur et lien d'opposition dans chaque email, opposition définitive (empreinte gardée après effacement), purge à 3 ans, pas de scraping | Développé |
| Acceptation de devis en ligne : preuve (nom, date, IP, empreinte du PDF) | Développé ; signature électronique simple au sens eIDAS, à compléter par un prestataire qualifié si besoin |
| Accès support à un compte client : consentement et durée limitée | Développé (demande, accord du patron, révocation, journal) |
| Dictée vocale | La reconnaissance vocale du navigateur peut envoyer l’audio à l’éditeur du navigateur (Google pour Chrome, Apple pour Safari). À mentionner dans la politique de confidentialité ; la dictée reste facultative (bouton micro). Avec MISTRAL_API_KEY, le bouton « Appuyer et parler » passe par Mistral et non par le navigateur ; le micro n'écoute qu'après un appui |
