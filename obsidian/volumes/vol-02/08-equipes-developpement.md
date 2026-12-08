---
volume: 02
section: 8
titre: "Équipes de développement et modes de livraison"
pages_source: [15, 16]
pages_pdf: "34, 35"
statut: proposition
theme: "Sept responsabilités d'ingénierie, boucle produit, revues et démonstration"
---

# 8 — Équipes de développement et modes de livraison

Pages 15 (après le schéma de boucle) et 16 (jusqu'au titre « 9 Infrastructure et déploiement »).

## Page 15 (PDF 34) — boucle produit et cinq responsabilités

**Idée.** La page ouvre une boucle entre découverte, données, laboratoire, commercial, cockpit et ML, puis décrit cinq des sept responsabilités d'ingénierie.

**Chiffres et noms.** Schéma : Découverte (« Sources et capacités »), Données (« Versions qualifiées »), Laboratoire (« Études reproductibles »), Commercial (« Besoins et résultats »), Cockpit (« Couches et missions »), ML (« Modèles évalués »). Légende : « Chaque passage conserve version, preuves, droits et coût » et « Boucle proposée : les résultats autorisés orientent les recherches et les versions suivantes. » « Sept responsabilités » au total. Rôles cités ici : ATL-PLATFORM-CONNECTORS, ATL-DATA-PIPELINES, ATL-DEV-FRONTEND, ATL-DEV-GEO, ATL-TRUST-REVIEW.

**Définitions.**
- Organisation : « L'ingénierie est organisée en sept responsabilités, qui peuvent débuter comme petits groupes partageant des spécialistes. Un rôle d'agent permanent conserve les décisions techniques de son domaine ; les tâches de codage ponctuelles sont exécutées dans des branches isolées, avec revue. Le nombre de groupes ne constitue pas un plan automatique de recrutement. »
- **Plateforme** (ATL-PLATFORM-CONNECTORS) : possède la passerelle d'intégration, les files, la gestion des secrets et les adaptateurs. Reçoit les CC qualifiées, livre des contrats d'outils testés. Indicateur : « stabilité par version et la facilité de retrait ». Accès de développement séparés des identifiants productifs.
- **Données** (ATL-DATA-PIPELINES, « rôle additionnel proposé ») : possède ingestion, transformations et catalogues. Reçoit SC, CC et règles qualité ; livre DV reproductibles. Suit « le délai entre disponibilité fournisseur et publication correcte ». « Il ne possède pas les droits d'entraînement du seul fait de pouvoir lire une table. »
- **Interface** (ATL-DEV-FRONTEND) : possède navigation, accessibilité et parcours de mission. Reçoit LS et tests utilisateurs, livre des interfaces « évaluées sur ordinateur et mobile ». Mesure « compréhension, temps jusqu'à une action utile et erreurs de sélection ». « Aucun secret fournisseur n'est envoyé au navigateur. »
- **Géospatial** (ATL-DEV-GEO) : possède index, tuiles, projections et croisements. Reçoit les contraintes des couches, livre services géographiques et preuves de justesse. Suit « latence selon volume, erreurs aux frontières et cohérence entre niveaux de zoom ». « Ses calculs n'étendent pas les licences des données utilisées. »
- **Sécurité** (ATL-TRUST-REVIEW) : possède modélisation des menaces, revue d'accès et tests adversariaux. « Il conserve une capacité indépendante de contester une livraison. »

**Décidé.** Sept responsabilités d'ingénierie, avec un agent permanent qui garde les décisions techniques de son domaine. Les tâches de codage ponctuelles passent par des branches isolées avec revue. Les identifiants de développement et de production sont séparés.

**Ouvert.** Le contenu exact de chaque domaine n'est pas réparti en tâches. Les effectifs ne sont pas donnés, et « le nombre de groupes ne constitue pas un plan automatique de recrutement ».

**Engagement.** Aucune équipe ne publie hors de son domaine. Aucune donnée lue ne donne droit d'entraîner un modèle. Le retrait d'un composant doit être aussi simple que son ajout.

## Page 16 (PDF 35) — deux responsabilités restantes et règles de changement

**Idée.** La page termine les sept responsabilités et pose les règles de changement et de revue.

**Chiffres et noms.** Deux rôles : ATL-PLATFORM-SRE (Exploitation), ATL-DEV-QA (« rôle additionnel »). Les sept domaines : Plateforme, Données, Interface, Géospatial, Sécurité, Exploitation, Qualité produit.

**Définitions.**
- **Exploitation** : ATL-PLATFORM-SRE « possède observabilité, sauvegardes et reprise ».
- **Qualité produit** : ATL-DEV-QA « possède les scénarios de recette transversaux et les régressions utilisateurs ». Il reçoit REL et jeux de référence, émet « une décision argumentée ». « Son indicateur est l'erreur importante échappée, pas le nombre de tests exécutés. »
- Règle de changement : « Chaque changement comporte problème, comportement attendu, contrat modifié et preuve de validation. Un lot se termine par une démonstration du résultat sur une mission. Les revues évitent d'approuver séparément une interface, une API et un jeu de données qui ne fonctionnent jamais ensemble. »

**Décidé.** Un lot se juge sur une démonstration de mission, pas sur une liste de tests. La qualité se mesure aux erreurs importantes échappées.

**Ouvert.** Les seuils d'« erreur importante » ne sont pas définis. Les jeux de référence ne sont pas décrits.

**Engagement.** Aucune livraison sans preuve de validation et sans démonstration sur une mission réelle.

## Ce que la section laisse à faire

- Décrire la boucle produit entre découverte, données, laboratoire, commercial, cockpit et ML, avec versions, preuves, droits et coût à chaque passage (p15).
- Nommer les titulaires des deux rôles additionnels proposés : ATL-DATA-PIPELINES et ATL-DEV-QA (p15, p16).
- Écrire les jeux de référence et la définition d'une erreur importante (p16).
- Séparer les identifiants de développement et de production pour chaque domaine (p15).
