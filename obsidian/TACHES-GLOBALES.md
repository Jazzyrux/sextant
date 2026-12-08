---
titre: "Tâches globales — fusion des six TACHES.md"
type: taches-globales
statut: proposition
date_passe: "2026-12-08"
source: "volumes/vol-01 à vol-06, TACHES.md"
---

# Tâches globales

Fusion des six `TACHES.md` : **503 tâches sources ramenées à 52 actions consolidées**, en dix
thèmes. Une action écrite par deux volumes n'apparaît qu'une fois, et la case nomme les deux
origines. Chaque case garde ses numéros de tâches sources, sa page, sa dépendance et son risque.

Règles de fusion : doublon exact entre volumes → une case, deux origines citées ; tâches voisines
d'une même section, de même dépendance et de même risque → une case, numéros listés. Le détail reste
dans les six listes de volume ([[volumes/vol-01/TACHES|v01]], [[volumes/vol-02/TACHES|v02]],
[[volumes/vol-03/TACHES|v03]], [[volumes/vol-04/TACHES|v04]], [[volumes/vol-05/TACHES|v05]],
[[volumes/vol-06/TACHES|v06]]). Rien n'est ajouté qui ne soit écrit dans l'une d'elles.

## A. Autorisation et mandats

Sources : [[volumes/vol-01/08-preserver-les-options|V01 §8]] · [[volumes/vol-05/04-agents-permanents-mandats|V05 §4]] · [[volumes/vol-06/04-enveloppe-reproduction|V06 §4]]

- [ ] **A1** Règle d'autorité : connaître une ressource ne donne pas le droit de l'engager ; escalade hors mandat. — V01 T13, T30, p. 5, 8 · dép. T09 · risque : engagement sans mandat.
- [ ] **A2** Mandat de portefeuille (six paramètres), périmètre de l'incubateur, actes réservés à la maison mère. — V06 T01, T04, T05, T18, p. 100-103 · dép. T03 · risque *jur.* : engagement sans mandat.
- [ ] **A3** Refuser toute extension de mandat venant d'un texte Internet, d'un document client ou d'un message entre agents. — **V05 T14, p. 83** et **V06 T14, p. 102** · dép. A2 · risque : autorité détournée.
- [ ] **A4** Trancher les décisions humaines : pays pilote, première mission payante, budget, responsables, évaluateur indépendant. — V05 T54, p. 97 ; V03 T65, p. 58 ; V04 T122, p. 17 ; V06 T116-T121, p. 113 · dép. inventaire · risque : contrats figés sur des hypothèses.
- [ ] **A5** Un responsable humain nommé par étude, par équipe, par cellule et par mise en production. — V03 T01, p. 44 ; V04 T04, T67, p. 3, 12 ; V06 T13, T120, p. 102, 113 · dép. — · risque : responsabilité portée par un agent.

## B. Connaître l'existant

Sources : [[volumes/vol-02/01-mandat-et-decisions|V02 §1]] · [[volumes/vol-05/02-integration-instance-starnet|V05 §2]] · [[volumes/vol-04/01-capacites-verifiables|V04 §1]]

- [ ] **B1** Auditer Starnet et OpenClaw : orchestrateur, registre, mémoire, secrets, files, observabilité, facturation. — V02 §1 p. 3 et §9 p. 16 ; V05 T04-T06, p. 81 ; V04 T01, p. 3 · dép. accès réel · risque : service supposé inexistant.
- [ ] **B2** Tableau besoin → intégration → test → données → coût ; classer chaque service en testé, annoncé non vérifié ou à créer. — V05 T05, p. 81 · dép. B1 · risque : intégration ni testée ni chiffrée.
- [ ] **B3** Tester la séparation réelle des stockages, permissions et environnements de plugins entre agents. — V02 §1 p. 3 ; V05 T06, p. 81 · dép. B1 · risque : espace de travail pris pour un bac à sable.
- [ ] **B4** Six capacités vérifiables avec périmètre, preuves et mesure ; couverture déclarée sur six axes. — V04 T02-T03, p. 3-4 · dép. B1 · risque : couverture présentée comme capacité.

## C. Sources, droits et données

Sources : [[volumes/vol-02/06-decouverte-sources-mcp|V02 §6]] · [[volumes/vol-04/04-donnees-et-droits|V04 §4]] · [[volumes/vol-06/09-produits-numeriques-donnees|V06 §9]]

- [ ] **C1** Droits des seize familles et SourceCard par fournisseur : lecture, cache, affichage, enrichissement, redistribution, entraînement, commerce. — V02 §4 p. 9-10 ; V04 T24-T25, p. 6-7 ; V06 T51, p. 106 · dép. contrats · risque : usage sans droit.
- [ ] **C2** Registre des lacunes, version MCP gelée, grille de notation des connecteurs (30/20/20/15/15). — V02 §6 p. 12-13 · dép. audit · risque : connecteur adopté sans couverture mesurée.
- [ ] **C3** Harnais de tests adversariaux ; séparation du chemin de lecture et du chemin d'action. — V02 §6 p. 13 · dép. bac à sable · risque : action exécutée hors mission.
- [ ] **C4** DatasetVersion, provenance et deux temps (`event_time`, `valid_time`, `known_at`) par transformation. — V02 §7 p. 14 ; V04 T26, T34-T35, p. 7 · dép. C1 · risque : fuite temporelle.
- [ ] **C5** Idempotence des reprises et propagation d'un retrait de droits aux caches et dérivés. — V02 §7 p. 14 ; V01 T43, p. 12 ; V06 T81, p. 110 · dép. C4 · risque : double exécution, donnée retirée servie.
- [ ] **C6** Isoler par client index, caches, journaux, évaluations et adaptateurs. — V04 T28-T29, p. 7 · dép. C4 · risque : fuite entre clients.

## D. Objets et interfaces

Sources : [[volumes/vol-04/10-interfaces-livrables|V04 §10]] · [[volumes/vol-02/13-fiches-manifeste|V02 §13]] · [[volumes/vol-06/16-interfaces-equipes|V06 §16]]

- [ ] **D1** Chaîne SC → DV → ER → MC → REL et champs communs sur chaque objet. — V04 T69-T71, p. 12 ; V02 §13 p. 20 ; V06 T90, p. 111 · dép. C1 · risque : objet non traçable.
- [ ] **D2** Quatre critères d'acceptation ; quarantaine de tout objet à interface invalide. — V04 T72-T73, p. 13 · dép. D1 · risque : livrable accepté sans preuve.
- [ ] **D3** Manifestes d'agents, politiques résolues par des services réels avant exécution. — V02 §13 p. 20 ; V05 T53, p. 96 · dép. A2 · risque : manifeste non raccordé.
- [ ] **D4** Un DecisionRecord par changement de priorité, passage d'objet ou arbitrage d'arrêt. — V05 T49, p. 93-94 ; V06 T91, p. 111 · dép. D1 · risque : décision sans preuve.

## E. Laboratoire et qualité

Sources : [[volumes/vol-03/04-parcours-complet-etude|V03 §4]] · [[volumes/vol-03/08-incertitude-calibration-contexte|V03 §8]] · [[volumes/vol-04/08-evaluation-qualite-limites|V04 §8]]

- [ ] **E1** ResearchBrief (décision, options, population, horizon, coût d'une erreur) et protocole préenregistré. — V03 T11, T13, T18, p. 47-48 · dép. A5 · risque : analyse choisie après les résultats.
- [ ] **E2** ExperimentRun complet ; rejeu des indicateurs décisifs avant de statuer. — V03 T15-T16, p. 47 ; V04 T49-T50, p. 9 · dép. E1 · risque : étude non reproductible.
- [ ] **E3** Identification causale justifiée, comparaisons multiples corrigées, taille d'échantillon calculée. — V03 T26-T28, p. 49-50 · dép. E1 · risque : multiplicité qui fabrique des résultats.
- [ ] **E4** Distributions et bornes documentées ; scénarios au lieu de probabilités sans distribution ; score de calibration. — V03 T29-T31, p. 50 ; V04 T62, p. 11 · dép. E2 · risque : probabilité décorative.
- [ ] **E5** Huit mesures de qualité ; statut « données insuffisantes » conservé. — V03 T55-T56, p. 56-57 ; V04 T57-T58, p. 10 · dép. E2 · risque : moyenne qui masque un segment.
- [ ] **E6** Contrat versionné par simulateur : domaine, tolérances, cas limites. — V03 T33-T36, p. 51 · dép. E2 · risque : simulateur utilisé hors validité.

## F. Modèles et promotion

Sources : [[volumes/vol-04/06-references-avant-adaptation|V04 §6]] · [[volumes/vol-04/11-promotion-incidents|V04 §11]] · [[volumes/vol-04/14-backlog-trajectoire|V04 §14]]

- [ ] **F1** Benchmark à trois bras ; franchir M0 avant toute adaptation. — V04 T41, T44, p. 8 · dép. C4 · risque : référence non mesurée.
- [ ] **F2** LoRA ou préentraînement seulement sur preuve de lacune, corpus autorisé et budget complet. — V04 T22, T45-T46, p. 6, 9 · dép. F1 · risque : investissement sans preuve.
- [ ] **F3** Dossier d'entraînement (DV figée, annotations, test indépendant, rétention) ; rejet des sept motifs. — V04 T48, T52-T55, p. 9-10 · dép. C4 · risque : fuite train/test.
- [ ] **F4** Champion/challenger, observation puis canari limité, paquet de retour arrière. — V04 T77-T80, p. 13-14 · dép. F1 · risque : régression non détectée.
- [ ] **F5** Incidents classés et corrigés, jeu de régression, post-analyse. — V04 T81-T83, p. 14 · dép. F4 · risque : incident rejoué.

## G. Équipes et isolation

Sources : [[volumes/vol-02/02-organisation-et-responsabilites|V02 §2]] · [[volumes/vol-02/10-exploitation-incidents|V02 §10]] · [[volumes/vol-06/14-infrastructure-isolee|V06 §14]]

- [ ] **G1** Identité, mandat, mémoire, file de travail et accès isolés pour chaque agent. — V02 §2 p. 4-8 ; V04 T66, p. 11 · dép. B1 · risque : accès partagés.
- [ ] **G2** Identifiants révocables par cellule, quotas et réservation de dépense atomique. — V02 §2 p. 7-8 ; V06 T79, T82-T83, p. 110 · dép. G1 · risque : dépassement par concurrence.
- [ ] **G3** Procédures d'incident, objectifs de service, suspension des nouveautés après incident. — V02 §10 p. 17-18 · dép. G2 · risque : incident traité sans rôle nommé.
- [ ] **G4** Revues quotidienne, hebdomadaire, mensuelle et trimestrielle avec leurs objets. — V04 T87, p. 14 ; V05 T48, p. 93 ; V06 T96, p. 112 · dép. G2 · risque : pilotage sans données.

## H. Argent et consolidation

Sources : [[volumes/vol-05/10-ca-et-autres-mesures|V05 §10]] · [[volumes/vol-05/13-couts-a-couvrir|V05 §13]] · [[volumes/vol-06/12-consolidation-revenus|V06 §12]]

- [ ] **H1** Séparer revenu reconnu, ARR, commandes signées, encaissements, volume et résultat. — V05 T32, p. 88 ; V06 T68, p. 109 · dép. H2 · risque : commande prise pour revenu.
- [ ] **H2** Reconnaissance du revenu et traitement des instruments définis par un comptable compétent (IFRS 15, IFRS 9, principal ou agent). — V05 T33, p. 88 ; V06 T46, T62, T122, p. 106-113 · dép. — · risque : comptes non auditables.
- [ ] **H3** Coût décomposé (ingestion, stockage, recherche, calcul, inférence, humain), rapporté à la réponse acceptée. — V04 T90-T92, p. 14 ; V02 §11 p. 18-19 · dép. instrumentation · risque : marge déclarative.
- [ ] **H4** Plafonds (mission, veille, essai, ER, équipe, client) et autorité qui coupe une file. — V01 T28, p. 8 ; V02 §11 p. 19 ; V04 T97, p. 15 · dép. H3 · risque : dérive de coût.
- [ ] **H5** Éliminer redevances, prestations croisées et ventes internes ; suivre l'écosystème hors revenu. — V05 T11, p. 83 ; V06 T69-T71, p. 109 · dép. H1 · risque : croissance artificielle.
- [ ] **H6** Trésorerie suivie à part du résultat ; perte maximale et coût d'arrêt par enveloppe. — V05 T43-T44, p. 91 ; V06 T65, p. 108 · dép. H1 · risque : trésorerie épuisée.

## I. Réseau et cellules

Sources : [[volumes/vol-06/05-cycle-opportunite-activite|V06 §5]] · [[volumes/vol-06/06-criteres-activation-arret|V06 §6]] · [[volumes/vol-02/05-equipes-pays|V02 §5]]

- [ ] **I1** Format d'opportunité, test de reproductibilité, registre des modèles de cellules. — V06 T06-T07, T26, p. 101-104 · dép. A2 · risque : cellule dite reproductible sans preuve.
- [ ] **I2** Six seuils avant test, critères de passage par famille, quatre motifs de suspension, budget de perte. — V06 T33-T38, p. 104-105 · dép. I1 · risque : seuils choisis après le résultat.
- [ ] **I3** Procédure de fermeture (fonds engagés, remboursements, clients) ; interdiction de remise à zéro. — V06 T39-T40, p. 105 · dép. I2 · risque : pertes réinitialisées.
- [ ] **I4** Répliquer après vérification du marché, des fournisseurs et des droits, dans l'enveloppe écrite. — V06 T31-T32, T104, p. 105, 112 · dép. I2 · risque : offre copiée sans droits.
- [ ] **I5** Dépendances du portefeuille cartographiées, quatre chocs simulés, seuils de freinage. — V06 T77-T78, p. 110 · dép. H5 · risque : concentration invisible.
- [ ] **I6** Passage de un à trois-cinq pays sur quatre critères ; procédure de retrait d'un pays. — V02 §5 p. 11 ; V03 T62, p. 58 · dép. I4 · risque : expansion sans socle local.

## J. Pilotes, jalons et arrêt

Sources : [[volumes/vol-01/15-un-pilote-de-quatre-etapes|V01 §15]] · [[volumes/vol-02/12-backlog-jalons|V02 §12]] · [[volumes/vol-06/18-backlog-trajectoire|V06 §18]]

- [ ] **J1** Démonstration nautique en six étapes, un élément vérifiable par étape. — V01 T45-T46, p. 13 · dép. C5, D1 · risque : capacités inventées prises pour des faits.
- [ ] **J2** Pilote de 90 jours, condition de progression par période, six indicateurs mesurés. — V01 T47-T50, p. 14-15 · dép. J1 · risque : taux gonflé par le rejet des dossiers.
- [ ] **J3** P0 (inventaire, benchmark M0, contrats d'objets) puis P1 avant toute extension. — V02 §12 p. 19 ; V04 T100-T101, p. 15 ; V06 T98-T99, p. 112 · dép. B1, D1 · risque : étendre avant la preuve.
- [ ] **J4** Jalons 30/90/180 jours conditionnels, preuve exigée avant chaque passage de phase. — V02 §12 p. 20 ; V04 T104-T106, p. 16 ; V05 T50, p. 94 ; V06 T107-T109, p. 112 · dép. J3 · risque : jalon présenté comme date promise.
- [ ] **J5** Chaque arrêt documenté avec ce qu'il a appris et la condition de reprise. — V03 T63, p. 58 ; V04 T121, p. 17 ; V06 T41, p. 105 · dép. J2 · risque : essai recréé.
- [ ] **J6** Vérifier en ligne les références primaires avant de les citer comme validation externe. — V03 §19 note, p. 59 ; V05 T55, p. 97 · dép. — · risque : référence citée à tort.

## Limites de cette fusion

Aucune action nouvelle, aucun chiffre et aucune date ajoutés. Aucune tâche source perdue : 503 tâches
sources, 52 cases, chaque case listant ses numéros d'origine et ses volumes.
