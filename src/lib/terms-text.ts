/**
 * Conditions de vente et d'utilisation, puis contrat de données (article 28 du RGPD). Texte affiché sur /conditions et accepté à la création du compte.
 * Écrit par Claude d'après les textes en vigueur, jamais validé par un avocat : ne pas l'annoncer comme tel.
 * Toute modification change l'empreinte enregistrée avec chaque acceptation ; changer aussi TERMS_VERSION (terms.ts).
 * Aucun prix ici : la page s'ouvre aussi dans l'application des magasins (D-046). Les prix sont sur la page de commande.
 */
export type TermsBlock = string | { items: string[]; ordered?: boolean } | { head: string[]; rows: string[][] };
export interface TermsPart { id: string; title: string; intro?: string; sections: { n: string; title: string; body: TermsBlock[] }[] }

export const TERMS: TermsPart[] = [
 {
  id: "conditions",
  title: "Conditions de vente et d'utilisation",
  sections: [
   {
    n: "1.1",
    title: "Qui vend, à qui",
    body: ["{editeur}", "Ces conditions s'appliquent à toute entreprise qui utilise BTP IA pour son activité professionnelle (« le client »). BTP IA n'est pas vendu aux particuliers. La personne qui crée le compte déclare pouvoir engager l'entreprise."]
   },
   {
    n: "1.2",
    title: "Les documents du contrat",
    body: [
     "Le contrat comprend, dans cet ordre : le devis signé s'il y en a un, le contrat de données personnelles (partie 2) pour tout ce qui touche aux données personnelles, puis ces conditions. Le client les accepte en cochant une case. La date, la version acceptée et la personne sont enregistrées. Il peut les enregistrer et les imprimer avant de s'engager."
    ]
   },
   {
    n: "1.3",
    title: "Le service",
    body: [
     "BTP IA est un logiciel en ligne, utilisable dans un navigateur, sur téléphone et sur Windows. Il sert à gérer clients, chantiers, équipes, devis, factures, documents et messages, avec un assistant utilisant l'intelligence artificielle.",
     "Certaines fonctions dépendent d'un autre prestataire, d'un compte à relier ou d'une vérification d'identité. L'application indique celles qui ne sont pas encore ouvertes. Une fonction annoncée « Bientôt » n'est pas comprise dans le prix.",
     "Les appareils du catalogue Connect ne sont pas vendus par ces conditions. Ils auront les leurs avant toute vente."
    ]
   },
   {
    n: "1.4",
    title: "Formules, prix et limites",
    body: [
     "La page de commande affiche, avant tout engagement, le prix hors taxes et TVA comprise de chaque formule, le nombre d'utilisateurs, l'espace de fichiers et le quota d'intelligence artificielle. Ce qui est affiché au moment de la commande s'applique. La formule Groupe se vend sur devis.",
     "Le quota d'IA se compte en jetons. Un jeton est l'unité de mesure du texte lu ou écrit par l'IA. Les clients invités sur leur espace ne comptent pas comme utilisateurs.",
     "Pour chaque entreprise, sauf mention différente dans l'application, les envois sont limités à :",
     {
      items: [
       "**Appels pris par l'agent vocal :** 5 minutes par appel, 60 par jour, 300 par mois.",
       "**SMS :** 100 par jour.",
       "**WhatsApp :** 3 000 messages par mois, reçus et envoyés.",
       "**Emails :** 300 par jour.",
       "**Images créées par l'IA :** 30 par jour."
      ]
     },
     "Une limite atteinte arrête la fonction jusqu'à la période suivante. Elle n'entraîne aucun supplément."
    ]
   },
   {
    n: "1.5",
    title: "Paiement",
    body: [
     "La TVA s'ajoute aux prix. L'abonnement se paie d'avance, chaque mois, par carte ou prélèvement, le jour anniversaire de la commande. Aucun escompte n'est accordé pour un paiement anticipé.",
     "Tout retard entraîne de plein droit, dès le lendemain de l'échéance, des pénalités égales à trois fois le taux d'intérêt légal et une indemnité de 40 € pour frais de recouvrement. L'éditeur peut demander davantage s'il justifie de frais plus élevés.",
     "Si une somme reste impayée 15 jours après un rappel par email, l'éditeur peut suspendre l'accès. Le téléchargement des données et des factures reste ouvert."
    ]
   },
   {
    n: "1.6",
    title: "Changement de prix ou de conditions",
    body: [
     "L'éditeur annonce tout changement par email au moins 60 jours avant. Le client qui le refuse résilie sans frais avant la date d'effet. Sans résiliation, le changement s'applique à la période suivante, jamais à une période déjà payée. Un changement imposé par la loi peut s'appliquer plus tôt."
    ]
   },
   {
    n: "1.7",
    title: "Essai gratuit",
    body: [
     "L'essai dure 30 jours, sans carte bancaire et sans engagement. Il ne se transforme jamais seul en abonnement payant. À la fin, l'accès s'arrête jusqu'à l'abonnement. Le client peut toujours télécharger ses données ou demander leur effacement."
    ]
   },
   {
    n: "1.8",
    title: "Durée et fin de l'abonnement",
    body: [
     "L'abonnement dure un mois et se renouvelle chaque mois. Le client l'arrête en ligne quand il veut. L'arrêt prend effet à la fin du mois payé, sans frais.",
     "L'éditeur peut y mettre fin avec un préavis de trois mois. Il rembourse alors toute période payée et non utilisée.",
     "Si l'une des parties manque gravement à ses obligations et ne corrige pas dans les 15 jours d'un avertissement écrit, l'autre peut mettre fin au contrat. L'éditeur peut suspendre un compte sans attendre s'il met en danger d'autres clients, la sécurité ou des tiers. Il en donne aussitôt la raison."
    ]
   },
   {
    n: "1.9",
    title: "Signature en personne, petites entreprises",
    body: [
     "Cet article concerne le client qui a cinq salariés au plus, quand le contrat est signé hors des locaux de l'éditeur, en présence des deux parties, ou juste après une telle rencontre. Il s'applique si l'objet du contrat n'entre pas dans son activité principale.",
     "Le client a alors 14 jours pour changer d'avis, sans motif ni frais. Il l'écrit à contact@btpia.eu ou utilise le [formulaire de rétractation](/retractation). L'éditeur n'encaisse rien pendant les sept premiers jours. Il rembourse dans les 14 jours de la rétractation. Si le client a demandé par écrit à commencer tout de suite, il paie seulement le service déjà fourni."
    ]
   },
   {
    n: "1.10",
    title: "Partir et récupérer ses données",
    body: [
     "Cet article applique le règlement européen 2023/2854, dit Data Act.",
     {
      items: [
       "**Demande :** le client écrit à contact@btpia.eu qu'il part chez un autre fournisseur, qu'il reprend ses données chez lui ou qu'il veut leur effacement. Il choisit la date, avec un préavis de deux mois au plus. Aucun préavis minimum n'est exigé.",
       "**Transfert :** il se termine 30 jours au plus après la fin du préavis. Le service continue pendant ce temps, avec le même niveau de sécurité. L'éditeur aide raisonnablement le client et le fournisseur qu'il désigne, donne les informations utiles à son départ et signale les risques de coupure qu'il connaît.",
       "**Délai plus long :** si 30 jours sont techniquement impossibles, l'éditeur le justifie sous 14 jours ouvrés et propose une date, à sept mois au plus. Le client peut aussi prolonger le transfert une fois, pour la durée qui lui convient.",
       "**Récupération :** les données restent téléchargeables au moins 30 jours après le transfert.",
       "**Effacement :** elles sont ensuite effacées en totalité, sauf ce que la loi oblige à garder.",
       "**Fin du contrat :** il prend fin quand le transfert est réussi, ou à la fin du préavis si le client demande seulement l'effacement. L'éditeur le confirme par email.",
       "**Frais :** aucun frais de départ. L'abonnement reste dû jusqu'à la fin du contrat."
      ],
      ordered: true
     },
     "**Données transférables :** entreprise et utilisateurs, clients, prospects, chantiers, tâches, planning, équipes, heures, absences, devis, factures, paiements, dépenses, achats, stocks, messages, conversations avec l'assistant, automatisations, relevés d'appareils, plans, photos et documents. Les données sont fournies en JSON, les écritures et paiements en format texte ou CSV, les fichiers dans leur format d'origine. L'éditeur prépare une archive des fichiers sur demande.",
     "**Données non transférables :** code du logiciel, consignes internes de l'IA, clés et secrets de sécurité, journaux techniques et mesures internes de fonctionnement. Cette exclusion protège la sécurité et le secret des affaires. Elle ne doit pas gêner le départ.",
     "Les pays où se trouvent les serveurs et les mesures contre l'accès d'autorités étrangères sont publiés sur la page [Confidentialité](/confidentialite#serveurs)."
    ]
   },
   {
    n: "1.11",
    title: "Données après la fin",
    body: [
     "Sans demande d'effacement, l'éditeur garde les données jusqu'à 12 mois après la fin de l'essai ou de l'abonnement, pour permettre une reprise. Il prévient par email 30 jours avant de les effacer. Le client peut demander l'effacement plus tôt.",
     "Le client télécharge avant ce terme ce qu'il doit conserver, notamment ses factures et son Journal des paiements."
    ]
   },
   {
    n: "1.12",
    title: "Ce que fait l'éditeur",
    body: [
     "L'éditeur fournit le service avec le soin d'un professionnel, corrige les défauts et protège les accès. La base des entreprises abonnées est sauvegardée chaque jour. Pendant l'essai gratuit, le client garde une copie de ce qui compte pour lui. C'est une obligation de moyens : il ne promet pas un service sans interruption ni une sécurité absolue. Il annonce les coupures prévues quand il le peut.",
     "Le support répond par l'application ou par email, les jours ouvrés, dans les meilleurs délais."
    ]
   },
   {
    n: "1.13",
    title: "Ce que fait le client",
    body: [
     {
      items: [
       "Il donne des informations exactes, protège ses accès et retire ceux des personnes qui partent.",
       "Il vérifie ses devis, factures, prix, taux de TVA et mentions avant l'envoi.",
       "Il respecte ses propres obligations : assurances, sécurité, droit du travail, impôts, information de ses salariés.",
       "Il dispose des droits et accords nécessaires pour les photos, textes et contacts qu'il ajoute.",
       "Il ne copie pas le logiciel, n'en contourne pas les protections et ne perturbe pas les autres clients."
      ]
     }
    ]
   },
   {
    n: "1.14",
    title: "Envois, appels et prospection",
    body: [
     "Le client décide de ses campagnes et des envois automatiques qu'il active. Il en est l'expéditeur. Il ne contacte que les personnes qu'il a le droit de contacter, respecte les refus et n'appelle pas un particulier sans l'accord exigé par la loi.",
     "Il fixe lui-même le plafond des commandes envoyées seules à ses fournisseurs. Une commande passée sous ce plafond l'engage.",
     "L'éditeur peut bloquer un envoi illégal, trompeur ou massif."
    ]
   },
   {
    n: "1.15",
    title: "Téléphone, SMS et WhatsApp",
    body: [
     "Le numéro, les appels et les SMS sont fournis par Telnyx. WhatsApp est fourni par Telnyx et Meta. Le client donne les justificatifs demandés et respecte leurs règles d'usage.",
     "L'agent vocal prend des messages. Il annonce qu'il est automatique et ne s'engage ni sur un prix ni sur une date. Il ne remplace pas une ligne téléphonique et **ne permet pas d'appeler les secours**.",
     "Avant l'attribution d'un numéro, le client reçoit le nom de l'opérateur, les règles d'usage du numéro et les conditions pour le garder s'il part."
    ]
   },
   {
    n: "1.16",
    title: "BTP IA Paiements",
    body: [
     "Les paiements des clients de l'artisan sont traités par Stripe, prestataire de services de paiement. L'éditeur fournit seulement les écrans. Il ne reçoit, ne garde et ne transfère jamais cet argent.",
     {
      items: [
       "**Contrat avec Stripe :** l'artisan accepte le [contrat de compte connecté de Stripe](https://stripe.com/fi/legal/connect-account). Stripe vérifie son identité et peut refuser ou suspendre un compte.",
       "**Frais :** l'éditeur ne prend aucune commission. Les frais de Stripe sont affichés avant l'activation et payés par l'artisan. Il ne peut pas les ajouter au prix payé par son client.",
       "**Contestations :** l'artisan répond des travaux, des remboursements et des paiements contestés.",
       "**Contrat signé chez un particulier :** aucun paiement avant la fin des sept jours prévus par la loi, sauf exception légale. L'artisan indique honnêtement où et comment le contrat a été signé.",
       "**Paiement en 2 ou 3 fois :** c'est un délai accordé par l'artisan, sans frais ni intérêts. L'artisan garde le risque d'impayé."
      ]
     },
     "Klarna est un organisme de crédit indépendant. Si l'artisan le propose, Klarna décide seul d'accepter le client et porte le risque d'impayé. Ses frais sont affichés avant l'activation et payés par l'artisan. L'artisan ne conseille pas de prendre un crédit, ne remplit pas la demande à la place de son client et propose toujours un autre moyen de payer."
    ]
   },
   {
    n: "1.17",
    title: "Option site web",
    body: [
     "L'option se paie une seule fois, à la commande, au prix affiché avant le paiement. Ce prix comprend la création du site, sa mise en ligne et la première année de son adresse internet.",
     {
      items: [
       "**Hébergement :** il est compris tant que l'abonnement BTP IA dure. **Si l'abonnement s'arrête, le site n'est plus en ligne.** Le client en est informé avant de payer.",
       "**Adresse internet :** elle est enregistrée au nom du client, qui la garde. Il paie son renouvellement après la première année.",
       "**Contenu :** le client est l'éditeur de son site. Il fournit les mentions légales et le nom de son médiateur, et répond de ce qu'il affirme. Il garde ses textes et ses photos.",
       "**Modèle et photos d'illustration :** ils restent à l'éditeur ou à leurs auteurs. Le client les utilise sur son site tant qu'il est hébergé.",
       "**Arrêt par l'éditeur :** si l'éditeur met fin au service sans faute du client dans les 12 mois du paiement, il rembourse la part des 12 mois restants."
      ]
     }
    ]
   },
   {
    n: "1.18",
    title: "Contenus interdits",
    body: [
     "Sont interdits les contenus illégaux, trompeurs, haineux, dangereux ou qui portent atteinte aux droits d'une autre personne.",
     "Chacun peut signaler un contenu à contact@btpia.eu, en indiquant son adresse, le problème et ses coordonnées. Une personne examine le signalement et répond. Si l'éditeur retire un contenu ou suspend un compte, il en donne par écrit la raison, les faits et les moyens de contester."
    ]
   },
   {
    n: "1.19",
    title: "Intelligence artificielle",
    body: [
     "L'assistant peut se tromper. Ses réponses, métrés, images et vues 3D sont des aides. Ils ne remplacent ni une étude technique, ni un calcul de structure, ni un conseil juridique ou fiscal. Le client relit tout ce qui engage son entreprise et choisit ce que l'IA peut faire seule.",
     "Le client n'utilise pas l'IA pour recruter, noter, sanctionner ou licencier une personne. Il ne présente pas une image créée par l'IA comme une photo réelle.",
     "L'éditeur n'utilise pas les données du client pour entraîner une IA et choisit des prestataires qui s'y engagent aussi."
    ]
   },
   {
    n: "1.20",
    title: "Responsabilité",
    body: [
     "Chaque partie répond des dommages directs et prévisibles causés par sa faute. Un dommage indirect, comme la perte d'un chantier espéré ou une atteinte à l'image, n'est pas indemnisé.",
     "**Sur douze mois, la responsabilité totale de l'éditeur est limitée au montant HT payé ou dû par le client pendant les douze mois précédant le dommage, avec un minimum de 1 500 €.** Le prix tient compte de cette limite.",
     "Cette limite ne s'applique pas en cas de faute lourde ou volontaire, de dommage corporel, ou lorsque la loi l'interdit. Elle ne réduit pas les droits des personnes dont les données sont traitées.",
     "L'éditeur ne répond pas d'une information fausse donnée par le client, ni de la panne d'un service que le client a choisi et relié lui-même."
    ]
   },
   {
    n: "1.21",
    title: "Propriété et confidentialité",
    body: [
     "Le logiciel reste à l'éditeur. Le client reçoit un droit d'usage personnel, non exclusif, pour la durée de l'abonnement. Les données et documents du client restent à lui. L'éditeur les utilise seulement pour fournir le service.",
     "Chaque partie garde secrètes les informations confidentielles de l'autre pendant le contrat et cinq ans après. L'éditeur ne cite pas le client comme référence sans son accord écrit."
    ]
   },
   {
    n: "1.22",
    title: "Autres règles",
    body: [
     {
      items: [
       "**Force majeure :** une partie empêchée par un événement extérieur, imprévisible et insurmontable n'est pas en faute. Après 30 jours, chacune peut mettre fin au contrat.",
       "**Reprise du contrat :** le client accepte d'avance que le contrat passe à une société qui reprend BTP IA. Il est prévenu 30 jours avant et peut résilier sans frais.",
       "**Preuve :** les journaux du service peuvent servir de preuve. Chaque partie peut prouver le contraire.",
       "**Clause annulée :** si une clause est annulée, les autres restent valables."
      ]
     }
    ]
   },
   {
    n: "1.23",
    title: "Désaccord",
    body: [
     "Le droit français s'applique. Les parties cherchent d'abord une solution amiable pendant 30 jours, sauf urgence.",
     "**Si les deux parties sont commerçantes, le tribunal compétent est le tribunal de commerce, ou le tribunal des activités économiques du siège de l'éditeur.** Dans les autres cas, le tribunal est celui prévu par la loi."
    ]
   }
  ]
 },
 {
  id: "donnees",
  title: "Contrat de données personnelles",
  sections: [
   {
    n: "2.1",
    title: "Qui décide",
    body: [
     "Le client est responsable des données de ses clients, salariés, sous-traitants et contacts. L'éditeur les traite pour lui, comme sous-traitant. L'éditeur est lui-même responsable des comptes, de la facturation, de la sécurité et du support."
    ]
   },
   {
    n: "2.2",
    title: "Ce qui est traité",
    body: [
     {
      head: ["Élément", "Détail"],
      rows: [
       ["But", "Fournir les fonctions de BTP IA choisies par le client"],
       ["Opérations", "Enregistrer, classer, afficher, envoyer, transcrire, analyser par l'IA, sauvegarder, effacer"],
       ["Personnes", "Utilisateurs, salariés, clients, prospects, appelants, sous-traitants, fournisseurs, visiteurs du site de l'artisan, personnes visibles sur les photos"],
       ["Données", "Identité, coordonnées, chantiers, devis, factures, paiements, heures, absences, attestations, messages, transcriptions, photos, documents, mesures et positions des appareils connectés"],
       ["Données sensibles", "Absence pour maladie et arrêt de travail envoyé par le salarié"],
       ["Durée", "Celle du contrat, puis les délais des articles 1.10 et 1.11"]
      ]
     },
     "Le justificatif d'un arrêt n'est lisible que par le salarié et les responsables des absences. Le client n'enregistre ni diagnostic, ni autre donnée de santé, ni opinion, religion ou appartenance syndicale."
    ]
   },
   {
    n: "2.3",
    title: "Engagements de l'éditeur",
    body: [
     {
      items: [
       "**Instructions :** il agit seulement sur instruction écrite du client, donnée par ce contrat, les réglages de l'application ou un email. Si la loi l'oblige à faire autre chose, il prévient le client avant, sauf interdiction.",
       "**Instruction illégale :** il prévient aussitôt le client si une instruction lui paraît contraire à la loi.",
       "**Aucune réutilisation :** il ne vend pas les données et ne les utilise pas pour son propre compte.",
       "**Secret :** seules les personnes qui en ont besoin et sont tenues au secret y accèdent. Le support entre dans un compte seulement avec l'accord du client, pour une durée limitée et en lecture seule.",
       "**Droits des personnes :** il transmet au client toute demande reçue et l'aide à répondre dans le délai légal d'un mois.",
       "**Aide :** il aide le client pour la sécurité, les analyses d'impact et les échanges avec la CNIL.",
       "**Preuves et contrôle :** il fournit les informations utiles et accepte un audit par an, annoncé 30 jours avant, y compris sur place. Un audit supplémentaire est possible après une fuite ou à la demande de la CNIL. Chacun paie ses propres frais."
      ],
      ordered: true
     }
    ]
   },
   {
    n: "2.4",
    title: "Sécurité",
    body: [
     {
      items: [
       "Échanges chiffrés et mots de passe protégés par un calcul irréversible.",
       "Données séparées entre entreprises, droits selon le rôle.",
       "Double authentification proposée à tous, et obligatoire pour l'administration de BTP IA.",
       "Journal des actions et limitation des tentatives de connexion.",
       "Sauvegardes quotidiennes de la base pour les entreprises abonnées. Elles s'effacent seules après une durée limitée, donnée sur demande."
      ]
     }
    ]
   },
   {
    n: "2.5",
    title: "Prestataires",
    body: [
     "Le client autorise les prestataires ci-dessous. La liste des prestataires actifs est tenue à jour sur la page Confidentialité.",
     {
      head: ["Prestataire", "Rôle", "Lieu annoncé"],
      rows: [
       ["Supabase", "Base de données et fichiers", "Irlande"],
       ["Vercel", "Hébergement de l'application", "Irlande, société américaine"],
       ["Anthropic", "Assistant et lecture par l'IA", "États-Unis et autres pays"],
       ["Mistral AI", "Transcription de la voix", "Europe"],
       ["ElevenLabs", "Voix naturelle et transcription", "États-Unis"],
       ["Google (Gemini)", "Images du projet fini", "Pays où Google est présent"],
       ["Telnyx", "Téléphone, SMS et WhatsApp", "Hors Europe possible"],
       ["Meta", "WhatsApp", "Hors Europe possible"],
       ["Cloudflare", "Relais des appels entre collègues", "Réseau mondial, société américaine"],
       ["Resend", "Envoi des emails", "Hors Europe possible"],
       ["Stripe", "Paiement", "Hors Europe possible"]
      ]
     },
     "Stripe et Meta peuvent aussi être responsables de certains traitements qu'ils font pour leur propre compte.",
     "L'éditeur annonce tout nouveau prestataire par email au moins 30 jours avant. Le client peut s'y opposer. Sans solution, il résilie sans frais et la période non utilisée est remboursée.",
     "L'éditeur impose à chaque prestataire une protection équivalente et répond de ses manquements. Si l'éditeur disparaît ou devient insolvable, le client peut demander directement au prestataire l'effacement ou la remise de ses données."
    ]
   },
   {
    n: "2.6",
    title: "Hors d'Europe",
    body: [
     "Une donnée ne sort de l'Espace économique européen qu'avec une garantie du RGPD : pays reconnu par la Commission européenne ou clauses types de la Commission, avec des protections supplémentaires si nécessaire. Le client donne instruction d'utiliser les prestataires de la liste dans ces conditions."
    ]
   },
   {
    n: "2.7",
    title: "Fuite de données",
    body: [
     "L'éditeur prévient le client dès que possible, et au plus tard 48 heures après avoir découvert la fuite. Il indique les faits, les données et personnes touchées, les conséquences probables, les mesures prises et une personne à contacter. Il complète ensuite ces informations.",
     "Le client décide de prévenir la CNIL et les personnes concernées. Il dispose en principe de 72 heures pour la CNIL."
    ]
   },
   {
    n: "2.8",
    title: "Suspension et fin",
    body: [
     "Si l'éditeur ne respecte pas ce contrat, le client peut demander l'arrêt du traitement. Sans correction sous un mois, il peut résilier sans frais.",
     "À la fin, le client choisit entre récupérer ses données puis les faire effacer, ou les faire effacer directement. L'éditeur confirme l'effacement par écrit. Les copies de sauvegarde restent protégées jusqu'à leur effacement automatique."
    ]
   }
  ],
  intro: "Ce contrat applique l'article 28 du règlement général sur la protection des données (RGPD). Il est accepté en même temps que les conditions de vente."
 }
];
