---
volume: "05"
section: "2 — L'intégration dans une instance Starnet réelle"
pages_source: "81-82"
statut: proposition
theme: "inventaire des composants, tableau de correspondance, OpenClaw, procédure de raccordement"
---

# 2 — L'intégration dans une instance Starnet réelle

> PDF p. 81-82 · document p. 4/20 et 5/20. Statut : proposition.

## Ce que dit la page

La première mission consiste à **inventorier les composants réellement présents** dans Starnet : orchestrateur, registre d'agents, stockage de mémoire, gestion de secrets, planification, files de tâches, observabilité, facturation et interfaces externes. L'inventaire distingue « service existant testé », « service annoncé mais non vérifié » et « service à créer ».

Le résultat est un **tableau de correspondance** entre les besoins ATLAS et les services disponibles. Pour chaque besoin, le responsable décrit comment l'intégration sera réalisée, quel test la valide, quelles données seront accessibles et quel coût elle entraîne. Cette étape évite de faire dépendre tout le programme d'un nom de service ou d'une API supposée.

## Détail page par page

### p. 81 — Inventaire, correspondance, OpenClaw, réversibilité

- **Idée directrice.** L'intégration commence par la preuve de ce qui existe, pas par l'hypothèse d'une plateforme mondiale.
- **Composants à inventorier.** Orchestrateur, registre d'agents, stockage de mémoire, gestion de secrets, planification, files de tâches, observabilité, facturation, interfaces externes.
- **Trois statuts d'inventaire.** « Service existant testé », « service annoncé mais non vérifié », « service à créer ».
- **Contenu obligatoire du tableau de correspondance.** Pour chaque besoin : mode d'intégration, test de validation, données accessibles, coût entraîné.
- **OpenClaw.** Peut être « un moteur d'agents candidat si c'est le composant retenu dans Starnet ». Sa documentation décrit des agents avec espaces de travail, répertoires d'état et sessions distincts. Elle précise aussi qu'« un espace de travail ne constitue pas à lui seul un bac à sable ». Les permissions, conteneurs et accès réels doivent être vérifiés séparément. Référence [1], **non vérifiée en ligne** dans cette passe.
- **Exigence d'architecture.** L'architecture doit accepter le remplacement d'un moteur d'agents ou d'un fournisseur de modèles. Les identifiants, contrats de données, mandats et états de missions restent dans le référentiel du programme. Un agent peut être redémarré « sans reconstruire ses engagements à partir d'une longue conversation ».
- **Ce qui reste ouvert.** Le composant réellement retenu dans Starnet n'est pas nommé. Aucun coût, aucune donnée et aucun test ne sont encore renseignés.
- **Engagement créé.** Produire l'inventaire et le tableau de correspondance avant tout raccordement.

### p. 82 — Procédure de raccordement proposée

- **Idée directrice.** Le pilote commence dans un espace dédié et prouve d'abord la circulation d'une mission entre deux équipes.
- **Séquence proposée.**
  1. Un agent permanent reçoit une identité et un mandat de lecture.
  2. Il produit un objet de test, le transmet à une deuxième équipe et laisse une trace de coût et de provenance.
  3. Le test suivant ajoute une action réversible.
  4. Le test suivant ajoute une reprise après interruption.
  5. La publication en production intervient lorsque le routage, les permissions, la persistance et le retrait d'accès ont été démontrés.
- **Périmètre du premier raccordement.** Il « n'exige pas une plateforme mondiale ». Il doit prouver qu'une mission passe d'une équipe à une autre avec son contexte utile, ses droits et son historique.
- **Connecteurs.** Les connecteurs supplémentaires sont ajoutés selon les contrats du volume 02.
- **Ce qui reste ouvert.** Aucun calendrier, aucun environnement nommé, aucun critère chiffré de réussite du pilote n'est donné.
- **Engagement créé.** Ne publier en production qu'après démonstration du routage, des permissions, de la persistance et du retrait d'accès.

## Ce qui reste ouvert

- Nom du moteur d'agents et des services Starnet réellement disponibles (p. 81).
- Coûts d'intégration par besoin (p. 81).
- Durée et critères chiffrés du pilote (p. 82).

## Engagements créés

- Inventorier les neuf familles de composants et classer chaque service en testé, annoncé non vérifié ou à créer (p. 81).
- Remplir un tableau de correspondance besoin → intégration → test → données → coût (p. 81).
- Vérifier séparément permissions, conteneurs et accès d'OpenClaw, sans confondre espace de travail et bac à sable (p. 81).
- Garder identifiants, contrats, mandats et états de mission dans le référentiel du programme (p. 81).
- Exécuter le pilote dans un espace dédié, avec trace de coût et de provenance (p. 82).
