# Check-list légale

| Sujet | État |
|---|---|
| Numérotation de factures continue et sans trou | Développé |
| Factures émises non modifiables, corrections par avoir | Développé |
| Mentions obligatoires sur devis et factures (SIRET, TVA, RCS, assurance décennale, pénalités, indemnité forfaitaire de 40 €, absence d'escompte, franchise de TVA) | Développé, à faire relire par un expert-comptable |
| Conservation de l'exemplaire émis de chaque facture | Développé (PDF archivé à l'émission) |
| Géolocalisation du pointage : consentement, information des salariés, pas de suivi continu | Développé côté produit (position demandée au clic, facultative) ; information CSE/salariés à rédiger |
| Facturation électronique (Factur-X, réforme 2026-2027) | Factur-X 1.0 profil EN 16931 développé (XML joint à chaque facture/avoir émis, PDF/A-3B). XML validé par le schéma XSD Factur-X et les règles officielles EN 16931 (0 erreur). Reste : validation PDF/A par veraPDF, choix et raccordement d'une plateforme agréée (PA) pour la transmission et l'e-reporting. SIREN client requis en B2B (champ ajouté à la fiche client) |
| RGPD : registre des traitements, DPA avec les fournisseurs (IA, email, hébergeur) | À concevoir |
| RGPD : export et suppression des données d'un utilisateur | Développé : export personnel (JSON), export complet de l'entreprise par le patron, suppression du compte par anonymisation (refusée au seul patron), pièces comptables conservées |
| Durées de conservation (factures 10 ans, logs) | À concevoir |
| Consentement et transparence sur l'usage de l'IA | À concevoir |
| CGU / CGV SaaS, mentions légales | À concevoir |
| Prospection : email aux particuliers seulement avec consentement, intérêt légitime pour les professionnels, identité de l'expéditeur et lien d'opposition dans chaque email, opposition définitive (empreinte gardée après effacement), purge à 3 ans, pas de scraping | Développé |
| Acceptation de devis en ligne : preuve (nom, date, IP, empreinte du PDF) | Développé ; signature électronique simple au sens eIDAS, à compléter par un prestataire qualifié si besoin |
| Accès support à un compte client : consentement et durée limitée | Développé (demande, accord du patron, révocation, journal) |
| Dictée vocale | La reconnaissance vocale du navigateur peut envoyer l’audio à l’éditeur du navigateur (Google pour Chrome, Apple pour Safari). À mentionner dans la politique de confidentialité ; la dictée reste facultative (bouton micro) |
